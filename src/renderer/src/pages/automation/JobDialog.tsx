import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  ErrorNotice,
  Input,
  SegmentedControl,
  Select,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import {
  apiErrorDetail,
  apiErrorMessage,
  pickFolder,
  type AgentDto,
  type OutputLocale,
  type ProjectDto,
  type ScheduleKind,
  type ScheduleRule,
  type ScheduledJobDto,
  type ScheduledJobInput,
} from '../../lib/ipc';
import {
  RULE_KIND_KEY,
  WEEKDAY_DISPLAY_ORDER,
  WEEKDAY_KEY,
} from '../../lib/automation';
import type { MessageKey } from '../../../../shared/i18n';
import { useAutomationStore } from '../../stores/automationStore';

interface JobFormState {
  name: string;
  projectId: string;
  agentId: string;
  requirement: string;
  ruleKind: ScheduleKind;
  time: string;
  weekdays: number[];
  dayOfMonth: string;
  cron: string;
  outputDir: string;
  outputLocale: OutputLocale;
}

type JobField =
  | 'name'
  | 'projectId'
  | 'agentId'
  | 'requirement'
  | 'time'
  | 'weekdays'
  | 'dayOfMonth'
  | 'cron'
  | 'outputDir';

type JobErrors = Partial<Record<JobField, MessageKey>>;

const RULE_KINDS: ScheduleKind[] = ['daily', 'weekly', 'monthly', 'cron'];

function emptyForm(locale: OutputLocale): JobFormState {
  return {
    name: '',
    projectId: '',
    agentId: '',
    requirement: '',
    ruleKind: 'daily',
    time: '09:00',
    weekdays: [],
    dayOfMonth: '',
    cron: '',
    outputDir: '',
    outputLocale: locale,
  };
}

function formFromJob(job: ScheduledJobDto): JobFormState {
  const rule = job.rule;
  return {
    name: job.name,
    projectId: job.projectId,
    agentId: job.agentId,
    requirement: job.requirement,
    ruleKind: rule.kind,
    time: rule.time ?? '09:00',
    weekdays: rule.weekdays ? [...rule.weekdays] : [],
    dayOfMonth: rule.dayOfMonth !== undefined ? String(rule.dayOfMonth) : '',
    cron: rule.cron ?? '',
    outputDir: job.outputDir,
    outputLocale: job.outputLocale,
  };
}

function validateJob(form: JobFormState): JobErrors {
  const errors: JobErrors = {};
  if (!form.name.trim()) errors.name = 'automation.validation.nameRequired';
  if (!form.projectId) errors.projectId = 'automation.validation.projectRequired';
  if (!form.agentId) errors.agentId = 'automation.validation.agentRequired';
  if (!form.requirement.trim()) errors.requirement = 'automation.validation.requirementRequired';
  if (form.ruleKind === 'daily' || form.ruleKind === 'weekly' || form.ruleKind === 'monthly') {
    if (!form.time.trim()) errors.time = 'automation.validation.timeRequired';
  }
  if (form.ruleKind === 'weekly' && form.weekdays.length === 0) {
    errors.weekdays = 'automation.validation.weekdaysRequired';
  }
  if (form.ruleKind === 'monthly') {
    const day = Number(form.dayOfMonth);
    if (!/^\d+$/.test(form.dayOfMonth.trim()) || !Number.isInteger(day) || day < 1 || day > 31) {
      errors.dayOfMonth = 'automation.validation.dayInvalid';
    }
  }
  if (form.ruleKind === 'cron' && !form.cron.trim()) {
    errors.cron = 'automation.validation.cronRequired';
  }
  if (!form.outputDir.trim()) errors.outputDir = 'automation.validation.outputDirRequired';
  return errors;
}

function buildRule(form: JobFormState): ScheduleRule {
  switch (form.ruleKind) {
    case 'weekly':
      return {
        kind: 'weekly',
        time: form.time,
        weekdays: [...form.weekdays].sort((a, b) => a - b),
      };
    case 'monthly':
      return { kind: 'monthly', time: form.time, dayOfMonth: Number(form.dayOfMonth) };
    case 'cron':
      return { kind: 'cron', cron: form.cron.trim() };
    case 'daily':
    default:
      return { kind: 'daily', time: form.time };
  }
}

export interface JobDialogProps {
  open: boolean;
  job: ScheduledJobDto | null;
  projects: ProjectDto[];
  agents: AgentDto[];
  onClose: () => void;
}

export function JobDialog({ open, job, projects, agents, onClose }: JobDialogProps) {
  const { t, locale } = useT();
  const { toast } = useToast();
  const saveJob = useAutomationStore((s) => s.saveJob);

  const [form, setForm] = useState<JobFormState>(() => emptyForm(locale));
  const [errors, setErrors] = useState<JobErrors>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(job ? formFromJob(job) : emptyForm(locale));
    setErrors({});
    setSubmitError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job]);

  const update = (patch: Partial<JobFormState>, clear?: JobField | JobField[]) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clear) {
      const fields = Array.isArray(clear) ? clear : [clear];
      setErrors((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const field of fields) {
          if (field in next) {
            delete next[field];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
  };

  const toggleWeekday = (day: number) => {
    const next = form.weekdays.includes(day)
      ? form.weekdays.filter((item) => item !== day)
      : [...form.weekdays, day];
    update({ weekdays: next }, 'weekdays');
  };

  const chooseFolder = async () => {
    setPicking(true);
    try {
      const path = await pickFolder();
      if (path) update({ outputDir: path }, 'outputDir');
    } catch (err) {
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setPicking(false);
    }
  };

  const handleSubmit = async () => {
    const nextErrors = validateJob(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const input: ScheduledJobInput = {
      ...(job ? { id: job.id } : {}),
      name: form.name.trim(),
      projectId: form.projectId,
      agentId: form.agentId,
      requirement: form.requirement.trim(),
      rule: buildRule(form),
      outputDir: form.outputDir,
      outputLocale: form.outputLocale,
      enabled: job ? job.enabled : true,
    };

    setSaving(true);
    setSubmitError(null);
    try {
      await saveJob(input);
      toast({ title: t('automation.jobs.saved') });
      onClose();
    } catch (err) {
      setSubmitError(err);
      toast({
        title: apiErrorMessage(t, err),
        description: apiErrorDetail(err),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const projectOptions: SelectOption[] = [
    { value: '', label: t('automation.form.selectProject') },
    ...projects.map((project) => ({
      value: project.id,
      label: project.pathExists
        ? project.name
        : t('workflow.project.missing', { name: project.name }),
      disabled: !project.pathExists,
    })),
  ];
  if (job && !projects.some((project) => project.id === job.projectId)) {
    projectOptions.push({
      value: job.projectId,
      label: job.projectName || job.projectId,
      disabled: true,
    });
  }

  const enabledAgents = agents.filter((agent) => agent.enabled);
  const agentOptions: SelectOption[] = [
    { value: '', label: t('automation.form.selectAgent') },
    ...enabledAgents.map((agent) => ({ value: agent.id, label: agent.name })),
  ];
  if (job && !enabledAgents.some((agent) => agent.id === job.agentId)) {
    agentOptions.push({
      value: job.agentId,
      label: job.agentName || job.agentId,
      disabled: true,
    });
  }

  const ruleOptions = RULE_KINDS.map((kind) => ({ value: kind, label: t(RULE_KIND_KEY[kind]) }));
  const localeOptions: { value: OutputLocale; label: string }[] = [
    { value: 'zh-CN', label: t('localeBadge.zhCN') },
    { value: 'en-US', label: t('localeBadge.enUS') },
  ];

  const timeError = errors.time ? t(errors.time) : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
      title={t(job ? 'automation.jobs.edit.title' : 'automation.jobs.create.title')}
      contentClassName="dialog-content--wide"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? t('common.loading') : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Input
          label={t('automation.form.name')}
          placeholder={t('automation.form.namePlaceholder')}
          value={form.name}
          onChange={(event) => update({ name: event.target.value }, 'name')}
          error={errors.name ? t(errors.name) : undefined}
        />

        <div className="form-row">
          <Select
            label={t('automation.form.project')}
            value={form.projectId}
            options={projectOptions}
            onChange={(event) => update({ projectId: event.target.value }, 'projectId')}
            error={errors.projectId ? t(errors.projectId) : undefined}
          />
          <Select
            label={t('automation.form.agent')}
            value={form.agentId}
            options={agentOptions}
            onChange={(event) => update({ agentId: event.target.value }, 'agentId')}
            error={errors.agentId ? t(errors.agentId) : undefined}
            hint={enabledAgents.length === 0 ? t('automation.form.noAgents') : undefined}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="job-requirement">
            {t('automation.form.requirement')}
          </label>
          <textarea
            id="job-requirement"
            className={cn(
              'field-control field-textarea',
              errors.requirement && 'field-control--invalid',
            )}
            placeholder={t('automation.form.requirementPlaceholder')}
            value={form.requirement}
            onChange={(event) => update({ requirement: event.target.value }, 'requirement')}
            aria-invalid={errors.requirement ? true : undefined}
          />
          {errors.requirement ? (
            <p className="field-error" role="alert">
              {t(errors.requirement)}
            </p>
          ) : null}
        </div>

        <div className="field">
          <span className="field-label">{t('automation.rule.label')}</span>
          <SegmentedControl<ScheduleKind>
            label={t('automation.rule.label')}
            value={form.ruleKind}
            options={ruleOptions}
            onChange={(kind) => update({ ruleKind: kind }, ['time', 'weekdays', 'dayOfMonth', 'cron'])}
          />
        </div>

        {form.ruleKind === 'daily' ? (
          <Input
            type="time"
            label={t('automation.form.time')}
            value={form.time}
            onChange={(event) => update({ time: event.target.value }, 'time')}
            error={timeError}
          />
        ) : null}

        {form.ruleKind === 'weekly' ? (
          <div className="form-grid">
            <div className="field">
              <span className="field-label">{t('automation.form.weekdays')}</span>
              <div
                className="weekday-group"
                role="group"
                aria-label={t('automation.form.weekdays')}
              >
                {WEEKDAY_DISPLAY_ORDER.map((day) => {
                  const active = form.weekdays.includes(day);
                  return (
                    <label
                      key={day}
                      className={cn('weekday-chip', active && 'weekday-chip--active')}
                    >
                      <input
                        type="checkbox"
                        className="weekday-checkbox"
                        checked={active}
                        onChange={() => toggleWeekday(day)}
                      />
                      <span>{t(WEEKDAY_KEY[day])}</span>
                    </label>
                  );
                })}
              </div>
              {errors.weekdays ? (
                <p className="field-error" role="alert">
                  {t(errors.weekdays)}
                </p>
              ) : null}
            </div>
            <Input
              type="time"
              label={t('automation.form.time')}
              value={form.time}
              onChange={(event) => update({ time: event.target.value }, 'time')}
              error={timeError}
            />
          </div>
        ) : null}

        {form.ruleKind === 'monthly' ? (
          <div className="form-row">
            <Input
              type="time"
              label={t('automation.form.time')}
              value={form.time}
              onChange={(event) => update({ time: event.target.value }, 'time')}
              error={timeError}
            />
            <Input
              type="number"
              min={1}
              max={31}
              step={1}
              label={t('automation.form.dayOfMonth')}
              placeholder={t('automation.form.dayOfMonthPlaceholder')}
              value={form.dayOfMonth}
              onChange={(event) => update({ dayOfMonth: event.target.value }, 'dayOfMonth')}
              error={errors.dayOfMonth ? t(errors.dayOfMonth) : undefined}
            />
          </div>
        ) : null}

        {form.ruleKind === 'cron' ? (
          <Input
            label={t('automation.form.cron')}
            placeholder="*/30 * * * *"
            value={form.cron}
            onChange={(event) => update({ cron: event.target.value }, 'cron')}
            hint={t('automation.form.cronHint')}
            error={errors.cron ? t(errors.cron) : undefined}
          />
        ) : null}

        <div className="field">
          <label className="field-label" htmlFor="job-output-dir">
            {t('automation.form.outputDir')}
          </label>
          <div className="path-picker-row">
            <input
              id="job-output-dir"
              className={cn('field-control', errors.outputDir && 'field-control--invalid')}
              value={form.outputDir}
              readOnly
              placeholder={t('automation.form.outputDirPlaceholder')}
              aria-invalid={errors.outputDir ? true : undefined}
            />
            <Button
              variant="secondary"
              onClick={() => void chooseFolder()}
              disabled={picking || saving}
            >
              {t('automation.form.pickFolder')}
            </Button>
          </div>
          {errors.outputDir ? (
            <p className="field-error" role="alert">
              {t(errors.outputDir)}
            </p>
          ) : null}
        </div>

        <div className="field">
          <span className="field-label">{t('automation.form.outputLocale')}</span>
          <SegmentedControl<OutputLocale>
            label={t('automation.form.outputLocale')}
            value={form.outputLocale}
            options={localeOptions}
            onChange={(value) => update({ outputLocale: value })}
          />
          <p className="field-hint">{t('automation.form.outputLocaleHint')}</p>
        </div>

        <ErrorNotice error={submitError} />
      </div>
    </Dialog>
  );
}

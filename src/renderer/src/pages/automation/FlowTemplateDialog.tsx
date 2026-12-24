import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  ErrorNotice,
  Input,
  SegmentedControl,
  Select,
  Switch,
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
  type FlowTemplateDto,
  type FlowTemplateInput,
  type OutputLocale,
  type ProjectDto,
} from '../../lib/ipc';
import type { MessageKey } from '../../../../shared/i18n';
import { useAutomationStore } from '../../stores/automationStore';

interface StepDraft {
  key: string;
  id?: string;
  title: string;
  instruction: string;
  needConfirm: boolean;
}

interface TemplateFormState {
  name: string;
  description: string;
  projectId: string;
  agentId: string;
  outputDir: string;
  outputLocale: OutputLocale;
  steps: StepDraft[];
}

type StepErrors = Partial<Record<'title' | 'instruction', MessageKey>>;
type TemplateErrors = Partial<Record<'name' | 'projectId' | 'agentId' | 'steps', MessageKey>>;

let stepKeySeq = 0;
function nextStepKey(): string {
  stepKeySeq += 1;
  return `flow-step-${stepKeySeq}`;
}

function emptyStep(): StepDraft {
  return { key: nextStepKey(), title: '', instruction: '', needConfirm: false };
}

function emptyForm(locale: OutputLocale): TemplateFormState {
  return {
    name: '',
    description: '',
    projectId: '',
    agentId: '',
    outputDir: '',
    outputLocale: locale,
    steps: [emptyStep()],
  };
}

function formFromTemplate(template: FlowTemplateDto): TemplateFormState {
  return {
    name: template.name,
    description: template.description,
    projectId: template.projectId,
    agentId: template.agentId,
    outputDir: template.outputDir,
    outputLocale: template.outputLocale,
    steps:
      template.steps.length > 0
        ? template.steps.map((step) => ({
            key: nextStepKey(),
            id: step.id,
            title: step.title,
            instruction: step.instruction,
            needConfirm: step.needConfirm,
          }))
        : [emptyStep()],
  };
}

export interface FlowTemplateDialogProps {
  open: boolean;
  template: FlowTemplateDto | null;
  projects: ProjectDto[];
  agents: AgentDto[];
  onClose: () => void;
}

export function FlowTemplateDialog({
  open,
  template,
  projects,
  agents,
  onClose,
}: FlowTemplateDialogProps) {
  const { t, locale } = useT();
  const { toast } = useToast();
  const saveTemplate = useAutomationStore((s) => s.saveTemplate);

  const [form, setForm] = useState<TemplateFormState>(() => emptyForm(locale));
  const [errors, setErrors] = useState<TemplateErrors>({});
  const [stepErrors, setStepErrors] = useState<Record<string, StepErrors>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(template ? formFromTemplate(template) : emptyForm(locale));
    setErrors({});
    setStepErrors({});
    setSubmitError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, template]);

  const update = (patch: Partial<TemplateFormState>, clear?: keyof TemplateErrors) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (clear) {
      setErrors((prev) => {
        if (!(clear in prev)) return prev;
        const next = { ...prev };
        delete next[clear];
        return next;
      });
    }
  };

  const clearStepFieldError = (key: string, field: keyof StepErrors) => {
    setStepErrors((prev) => {
      const current = prev[key];
      if (!current || !(field in current)) return prev;
      const nextStep: StepErrors = { ...current };
      delete nextStep[field];
      const next = { ...prev };
      if (Object.keys(nextStep).length > 0) next[key] = nextStep;
      else delete next[key];
      return next;
    });
  };

  const updateStep = (key: string, patch: Partial<StepDraft>, clearField?: keyof StepErrors) => {
    setForm((prev) => ({
      ...prev,
      steps: prev.steps.map((step) => (step.key === key ? { ...step, ...patch } : step)),
    }));
    if (clearField) clearStepFieldError(key, clearField);
  };

  const addStep = () => {
    setForm((prev) => ({ ...prev, steps: [...prev.steps, emptyStep()] }));
    setErrors((prev) => {
      if (!('steps' in prev)) return prev;
      const next = { ...prev };
      delete next.steps;
      return next;
    });
  };

  const moveStep = (index: number, delta: number) => {
    setForm((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.steps.length) return prev;
      const steps = [...prev.steps];
      const [item] = steps.splice(index, 1);
      steps.splice(target, 0, item);
      return { ...prev, steps };
    });
  };

  const removeStep = (key: string) => {
    setForm((prev) => {
      if (prev.steps.length <= 1) return prev;
      return { ...prev, steps: prev.steps.filter((step) => step.key !== key) };
    });
    setStepErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const chooseFolder = async () => {
    setPicking(true);
    try {
      const path = await pickFolder();
      if (path) update({ outputDir: path });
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
    const nextErrors: TemplateErrors = {};
    if (!form.name.trim()) nextErrors.name = 'automation.validation.templateNameRequired';
    if (!form.projectId) nextErrors.projectId = 'automation.validation.projectRequired';
    if (!form.agentId) nextErrors.agentId = 'automation.validation.agentRequired';
    if (form.steps.length === 0) nextErrors.steps = 'automation.validation.stepsRequired';

    const nextStepErrors: Record<string, StepErrors> = {};
    for (const step of form.steps) {
      const stepError: StepErrors = {};
      if (!step.title.trim()) stepError.title = 'automation.validation.stepTitleRequired';
      if (!step.instruction.trim()) {
        stepError.instruction = 'automation.validation.stepInstructionRequired';
      }
      if (Object.keys(stepError).length > 0) nextStepErrors[step.key] = stepError;
    }

    setErrors(nextErrors);
    setStepErrors(nextStepErrors);
    if (
      Object.keys(nextErrors).length > 0 ||
      Object.keys(nextStepErrors).length > 0 ||
      form.steps.length === 0
    ) {
      return;
    }

    const input: FlowTemplateInput = {
      ...(template ? { id: template.id } : {}),
      name: form.name.trim(),
      description: form.description.trim(),
      projectId: form.projectId,
      agentId: form.agentId,
      outputDir: form.outputDir.trim(),
      outputLocale: form.outputLocale,
      steps: form.steps.map((step) => ({
        ...(step.id ? { id: step.id } : {}),
        title: step.title.trim(),
        instruction: step.instruction.trim(),
        needConfirm: step.needConfirm,
      })),
    };

    setSaving(true);
    setSubmitError(null);
    try {
      await saveTemplate(input);
      toast({ title: t('automation.templates.saved') });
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
  if (template && !projects.some((project) => project.id === template.projectId)) {
    projectOptions.push({
      value: template.projectId,
      label: template.projectName || template.projectId,
      disabled: true,
    });
  }

  const enabledAgents = agents.filter((agent) => agent.enabled);
  const agentOptions: SelectOption[] = [
    { value: '', label: t('automation.form.selectAgent') },
    ...enabledAgents.map((agent) => ({ value: agent.id, label: agent.name })),
  ];
  if (template && !enabledAgents.some((agent) => agent.id === template.agentId)) {
    agentOptions.push({
      value: template.agentId,
      label: template.agentName || template.agentId,
      disabled: true,
    });
  }

  const localeOptions: { value: OutputLocale; label: string }[] = [
    { value: 'zh-CN', label: t('localeBadge.zhCN') },
    { value: 'en-US', label: t('localeBadge.enUS') },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
      title={t(
        template ? 'automation.templates.edit.title' : 'automation.templates.create.title',
      )}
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
          label={t('automation.template.name')}
          placeholder={t('automation.template.namePlaceholder')}
          value={form.name}
          onChange={(event) => update({ name: event.target.value }, 'name')}
          error={errors.name ? t(errors.name) : undefined}
        />

        <div className="field">
          <label className="field-label" htmlFor="template-description">
            {t('automation.template.description')}
          </label>
          <textarea
            id="template-description"
            className="field-control field-textarea"
            placeholder={t('automation.template.descriptionPlaceholder')}
            value={form.description}
            onChange={(event) => update({ description: event.target.value })}
          />
        </div>

        <div className="form-row">
          <Select
            label={t('automation.template.project')}
            value={form.projectId}
            options={projectOptions}
            onChange={(event) => update({ projectId: event.target.value }, 'projectId')}
            error={errors.projectId ? t(errors.projectId) : undefined}
          />
          <Select
            label={t('automation.template.agent')}
            value={form.agentId}
            options={agentOptions}
            onChange={(event) => update({ agentId: event.target.value }, 'agentId')}
            error={errors.agentId ? t(errors.agentId) : undefined}
            hint={enabledAgents.length === 0 ? t('automation.form.noAgents') : undefined}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="template-output-dir">
            {t('automation.template.outputDir')}
          </label>
          <div className="path-picker-row">
            <input
              id="template-output-dir"
              className="field-control"
              value={form.outputDir}
              readOnly
              placeholder={t('automation.template.outputDirNone')}
            />
            <Button
              variant="secondary"
              onClick={() => void chooseFolder()}
              disabled={picking || saving}
            >
              {t('automation.form.pickFolder')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => update({ outputDir: '' })}
              disabled={!form.outputDir || saving}
            >
              {t('automation.template.clearOutputDir')}
            </Button>
          </div>
        </div>

        <div className="field">
          <span className="field-label">{t('automation.template.outputLocale')}</span>
          <SegmentedControl<OutputLocale>
            label={t('automation.template.outputLocale')}
            value={form.outputLocale}
            options={localeOptions}
            onChange={(value) => update({ outputLocale: value })}
          />
          <p className="field-hint">{t('automation.form.outputLocaleHint')}</p>
        </div>

        <div className="field">
          <span className="field-label">{t('automation.template.steps')}</span>
          <div className="step-editor-list">
            {form.steps.map((step, index) => {
              const stepError = stepErrors[step.key];
              return (
                <div key={step.key} className="step-editor-card">
                  <div className="step-editor-head">
                    <span className="step-editor-title">
                      {t('automation.template.stepNumber', { index: index + 1 })}
                    </span>
                    <div className="step-editor-actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => moveStep(index, -1)}
                        disabled={index === 0 || saving}
                        aria-label={t('automation.template.moveUpAria', { index: index + 1 })}
                      >
                        {t('automation.template.moveUp')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => moveStep(index, 1)}
                        disabled={index === form.steps.length - 1 || saving}
                        aria-label={t('automation.template.moveDownAria', { index: index + 1 })}
                      >
                        {t('automation.template.moveDown')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => removeStep(step.key)}
                        disabled={form.steps.length <= 1 || saving}
                        aria-label={t('automation.template.removeStepAria', { index: index + 1 })}
                      >
                        {t('automation.template.removeStep')}
                      </Button>
                    </div>
                  </div>
                  <Input
                    label={t('automation.template.stepTitle')}
                    placeholder={t('automation.template.stepTitlePlaceholder')}
                    value={step.title}
                    onChange={(event) =>
                      updateStep(step.key, { title: event.target.value }, 'title')
                    }
                    error={stepError?.title ? t(stepError.title) : undefined}
                  />
                  <div className="field">
                    <label className="field-label" htmlFor={`step-instruction-${step.key}`}>
                      {t('automation.template.stepInstruction')}
                    </label>
                    <textarea
                      id={`step-instruction-${step.key}`}
                      className={cn(
                        'field-control field-textarea',
                        stepError?.instruction && 'field-control--invalid',
                      )}
                      placeholder={t('automation.template.stepInstructionPlaceholder')}
                      value={step.instruction}
                      onChange={(event) =>
                        updateStep(step.key, { instruction: event.target.value }, 'instruction')
                      }
                      aria-invalid={stepError?.instruction ? true : undefined}
                    />
                    {stepError?.instruction ? (
                      <p className="field-error" role="alert">
                        {t(stepError.instruction)}
                      </p>
                    ) : null}
                  </div>
                  <div className="switch-field">
                    <Switch
                      checked={step.needConfirm}
                      onCheckedChange={(checked) =>
                        updateStep(step.key, { needConfirm: checked })
                      }
                      aria-labelledby={`step-confirm-label-${step.key}`}
                    />
                    <span
                      id={`step-confirm-label-${step.key}`}
                      className="automation-switch-label"
                    >
                      {t('automation.template.needConfirm')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="step-editor-add">
            <Button variant="secondary" size="sm" onClick={addStep} disabled={saving}>
              {t('automation.template.addStep')}
            </Button>
          </div>
          {errors.steps ? (
            <p className="field-error" role="alert">
              {t(errors.steps)}
            </p>
          ) : null}
        </div>

        <ErrorNotice error={submitError} />
      </div>
    </Dialog>
  );
}

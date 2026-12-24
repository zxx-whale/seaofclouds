import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { ClipboardList } from 'lucide-react';
import { useT } from '../../i18n/I18nProvider';
import { isActiveDemand } from '../../lib/demand';
import {
  apiErrorDetail,
  apiErrorMessage,
  type DemandDifficulty,
  type DemandDto,
} from '../../lib/ipc';
import { useAgentStore } from '../../stores/agentStore';
import { useDemandStore } from '../../stores/demandStore';
import { useProjectStore } from '../../stores/projectStore';
import {
  Button,
  ErrorNotice,
  SegmentedControl,
  Select,
  useToast,
  type SelectOption,
} from '../../components/ui';
import { hasRole } from '../../../../shared/agentRoles';
import { estimateTokens } from '../../../../shared/tokens';
import type { MessageKey } from '../../../../shared/i18n';
import { ActiveDemandPanel } from './ActiveDemandPanel';

const DIFFICULTY_OPTIONS: readonly { value: DemandDifficulty; labelKey: MessageKey }[] = [
  { value: 'easy', labelKey: 'workflow.difficulty.easy' },
  { value: 'medium', labelKey: 'workflow.difficulty.medium' },
  { value: 'hard', labelKey: 'workflow.difficulty.hard' },
];

export function WorkflowPage() {
  const { t, locale } = useT();
  const { toast } = useToast();

  const projects = useProjectStore((s) => s.projects);
  const refreshProjects = useProjectStore((s) => s.refresh);
  const agents = useAgentStore((s) => s.agents);
  const loadAgents = useAgentStore((s) => s.load);
  const demands = useDemandStore((s) => s.demands);
  const demandsLoading = useDemandStore((s) => s.loading);
  const refreshDemands = useDemandStore((s) => s.refresh);
  const createDemand = useDemandStore((s) => s.create);

  const [projectId, setProjectId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [requirement, setRequirement] = useState('');
  const [difficulty, setDifficulty] = useState<DemandDifficulty>('medium');
  const [projectError, setProjectError] = useState(false);
  const [requirementError, setRequirementError] = useState(false);
  const [apiError, setApiError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const [trackedIds, setTrackedIds] = useState<Set<string>>(() => new Set());

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    void refreshProjects(true).catch(notifyError);
    void loadAgents().catch(notifyError);
    void refreshDemands().catch(notifyError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshProjects, loadAgents, refreshDemands]);

  const executorAgents = useMemo(
    () => agents.filter((agent) => agent.enabled && Array.isArray(agent.roles) && hasRole(agent, 'execute')),
    [agents],
  );

  useEffect(() => {
    if (executorAgents.length === 0) {
      if (agentId !== '') setAgentId('');
      return;
    }
    if (agentId && executorAgents.some((agent) => agent.id === agentId)) return;
    const project = projects.find((item) => item.id === projectId);
    const preferred = project?.defaultAgentId
      ? executorAgents.find((agent) => agent.id === project.defaultAgentId)
      : undefined;
    const fallback =
      preferred ?? executorAgents.find((agent) => agent.isDefault) ?? executorAgents[0];
    setAgentId(fallback?.id ?? '');
  }, [agents, executorAgents, projects, projectId, agentId]);

  const projectOptions: SelectOption[] = [
    { value: '', label: t('workflow.project.placeholder') },
    ...projects.map((project) => ({
      value: project.id,
      label: project.pathExists
        ? project.name
        : t('workflow.project.missing', { name: project.name }),
      disabled: !project.pathExists,
    })),
  ];

  const agentOptions: SelectOption[] =
    executorAgents.length > 0
      ? executorAgents.map((agent) => ({
          value: agent.id,
          label: agent.isDefault
            ? `${agent.name} (${t('agents.defaultBadge')})`
            : agent.name,
        }))
      : [{ value: '', label: t('workflow.agent.noExecutor'), disabled: true }];

  const handleProjectChange = (value: string) => {
    setProjectId(value);
    setProjectError(false);
    setApiError(null);
    const project = projects.find((item) => item.id === value);
    const preferred = project?.defaultAgentId
      ? executorAgents.find((agent) => agent.id === project.defaultAgentId)
      : undefined;
    const fallback =
      preferred ?? executorAgents.find((agent) => agent.isDefault) ?? executorAgents[0];
    if (fallback) setAgentId(fallback.id);
  };

  const submit = async () => {
    if (submitting || executorAgents.length === 0) return;
    const missingProject = !projectId;
    const missingRequirement = requirement.trim().length === 0;
    setProjectError(missingProject);
    setRequirementError(missingRequirement);
    setApiError(null);
    if (missingProject || missingRequirement) return;

    setSubmitting(true);
    try {
      await createDemand({
        projectId,
        agentId: agentId || undefined,
        requirement: requirement.trim(),
        difficulty,
      });
      setRequirement('');
    } catch (err) {
      setApiError(err);
      notifyError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequirementKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    void submit();
  };

  // Keep demands from this session visible after they reach FAILED/SUCCESS/ABORTED
  // so the terminal state notice remains on the workflow page.
  useEffect(() => {
    setTrackedIds((previous) => {
      let changed = false;
      const next = new Set(previous);
      for (const demand of demands) {
        if (isActiveDemand(demand) && !next.has(demand.id)) {
          next.add(demand.id);
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [demands]);

  const displayDemands = useMemo<DemandDto[]>(
    () =>
      [...demands]
        .filter((demand) => isActiveDemand(demand) || trackedIds.has(demand.id))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [demands, trackedIds],
  );

  return (
    <section aria-label={t('nav.requirements')} className="workflow-page">
      <form
        className="section-card workflow-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 className="section-card-title">{t('workflow.form.title')}</h2>
        <div className="form-grid">
          <div className="form-row workflow-selects">
            <Select
              label={t('workflow.project.label')}
              value={projectId}
              options={projectOptions}
              onChange={(event) => handleProjectChange(event.target.value)}
              error={projectError ? t('demand.validation.projectRequired') : undefined}
            />
            <Select
              label={t('workflow.agent.label')}
              value={agentId}
              options={agentOptions}
              disabled={executorAgents.length === 0}
              onChange={(event) => {
                setAgentId(event.target.value);
                setApiError(null);
              }}
              hint={
                executorAgents.length === 0 ? t('workflow.agent.noExecutor') : undefined
              }
            />
          </div>
          {projects.length === 0 ? (
            <p className="form-note">{t('workflow.noProjects')}</p>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="workflow-requirement">
              {t('workflow.requirement.label')}
            </label>
            <textarea
              id="workflow-requirement"
              className="field-control field-textarea workflow-textarea"
              value={requirement}
              placeholder={t('workflow.requirement.placeholder')}
              onChange={(event) => {
                setRequirement(event.target.value);
                if (requirementError) setRequirementError(false);
                if (apiError) setApiError(null);
              }}
              onKeyDown={handleRequirementKeyDown}
              aria-invalid={requirementError ? true : undefined}
              aria-describedby={
                requirementError ? 'workflow-requirement-error' : 'workflow-requirement-hint'
              }
            />
            {requirementError ? (
              <p id="workflow-requirement-error" className="field-error" role="alert">
                {t('demand.validation.requirementRequired')}
              </p>
            ) : null}
            <div className="workflow-difficulty">
              <div className="workflow-difficulty-control">
                <span className="field-label">{t('workflow.difficulty.label')}</span>
                <SegmentedControl
                  label={t('workflow.difficulty.label')}
                  value={difficulty}
                  options={DIFFICULTY_OPTIONS.map((option) => ({
                    value: option.value,
                    label: t(option.labelKey),
                  }))}
                  onChange={setDifficulty}
                />
              </div>
              <p className="workflow-estimate">
                {t('workflow.estimate.value', {
                  tokens: estimateTokens(difficulty, requirement).toLocaleString(locale),
                })}
              </p>
            </div>
            <p id="workflow-requirement-hint" className="workflow-keyhint">
              <kbd className="keycap">{t('workflow.keycap')}</kbd>
              <span>{t('workflow.submitHintSuffix')}</span>
            </p>
          </div>

          <ErrorNotice error={apiError} />

          <div className="form-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || executorAgents.length === 0}
            >
              {submitting ? t('workflow.submitting') : t('workflow.submit')}
            </Button>
          </div>
        </div>
      </form>

      <section className="workflow-active" aria-label={t('workflow.active.title')}>
        <div className="workflow-active-header">
          <ClipboardList size={16} strokeWidth={1.5} className="workflow-active-icon" aria-hidden="true" />
          <h2 className="section-card-title">{t('workflow.active.title')}</h2>
        </div>
        {displayDemands.length > 0 ? (
          <div className="workflow-active-list">
            {displayDemands.map((demand) => (
              <ActiveDemandPanel key={demand.id} demand={demand} />
            ))}
          </div>
        ) : demandsLoading ? (
          <div className="workflow-empty">
            <p className="form-note" role="status">
              {t('common.loading')}
            </p>
          </div>
        ) : (
          <div className="workflow-empty">
            <p className="workflow-empty-title">{t('workflow.empty.title')}</p>
            <p className="form-note">{t('workflow.empty.description')}</p>
          </div>
        )}
      </section>
    </section>
  );
}

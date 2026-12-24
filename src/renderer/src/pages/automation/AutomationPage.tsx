import { useEffect, useState } from 'react';
import { Clock, Pause, Workflow } from 'lucide-react';
import {
  Button,
  Dialog,
  EmptyState,
  SegmentedControl,
  Switch,
  useToast,
} from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../../../shared/i18n/format';
import { describeRule } from '../../lib/automation';
import {
  apiErrorDetail,
  apiErrorMessage,
  type FlowRunDto,
  type FlowTemplateDto,
  type OutputLocale,
  type ScheduledJobDto,
} from '../../lib/ipc';
import { useAgentStore } from '../../stores/agentStore';
import { useAutomationStore } from '../../stores/automationStore';
import { useProjectStore } from '../../stores/projectStore';
import { FlowRunsPanel } from './FlowRunsPanel';
import { FlowTemplateDialog } from './FlowTemplateDialog';
import { JobDialog } from './JobDialog';
import { JobRunsDialog } from './JobRunsDialog';
import { RunFlowDialog } from './RunFlowDialog';

type AutomationTab = 'jobs' | 'templates';

export function AutomationPage() {
  const { t, locale } = useT();
  const { toast } = useToast();

  const jobs = useAutomationStore((s) => s.jobs);
  const jobsLoading = useAutomationStore((s) => s.jobsLoading);
  const templates = useAutomationStore((s) => s.templates);
  const templatesLoading = useAutomationStore((s) => s.templatesLoading);
  const status = useAutomationStore((s) => s.status);
  const refreshJobs = useAutomationStore((s) => s.refreshJobs);
  const refreshTemplates = useAutomationStore((s) => s.refreshTemplates);
  const refreshFlowRuns = useAutomationStore((s) => s.refreshFlowRuns);
  const setJobEnabled = useAutomationStore((s) => s.setJobEnabled);
  const removeJob = useAutomationStore((s) => s.removeJob);
  const removeTemplate = useAutomationStore((s) => s.removeTemplate);

  const projects = useProjectStore((s) => s.projects);
  const refreshProjects = useProjectStore((s) => s.refresh);
  const agents = useAgentStore((s) => s.agents);
  const loadAgents = useAgentStore((s) => s.load);

  const [tab, setTab] = useState<AutomationTab>('jobs');

  const [jobDialogOpen, setJobDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<ScheduledJobDto | null>(null);
  const [jobRunsJob, setJobRunsJob] = useState<ScheduledJobDto | null>(null);
  const [removeJobTarget, setRemoveJobTarget] = useState<ScheduledJobDto | null>(null);
  const [removingJob, setRemovingJob] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);

  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<FlowTemplateDto | null>(null);
  const [runTemplate, setRunTemplate] = useState<FlowTemplateDto | null>(null);
  const [removeTemplateTarget, setRemoveTemplateTarget] = useState<FlowTemplateDto | null>(null);
  const [removingTemplate, setRemovingTemplate] = useState(false);
  const [highlightRunId, setHighlightRunId] = useState<string | null>(null);

  const notifyError = (err: unknown) => {
    toast({
      title: apiErrorMessage(t, err),
      description: apiErrorDetail(err),
      variant: 'error',
    });
  };

  useEffect(() => {
    void refreshJobs().catch(notifyError);
    void refreshTemplates().catch(notifyError);
    void refreshFlowRuns().catch(notifyError);
    void refreshProjects(true).catch(notifyError);
    void loadAgents().catch(notifyError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshJobs, refreshTemplates, refreshFlowRuns, refreshProjects, loadAgents]);

  const localeLabel = (value: OutputLocale) =>
    t(value === 'zh-CN' ? 'localeBadge.zhCN' : 'localeBadge.enUS');

  const openJobDialog = (job: ScheduledJobDto | null) => {
    setEditingJob(job);
    setJobDialogOpen(true);
  };

  const openTemplateDialog = (template: FlowTemplateDto | null) => {
    setEditingTemplate(template);
    setTemplateDialogOpen(true);
  };

  const handleToggleJob = async (job: ScheduledJobDto, enabled: boolean) => {
    setToggleBusyId(job.id);
    try {
      await setJobEnabled(job.id, enabled);
      toast({
        title: t(enabled ? 'automation.jobs.enabledToast' : 'automation.jobs.disabledToast'),
      });
    } catch (err) {
      notifyError(err);
    } finally {
      setToggleBusyId(null);
    }
  };

  const confirmRemoveJob = async () => {
    if (!removeJobTarget) return;
    setRemovingJob(true);
    try {
      await removeJob(removeJobTarget.id);
      toast({ title: t('automation.jobs.removed') });
      setRemoveJobTarget(null);
    } catch (err) {
      notifyError(err);
    } finally {
      setRemovingJob(false);
    }
  };

  const confirmRemoveTemplate = async () => {
    if (!removeTemplateTarget) return;
    setRemovingTemplate(true);
    try {
      await removeTemplate(removeTemplateTarget.id);
      toast({ title: t('automation.templates.removed') });
      setRemoveTemplateTarget(null);
    } catch (err) {
      notifyError(err);
    } finally {
      setRemovingTemplate(false);
    }
  };

  const handleFlowStarted = (run: FlowRunDto) => {
    setRunTemplate(null);
    setHighlightRunId(run.id);
  };

  return (
    <section aria-label={t('nav.automation')} className="automation-page">
      {status.pausedAll ? (
        <div className="automation-paused-banner" role="status">
          <Pause size={16} strokeWidth={1.5} className="automation-paused-icon" aria-hidden="true" />
          <div className="automation-paused-text">
            <span className="automation-paused-title">{t('automation.pausedAll')}</span>
            <span className="automation-paused-hint">{t('automation.pausedAllHint')}</span>
          </div>
        </div>
      ) : null}

      <div className="tabs-row">
        <SegmentedControl<AutomationTab>
          label={t('automation.tabs.label')}
          value={tab}
          options={[
            { value: 'jobs', label: t('automation.tabs.jobs') },
            { value: 'templates', label: t('automation.tabs.templates') },
          ]}
          onChange={setTab}
        />
      </div>

      {tab === 'jobs' ? (
        <div className="automation-panel">
          <div className="page-toolbar automation-toolbar">
            <div className="page-toolbar-actions">
              <Button variant="primary" onClick={() => openJobDialog(null)}>
                {t('automation.jobs.new')}
              </Button>
            </div>
          </div>

          {jobs.length === 0 ? (
            jobsLoading ? (
              <p className="status-text page-status" role="status">
                {t('common.loading')}
              </p>
            ) : (
              <EmptyState
                icon={Clock}
                title={t('automation.jobs.empty.title')}
                description={t('automation.jobs.empty.description')}
                action={
                  <Button variant="primary" onClick={() => openJobDialog(null)}>
                    {t('automation.jobs.new')}
                  </Button>
                }
              />
            )
          ) : (
            <ul className="data-list">
              {jobs.map((job) => (
                <li key={job.id} className="data-row">
                  <div className="data-row-main">
                    <div className="data-row-title-line">
                      <span className="data-row-title">{job.name}</span>
                      <span className="tag">{describeRule(t, job.rule)}</span>
                      <span className="automation-switch-inline">
                        <Switch
                          checked={job.enabled}
                          onCheckedChange={(checked) => void handleToggleJob(job, checked)}
                          disabled={toggleBusyId === job.id}
                          aria-label={t('automation.jobs.toggleAria', { name: job.name })}
                        />
                        <span className="automation-switch-label">
                          {t('automation.jobs.enabled')}
                        </span>
                      </span>
                    </div>
                    <p className="data-row-meta">
                      {job.running ? (
                        <span className="status-label status-label--accent">
                          <span className="status-dot" aria-hidden="true" />
                          {t('automation.jobs.running')}
                        </span>
                      ) : (
                        <span>
                          {t('automation.jobs.nextRun', {
                            time: job.nextRunAt ? formatDateTime(locale, job.nextRunAt) : '—',
                          })}
                        </span>
                      )}
                      <span>
                        {t('automation.jobs.meta', {
                          project: job.projectName,
                          agent: job.agentName,
                        })}
                      </span>
                      <span>
                        {t('automation.jobs.language', {
                          language: localeLabel(job.outputLocale),
                        })}
                      </span>
                    </p>
                    <p className="data-row-path" title={job.outputDir}>
                      {t('automation.jobs.outputDir', { path: job.outputDir })}
                    </p>
                  </div>
                  <div className="data-row-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('automation.jobs.historyAria', { name: job.name })}
                      onClick={() => setJobRunsJob(job)}
                    >
                      {t('automation.jobs.history')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('automation.jobs.editAria', { name: job.name })}
                      onClick={() => openJobDialog(job)}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label={t('automation.jobs.deleteAria', { name: job.name })}
                      onClick={() => setRemoveJobTarget(job)}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="automation-panel">
          <div className="page-toolbar automation-toolbar">
            <div className="page-toolbar-actions">
              <Button variant="primary" onClick={() => openTemplateDialog(null)}>
                {t('automation.templates.new')}
              </Button>
            </div>
          </div>

          {templates.length === 0 ? (
            templatesLoading ? (
              <p className="status-text page-status" role="status">
                {t('common.loading')}
              </p>
            ) : (
              <EmptyState
                icon={Workflow}
                title={t('automation.templates.empty.title')}
                description={t('automation.templates.empty.description')}
                action={
                  <Button variant="primary" onClick={() => openTemplateDialog(null)}>
                    {t('automation.templates.new')}
                  </Button>
                }
              />
            )
          ) : (
            <ul className="data-list">
              {templates.map((template) => (
                <li key={template.id} className="data-row">
                  <div className="data-row-main">
                    <div className="data-row-title-line">
                      <span className="data-row-title">{template.name}</span>
                      <span className="tag">
                        {t('automation.templates.stepCount', { count: template.steps.length })}
                      </span>
                    </div>
                    {template.description ? (
                      <p className="config-value">{template.description}</p>
                    ) : null}
                    <p className="data-row-meta">
                      <span>
                        {t('automation.templates.meta', {
                          project: template.projectName,
                          agent: template.agentName,
                        })}
                      </span>
                      <span>
                        {t('automation.jobs.language', {
                          language: localeLabel(template.outputLocale),
                        })}
                      </span>
                    </p>
                    {template.outputDir ? (
                      <p className="data-row-path" title={template.outputDir}>
                        {t('automation.jobs.outputDir', { path: template.outputDir })}
                      </p>
                    ) : null}
                  </div>
                  <div className="data-row-actions">
                    <Button
                      size="sm"
                      variant="primary"
                      aria-label={t('automation.templates.runAria', { name: template.name })}
                      onClick={() => setRunTemplate(template)}
                    >
                      {t('automation.templates.run')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('automation.templates.editAria', { name: template.name })}
                      onClick={() => openTemplateDialog(template)}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label={t('automation.templates.deleteAria', { name: template.name })}
                      onClick={() => setRemoveTemplateTarget(template)}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <FlowRunsPanel highlightRunId={highlightRunId} />
        </div>
      )}

      <JobDialog
        open={jobDialogOpen}
        job={editingJob}
        projects={projects}
        agents={agents}
        onClose={() => setJobDialogOpen(false)}
      />
      <JobRunsDialog job={jobRunsJob} onClose={() => setJobRunsJob(null)} />

      <FlowTemplateDialog
        open={templateDialogOpen}
        template={editingTemplate}
        projects={projects}
        agents={agents}
        onClose={() => setTemplateDialogOpen(false)}
      />
      <RunFlowDialog
        template={runTemplate}
        onStarted={handleFlowStarted}
        onClose={() => setRunTemplate(null)}
      />

      <Dialog
        open={removeJobTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removingJob) setRemoveJobTarget(null);
        }}
        title={t('automation.jobs.delete.title')}
        description={
          removeJobTarget
            ? t('automation.jobs.delete.description', { name: removeJobTarget.name })
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRemoveJobTarget(null)}
              disabled={removingJob}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmRemoveJob()}
              disabled={removingJob}
            >
              {removingJob ? t('common.loading') : t('automation.jobs.delete.confirm')}
            </Button>
          </>
        }
      />

      <Dialog
        open={removeTemplateTarget !== null}
        onOpenChange={(open) => {
          if (!open && !removingTemplate) setRemoveTemplateTarget(null);
        }}
        title={t('automation.templates.delete.title')}
        description={
          removeTemplateTarget
            ? t('automation.templates.delete.description', { name: removeTemplateTarget.name })
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRemoveTemplateTarget(null)}
              disabled={removingTemplate}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmRemoveTemplate()}
              disabled={removingTemplate}
            >
              {removingTemplate ? t('common.loading') : t('automation.templates.delete.confirm')}
            </Button>
          </>
        }
      />
    </section>
  );
}

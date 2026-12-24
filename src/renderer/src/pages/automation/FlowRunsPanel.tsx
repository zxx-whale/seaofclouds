import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button, useToast } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../../../shared/i18n/format';
import {
  automationErrorText,
  FLOW_RUN_STATUS,
  FLOW_STEP_STATUS,
  formatRunDuration,
  statusToneClass,
} from '../../lib/automation';
import { apiErrorDetail, apiErrorMessage } from '../../lib/ipc';
import { cn } from '../../lib/cn';
import { useAutomationStore } from '../../stores/automationStore';

export interface FlowRunsPanelProps {
  highlightRunId: string | null;
}

export function FlowRunsPanel({ highlightRunId }: FlowRunsPanelProps) {
  const { t, locale } = useT();
  const { toast } = useToast();
  const runs = useAutomationStore((s) => s.flowRuns);
  const loading = useAutomationStore((s) => s.flowRunsLoading);
  const confirmFlow = useAutomationStore((s) => s.confirmFlow);
  const resumeFlow = useAutomationStore((s) => s.resumeFlow);

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [expandedOutputs, setExpandedOutputs] = useState<Set<string>>(() => new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!highlightRunId) return;
    setExpanded((prev) => {
      if (prev.has(highlightRunId)) return prev;
      const next = new Set(prev);
      next.add(highlightRunId);
      return next;
    });
  }, [highlightRunId]);

  const toggleExpanded = (runId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  };

  const toggleOutput = (stepRunId: string) => {
    setExpandedOutputs((prev) => {
      const next = new Set(prev);
      if (next.has(stepRunId)) next.delete(stepRunId);
      else next.add(stepRunId);
      return next;
    });
  };

  const notifyError = (err: unknown) => {
    toast({
      title: apiErrorMessage(t, err),
      description: apiErrorDetail(err),
      variant: 'error',
    });
  };

  const handleConfirm = async (runId: string, allow: boolean) => {
    setBusyAction(`${runId}:confirm`);
    try {
      await confirmFlow(runId, allow);
      toast({
        title: t(allow ? 'automation.flow.confirmedToast' : 'automation.flow.rejectedToast'),
      });
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleResume = async (runId: string) => {
    setBusyAction(`${runId}:resume`);
    try {
      await resumeFlow(runId);
      toast({ title: t('automation.flow.resumeToast') });
      setExpanded((prev) => {
        if (prev.has(runId)) return prev;
        const next = new Set(prev);
        next.add(runId);
        return next;
      });
    } catch (err) {
      notifyError(err);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="flow-runs-section" aria-label={t('automation.flowRuns.title')}>
      <div className="section-card-header flow-runs-header">
        <h2 className="section-card-title">{t('automation.flowRuns.title')}</h2>
      </div>

      {loading && runs.length === 0 ? (
        <p className="status-text page-status" role="status">
          {t('automation.flowRuns.loading')}
        </p>
      ) : runs.length === 0 ? (
        <p className="automation-empty-note">{t('automation.flowRuns.empty')}</p>
      ) : (
        <ul className="flow-run-list">
          {runs.map((run) => {
            const status = FLOW_RUN_STATUS[run.status];
            const isExpanded = expanded.has(run.id);
            const waitingStep =
              run.steps.find((step) => step.status === 'WAITING_CONFIRM') ??
              run.steps[run.currentStepIndex] ??
              null;
            const waitingTitle = waitingStep?.title ?? '';
            const runError =
              run.errorCode || run.errorDetail
                ? automationErrorText(t, run.errorCode, run.errorDetail)
                : '';
            const actionBusy = busyAction !== null;
            return (
              <li
                key={run.id}
                id={`flow-run-${run.id}`}
                className={cn(
                  'automation-run',
                  run.id === highlightRunId && 'automation-run--highlight',
                )}
              >
                <div className="automation-run-head">
                  <button
                    type="button"
                    className="automation-run-toggle"
                    aria-expanded={isExpanded}
                    aria-controls={`flow-run-steps-${run.id}`}
                    title={t('automation.flowRuns.toggleAria')}
                    onClick={() => toggleExpanded(run.id)}
                  >
                    <ChevronRight
                      size={16}
                      strokeWidth={1.5}
                      className={cn(
                        'automation-run-chevron',
                        isExpanded && 'automation-run-chevron--open',
                      )}
                      aria-hidden="true"
                    />
                    <span className="automation-run-title">{run.templateName}</span>
                    <span className={statusToneClass(status.tone)}>
                      <span className="status-dot" aria-hidden="true" />
                      {t(status.key)}
                    </span>
                  </button>
                  {run.status === 'FAILED' ? (
                    <div className="automation-run-actions">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleResume(run.id)}
                        disabled={actionBusy}
                      >
                        {t('automation.flow.resume')}
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="automation-run-meta">
                  <span>
                    {t('automation.flowRuns.startedAt', {
                      time: formatDateTime(locale, run.startedAt),
                    })}
                  </span>
                  <span>
                    {t('automation.flowRuns.duration', {
                      duration: formatRunDuration(t, run.durationMs),
                    })}
                  </span>
                  {run.outputPath ? (
                    <span className="automation-run-output" title={run.outputPath}>
                      {t('automation.flowRuns.outputPath', { path: run.outputPath })}
                    </span>
                  ) : null}
                </div>

                {runError ? (
                  <p className="automation-run-error" role="alert">
                    {t('automation.flow.error', { message: runError })}
                  </p>
                ) : null}

                {run.status === 'WAITING_CONFIRM' ? (
                  <div className="automation-run-waiting">
                    <span className="automation-run-waiting-text">
                      {waitingTitle
                        ? t('automation.flow.waitingStep', { title: waitingTitle })
                        : t('automation.flow.waitingStepFallback')}
                    </span>
                    <div className="automation-run-waiting-actions">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleConfirm(run.id, true)}
                        disabled={actionBusy}
                      >
                        {t('automation.flow.confirmContinue')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void handleConfirm(run.id, false)}
                        disabled={actionBusy}
                      >
                        {t('automation.flow.reject')}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {isExpanded ? (
                  <div id={`flow-run-steps-${run.id}`} className="flow-run-steps">
                    <p className="meta-label">{t('automation.flowRuns.stepsTitle')}</p>
                    {run.steps.length === 0 ? (
                      <p className="form-note">{t('automation.flowRuns.noSteps')}</p>
                    ) : (
                      <ol className="flow-step-list">
                        {run.steps.map((step) => {
                          const stepStatus = FLOW_STEP_STATUS[step.status];
                          const showOutput = expandedOutputs.has(step.id);
                          const stepError =
                            step.status === 'FAILED' && (step.errorCode || step.errorDetail)
                              ? automationErrorText(t, step.errorCode, step.errorDetail)
                              : '';
                          return (
                            <li key={step.id} className="flow-step">
                              <div className="flow-step-head">
                                <span className="flow-step-index">{step.stepIndex + 1}.</span>
                                <span className="flow-step-title">{step.title}</span>
                                <span className={statusToneClass(stepStatus.tone)}>
                                  <span className="status-dot" aria-hidden="true" />
                                  {t(stepStatus.key)}
                                </span>
                                {step.needConfirm ? (
                                  <span className="tag">{t('automation.step.needConfirm')}</span>
                                ) : null}
                                {step.attempt > 1 ? (
                                  <span className="tag tag--accent">
                                    {t('automation.step.attempt', { attempt: step.attempt })}
                                  </span>
                                ) : null}
                              </div>
                              {step.status === 'SUCCESS' ? (
                                step.outputText ? (
                                  <div className="flow-step-output-wrap">
                                    <button
                                      type="button"
                                      className="collapsible-toggle"
                                      aria-expanded={showOutput}
                                      onClick={() => toggleOutput(step.id)}
                                    >
                                      <ChevronRight
                                        size={14}
                                        strokeWidth={1.5}
                                        className={cn(
                                          'collapsible-chevron',
                                          !showOutput && 'collapsible-chevron--closed',
                                        )}
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {t(
                                          showOutput
                                            ? 'automation.step.hideOutput'
                                            : 'automation.step.showOutput',
                                        )}
                                      </span>
                                    </button>
                                    {showOutput ? (
                                      <pre
                                        className="flow-step-output"
                                        aria-label={t('automation.step.outputLabel')}
                                      >
                                        {step.outputText}
                                      </pre>
                                    ) : null}
                                  </div>
                                ) : (
                                  <p className="form-note">{t('automation.step.noOutput')}</p>
                                )
                              ) : null}
                              {stepError ? (
                                <p className="flow-step-error" role="alert">
                                  {t('automation.step.error', { message: stepError })}
                                </p>
                              ) : null}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

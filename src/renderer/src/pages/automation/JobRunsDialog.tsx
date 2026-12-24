import { useEffect, useState } from 'react';
import { Button, Dialog, ErrorNotice } from '../../components/ui';
import { useT } from '../../i18n/I18nProvider';
import { formatDateTime } from '../../../../shared/i18n/format';
import {
  automationErrorText,
  formatRunDuration,
  JOB_RUN_STATUS,
  runStatusLabel,
  statusToneClass,
} from '../../lib/automation';
import type { ScheduledJobDto } from '../../lib/ipc';
import { useAutomationStore } from '../../stores/automationStore';

export interface JobRunsDialogProps {
  job: ScheduledJobDto | null;
  onClose: () => void;
}

export function JobRunsDialog({ job, onClose }: JobRunsDialogProps) {
  const { t, locale } = useT();
  const refreshJobRuns = useAutomationStore((s) => s.refreshJobRuns);
  const jobId = job?.id ?? null;
  const runs = useAutomationStore((s) => (jobId ? s.jobRuns[jobId] : undefined));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    setError(null);
    setLoading(true);
    refreshJobRuns(jobId)
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, refreshJobRuns]);

  return (
    <Dialog
      open={job !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('automation.runs.title')}
      description={job ? t('automation.runs.description', { name: job.name }) : undefined}
      contentClassName="dialog-content--wide"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="automation-runs-dialog">
        <ErrorNotice error={error} />
        {loading && !runs ? (
          <p className="status-text">{t('automation.runs.loading')}</p>
        ) : runs && runs.length > 0 ? (
          <ul className="run-list">
            {runs.map((run) => {
              const status = JOB_RUN_STATUS[run.status];
              const errorText =
                run.status === 'FAILED' && (run.errorCode || run.errorDetail)
                  ? automationErrorText(t, run.errorCode, run.errorDetail)
                  : '';
              return (
                <li key={run.id} className="run-item">
                  <div className="run-item-head">
                    <span className={`${statusToneClass(status.tone)} automation-run-status`}>
                      <span className="status-dot" aria-hidden="true" />
                      {runStatusLabel(t, run.status)}
                    </span>
                    <span className="tag">
                      {t(
                        run.trigger === 'MISSED'
                          ? 'automation.jobRun.trigger.missed'
                          : 'automation.jobRun.trigger.schedule',
                      )}
                    </span>
                    <span className="run-item-time">
                      {formatDateTime(locale, run.startedAt)}
                    </span>
                    <span className="run-item-duration">
                      {t('automation.runs.duration', {
                        duration: formatRunDuration(t, run.durationMs),
                      })}
                    </span>
                  </div>
                  <p
                    className="run-output-path"
                    title={run.outputPath ?? undefined}
                  >
                    {t('automation.runs.outputPath', { path: run.outputPath ?? '—' })}
                  </p>
                  {errorText ? (
                    <p className="run-item-error" role="alert">
                      {t('automation.runs.error', { message: errorText })}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : !error ? (
          <p className="automation-empty-note">{t('automation.runs.empty')}</p>
        ) : null}
      </div>
    </Dialog>
  );
}

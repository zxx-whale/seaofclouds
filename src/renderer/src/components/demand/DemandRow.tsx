import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatDateTime } from '../../../../shared/i18n/format';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import {
  ATTEMPT_KIND_KEY,
  ATTEMPT_STATUS_KEY,
  EXEC_RETRY_MAX,
  PLAN_REJECT_MAX,
  canRetryDemand,
  failureMessageKey,
  isQueuedDemand,
} from '../../lib/demand';
import {
  apiErrorDetail,
  apiErrorMessage,
  type DemandDto,
} from '../../lib/ipc';
import { useDemandStore } from '../../stores/demandStore';
import { Button, ErrorNotice, useToast } from '../ui';
import { DiffPanel } from './DiffPanel';
import { FailureDetails } from './FailureDetails';
import { PlanPanel } from './PlanPanel';
import { ReportPanel } from './ReportPanel';
import { StatusLabel } from './StatusLabel';

type PanelKind = 'requirement' | 'plan' | 'diff' | 'report';

export interface DemandRowProps {
  demand: DemandDto;
}

export function DemandRow({ demand }: DemandRowProps) {
  const { t, locale } = useT();
  const { toast } = useToast();
  const detail = useDemandStore((s) => s.details[demand.id]);
  const detailLoading = useDemandStore((s) => Boolean(s.detailLoading[demand.id]));
  const detailError = useDemandStore((s) => s.detailErrors[demand.id]);
  const loadDetail = useDemandStore((s) => s.loadDetail);
  const retryAction = useDemandStore((s) => s.retry);
  const cancelQueued = useDemandStore((s) => s.cancelQueued);

  const [openPanel, setOpenPanel] = useState<PanelKind | null>(null);
  const [actionBusy, setActionBusy] = useState<'retry' | 'cancel' | null>(null);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  useEffect(() => {
    if (!openPanel) return;
    void loadDetail(demand.id).catch(notifyError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPanel, demand.id, loadDetail]);

  const togglePanel = (panel: PanelKind) => {
    setOpenPanel((previous) => (previous === panel ? null : panel));
  };

  const toggleRequirement = () => {
    setOpenPanel((previous) => (previous === 'requirement' ? null : 'requirement'));
  };

  const handleRetry = async () => {
    setActionBusy('retry');
    try {
      await retryAction(demand.id);
    } catch (err) {
      notifyError(err);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelQueued = async () => {
    setActionBusy('cancel');
    try {
      await cancelQueued(demand.id);
      toast({ title: t('demand.queue.cancelled') });
    } catch (err) {
      notifyError(err);
    } finally {
      setActionBusy(null);
    }
  };

  const queued = isQueuedDemand(demand);
  const retryable = canRetryDemand(demand);
  const attempts = [...(detail?.attempts ?? [])].sort((a, b) => a.attemptNo - b.attemptNo);

  return (
    <li
      className={cn('demand-row', openPanel !== null && 'demand-row--expanded')}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleRequirement();
        }
      }}
    >
      <div className="demand-row-top">
        <div className="demand-row-main">
          <div className="demand-row-title-line">
            <button
              type="button"
              className="demand-expand-btn"
              aria-expanded={openPanel === 'requirement'}
              aria-label={
                openPanel === 'requirement'
                  ? t('demand.history.collapse')
                  : t('demand.history.expand')
              }
              onClick={toggleRequirement}
            >
              <ChevronRight
                size={14}
                strokeWidth={1.5}
                aria-hidden="true"
                className={cn('demand-chevron', openPanel === 'requirement' && 'demand-chevron--open')}
              />
            </button>
            <button
              type="button"
              className="demand-title-btn"
              title={demand.title}
              onClick={toggleRequirement}
            >
              {demand.title}
            </button>
            <StatusLabel
              status={demand.status}
              stage={demand.stage}
              className="demand-status-inline"
            />
            {demand.status === 'FAILED' ? (
              <span className="demand-failure-inline">
                {t('demand.history.failedPrefix', {
                  reason: t(failureMessageKey(demand.failureCode)),
                })}
              </span>
            ) : null}
          </div>

          <p className="demand-row-meta">
            <span>{demand.projectName}</span>
            <span className="demand-meta-time">{formatDateTime(locale, demand.createdAt)}</span>
            {(demand.images?.length ?? 0) > 0 ? (
              <span className="demand-card-attachments">
                {t('workflow.attachment.count', { count: demand.images?.length ?? 0 })}
              </span>
            ) : null}
          </p>

          <div className="demand-row-meta demand-row-retry">
            <span>{t('demand.retry.count', { used: demand.execRetryCount, max: EXEC_RETRY_MAX })}</span>
            <span>
              {t('demand.retry.planRejects', { used: demand.planRejectCount, max: PLAN_REJECT_MAX })}
            </span>
            <span>
              {t('demand.retry.execRetries', { used: demand.execRetryCount, max: EXEC_RETRY_MAX })}
            </span>
          </div>

          {queued ? (
            <div className="demand-queue-line">
              <span>{t('demand.queue.ahead', { count: Math.max(0, demand.queueAhead ?? 0) })}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void handleCancelQueued()}
                disabled={actionBusy !== null}
              >
                {t('demand.queue.cancel')}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="demand-row-actions">
          {retryable ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleRetry()}
              disabled={actionBusy !== null}
            >
              {actionBusy === 'retry' ? t('common.loading') : t('demand.action.retry')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('demand.action.viewPlanAria', { title: demand.title })}
            aria-pressed={openPanel === 'plan'}
            className={cn(openPanel === 'plan' && 'demand-action--active')}
            onClick={() => togglePanel('plan')}
          >
            {t('demand.action.viewPlan')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('demand.action.traceAria', { title: demand.title })}
            aria-pressed={openPanel === 'diff'}
            className={cn(openPanel === 'diff' && 'demand-action--active')}
            onClick={() => togglePanel('diff')}
          >
            {t('demand.action.trace')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('demand.action.reportAria', { title: demand.title })}
            aria-pressed={openPanel === 'report'}
            className={cn(openPanel === 'report' && 'demand-action--active')}
            onClick={() => togglePanel('report')}
          >
            {t('demand.action.report')}
          </Button>
        </div>
      </div>

      {openPanel ? (
        <div className="demand-panel">
          <h3 className="demand-panel-title">{demand.title}</h3>
          <ErrorNotice error={detailError} />
          {demand.status === 'FAILED' ? <FailureDetails demand={demand} /> : null}
          {openPanel === 'requirement' ? (
            <div className="demand-requirement">
              <h4 className="panel-subtitle">{t('demand.history.requirement')}</h4>
              <p className="demand-requirement-text">{demand.requirement}</p>
              <section className="retry-record">
                <h4 className="panel-subtitle">{t('demand.retry.records')}</h4>
                {attempts.length > 0 ? (
                  <ul className="retry-record-list">
                    {attempts.map((attempt) => (
                      <li key={attempt.id} className="retry-record-item">
                        {t('demand.history.attemptMeta', {
                          kind: t(ATTEMPT_KIND_KEY[attempt.kind]),
                          no: attempt.attemptNo,
                          status: t(ATTEMPT_STATUS_KEY[attempt.status]),
                          time: formatDateTime(locale, attempt.startedAt),
                        })}
                      </li>
                    ))}
                  </ul>
                ) : detailLoading && !detail ? (
                  <p className="form-note">{t('common.loading')}</p>
                ) : (
                  <p className="form-note">{t('demand.history.noAttempts')}</p>
                )}
              </section>
            </div>
          ) : null}

          {openPanel === 'plan' ? (
            detail?.plan ? (
              <PlanPanel plan={detail.plan} />
            ) : detailLoading ? (
              <p className="form-note">{t('common.loading')}</p>
            ) : (
              <p className="form-note">{t('demand.plan.empty')}</p>
            )
          ) : null}

          {openPanel === 'diff' ? <DiffPanel demand={demand} /> : null}

          {openPanel === 'report' ? (
            detail?.report ? (
              <ReportPanel report={detail.report} plan={detail.plan} />
            ) : detailLoading ? (
              <p className="form-note">{t('common.loading')}</p>
            ) : (
              <p className="form-note">{t('demand.acceptance.empty')}</p>
            )
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

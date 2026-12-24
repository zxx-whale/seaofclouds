import { useEffect, useState } from 'react';
import { formatDateTime } from '../../../../shared/i18n/format';
import { useT } from '../../i18n/I18nProvider';
import {
  canRetryDemand,
  isQueuedDemand,
  latestAttemptOfKind,
  resolveExecutionProgress,
} from '../../lib/demand';
import {
  apiErrorDetail,
  apiErrorMessage,
  type DemandDto,
  type LogLine,
} from '../../lib/ipc';
import { useDemandStore } from '../../stores/demandStore';
import { Button, Dialog, ErrorNotice, useToast } from '../../components/ui';
import { FailureDetails } from '../../components/demand/FailureDetails';
import { DemandImages } from '../../components/demand/DemandImages';
import { LogPanel } from '../../components/demand/LogPanel';
import { PlanPanel } from '../../components/demand/PlanPanel';
import { ReasonDialog } from '../../components/demand/ReasonDialog';
import { ReportPanel } from '../../components/demand/ReportPanel';
import { StatusLabel } from '../../components/demand/StatusLabel';

const EMPTY_LINES: LogLine[] = [];

export interface ActiveDemandPanelProps {
  demand: DemandDto;
}

export function ActiveDemandPanel({ demand }: ActiveDemandPanelProps) {
  const { t, locale } = useT();
  const { toast } = useToast();

  const detail = useDemandStore((s) => s.details[demand.id]);
  const detailLoading = useDemandStore((s) => Boolean(s.detailLoading[demand.id]));
  const detailError = useDemandStore((s) => s.detailErrors[demand.id]);
  const logsByAttempt = useDemandStore((s) => s.logs);
  const loadDetail = useDemandStore((s) => s.loadDetail);
  const approvePlan = useDemandStore((s) => s.approvePlan);
  const rejectPlan = useDemandStore((s) => s.rejectPlan);
  const abortDemand = useDemandStore((s) => s.abort);
  const retryDemand = useDemandStore((s) => s.retry);
  const cancelQueued = useDemandStore((s) => s.cancelQueued);
  const acceptDemand = useDemandStore((s) => s.accept);
  const rejectAcceptance = useDemandStore((s) => s.rejectAcceptance);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [rejectPlanOpen, setRejectPlanOpen] = useState(false);
  const [rejectPlanBusy, setRejectPlanBusy] = useState(false);
  const [rejectPlanError, setRejectPlanError] = useState<unknown>(null);
  const [abortOpen, setAbortOpen] = useState(false);
  const [abortBusy, setAbortBusy] = useState(false);
  const [abortError, setAbortError] = useState<unknown>(null);
  const [rejectAcceptOpen, setRejectAcceptOpen] = useState(false);
  const [rejectAcceptBusy, setRejectAcceptBusy] = useState(false);
  const [rejectAcceptError, setRejectAcceptError] = useState<unknown>(null);

  const notifyError = (err: unknown) => {
    toast({ title: apiErrorMessage(t, err), description: apiErrorDetail(err), variant: 'error' });
  };

  const needsDetail =
    demand.status === 'PLAN_REVIEW' ||
    demand.status === 'RUNNING' ||
    demand.status === 'AWAITING_ACCEPTANCE';

  useEffect(() => {
    if (!needsDetail) return;
    if (!detail || detail.demand.currentPlanId !== demand.currentPlanId) {
      void loadDetail(demand.id).catch(notifyError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsDetail, demand.id, demand.currentPlanId, detail, loadDetail]);

  const handleApprove = async () => {
    setActionBusy('approve');
    try {
      await approvePlan(demand.id);
    } catch (err) {
      notifyError(err);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSubmitRejectPlan = async (reason: string) => {
    setRejectPlanBusy(true);
    setRejectPlanError(null);
    try {
      await rejectPlan(demand.id, reason);
      setRejectPlanOpen(false);
    } catch (err) {
      setRejectPlanError(err);
      notifyError(err);
    } finally {
      setRejectPlanBusy(false);
    }
  };

  const handleAbort = async () => {
    setAbortBusy(true);
    setAbortError(null);
    try {
      await abortDemand(demand.id);
      setAbortOpen(false);
    } catch (err) {
      setAbortError(err);
      notifyError(err);
    } finally {
      setAbortBusy(false);
    }
  };

  const handleRetry = async () => {
    setActionBusy('retry');
    try {
      await retryDemand(demand.id);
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

  const handleAccept = async () => {
    setActionBusy('accept');
    try {
      await acceptDemand(demand.id);
    } catch (err) {
      notifyError(err);
    } finally {
      setActionBusy(null);
    }
  };

  const handleSubmitRejectAcceptance = async (reason: string) => {
    setRejectAcceptBusy(true);
    setRejectAcceptError(null);
    try {
      await rejectAcceptance(demand.id, reason);
      setRejectAcceptOpen(false);
    } catch (err) {
      setRejectAcceptError(err);
      notifyError(err);
    } finally {
      setRejectAcceptBusy(false);
    }
  };

  const queued = isQueuedDemand(demand);
  const retryable = canRetryDemand(demand);
  const execAttempt = demand.status === 'RUNNING' ? latestAttemptOfKind(detail, 'EXECUTE') : null;
  const execLogs = execAttempt ? logsByAttempt[execAttempt.id] ?? EMPTY_LINES : EMPTY_LINES;
  const progress = resolveExecutionProgress(detail?.plan, execLogs);
  const approving = actionBusy === 'approve';

  return (
    <article className="demand-card" aria-label={demand.title}>
      <header className="demand-card-header">
        <div className="demand-card-heading">
          <h3 className="demand-card-title">{demand.title}</h3>
          <span aria-live="polite" className="demand-card-status">
            <StatusLabel status={demand.status} stage={demand.stage} />
          </span>
        </div>
        <div className="demand-card-meta">
          <span>{demand.projectName}</span>
          {demand.agentName ? <span>{demand.agentName}</span> : null}
          <span className="demand-meta-time">{formatDateTime(locale, demand.createdAt)}</span>
        </div>
      </header>

      <div className="demand-card-body">
        <div className="demand-card-requirement">
          <p className="demand-requirement-text">{demand.requirement}</p>
          <DemandImages images={demand.images ?? detail?.demand.images ?? []} />
        </div>

        {demand.status === 'PENDING' && queued ? (
          <div className="queue-panel">
            <p className="queue-text">
              {t('demand.queue.ahead', { count: Math.max(0, demand.queueAhead ?? 0) })}
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleCancelQueued()}
              disabled={actionBusy !== null}
            >
              {t('demand.queue.cancel')}
            </Button>
          </div>
        ) : null}

        {demand.status === 'PENDING' && !queued ? (
          <div className="demand-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>{t('demand.execute.planning')}</span>
          </div>
        ) : null}

        {demand.status === 'PLAN_REVIEW' ? (
          detail?.plan ? (
            <PlanPanel
              plan={detail.plan}
              footer={
                <>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setRejectPlanError(null);
                      setRejectPlanOpen(true);
                    }}
                    disabled={actionBusy !== null}
                  >
                    {t('demand.plan.reject')}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void handleApprove()}
                    disabled={actionBusy !== null}
                  >
                    {approving ? t('common.loading') : t('demand.plan.approve')}
                  </Button>
                </>
              }
            />
          ) : detailError ? (
            <ErrorNotice error={detailError} />
          ) : (
            <div className="demand-loading" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          )
        ) : null}

        {demand.status === 'RUNNING' ? (
          <div className="execute-panel">
            <div
              className="horizon-rail"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, progress.total)}
              aria-valuenow={progress.current}
              aria-label={t('demand.execute.running')}
            >
              <div
                className="horizon-fill"
                style={{ transform: `scaleX(${progress.ratio})` }}
              />
            </div>
            <div className="horizon-caption">
              <span>
                {progress.stepTitle
                  ? t('demand.execute.currentStep', { step: progress.stepTitle })
                  : t('demand.execute.running')}
              </span>
              {progress.total > 0 ? (
                <span className="horizon-step">
                  {t('demand.execute.stepProgress', { step: progress.current, total: progress.total })}
                </span>
              ) : null}
            </div>
            <div className="execute-actions">
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setAbortError(null);
                  setAbortOpen(true);
                }}
              >
                {t('demand.execute.abort')}
              </Button>
            </div>
            <ErrorNotice error={detailError} />
            {execAttempt ? (
              <LogPanel attemptId={execAttempt.id} />
            ) : (
              <div className="demand-loading" role="status">
                <span className="spinner" aria-hidden="true" />
                <span>{t('common.loading')}</span>
              </div>
            )}
          </div>
        ) : null}

        {demand.status === 'AWAITING_ACCEPTANCE' && demand.stage === 'VERIFYING' ? (
          <div className="demand-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>{t('demand.acceptance.verifying')}</span>
          </div>
        ) : null}

        {demand.status === 'AWAITING_ACCEPTANCE' && demand.stage !== 'VERIFYING' ? (
          detail?.report ? (
            <ReportPanel
              report={detail.report}
              plan={detail.plan}
              footer={
                <>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setRejectAcceptError(null);
                      setRejectAcceptOpen(true);
                    }}
                    disabled={actionBusy !== null}
                  >
                    {t('demand.acceptance.reject')}
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void handleAccept()}
                    disabled={actionBusy !== null}
                  >
                    {actionBusy === 'accept' ? t('common.loading') : t('demand.acceptance.pass')}
                  </Button>
                </>
              }
            />
          ) : detailError ? (
            <ErrorNotice error={detailError} />
          ) : !detailLoading && detail ? (
            <p className="form-note">{t('demand.acceptance.pending')}</p>
          ) : (
            <div className="demand-loading" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          )
        ) : null}

        {demand.status === 'FAILED' ? (
          <div className="failed-panel">
            <FailureDetails demand={demand} />
            {retryable ? (
              <div className="panel-footer">
                <Button
                  variant="primary"
                  onClick={() => void handleRetry()}
                  disabled={actionBusy !== null}
                >
                  {actionBusy === 'retry' ? t('common.loading') : t('demand.action.retry')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {demand.status === 'SUCCESS' ? (
          <div className="state-notice state-notice--success" role="status">
            {t('demand.execute.successNotice')}
          </div>
        ) : null}

        {demand.status === 'ABORTED' ? (
          <div className="state-notice state-notice--muted" role="status">
            {t('demand.execute.abortedNotice')}
          </div>
        ) : null}
      </div>

      <ReasonDialog
        open={rejectPlanOpen}
        onOpenChange={setRejectPlanOpen}
        title={t('demand.plan.rejectDialog.title')}
        label={t('demand.plan.rejectDialog.label')}
        placeholder={t('demand.plan.rejectDialog.placeholder')}
        confirmLabel={t('demand.plan.rejectDialog.confirm')}
        requiredMessage={t('demand.validation.rejectReasonRequired')}
        confirmVariant="danger"
        busy={rejectPlanBusy}
        error={rejectPlanError}
        onSubmit={(reason) => void handleSubmitRejectPlan(reason)}
      />

      <Dialog
        open={abortOpen}
        onOpenChange={(open) => {
          if (!abortBusy) {
            setAbortOpen(open);
            if (!open) setAbortError(null);
          }
        }}
        title={t('demand.execute.abortDialog.title')}
        description={t('demand.execute.abortDialog.description')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setAbortOpen(false)}
              disabled={abortBusy}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void handleAbort()} disabled={abortBusy}>
              {abortBusy ? t('common.loading') : t('demand.execute.abortDialog.confirm')}
            </Button>
          </>
        }
      >
        <div className="form-grid">
          <p className="config-value">{demand.title}</p>
          <ErrorNotice error={abortError} />
        </div>
      </Dialog>

      <ReasonDialog
        open={rejectAcceptOpen}
        onOpenChange={setRejectAcceptOpen}
        title={t('demand.acceptance.rejectDialog.title')}
        label={t('demand.acceptance.rejectDialog.label')}
        placeholder={t('demand.acceptance.rejectDialog.placeholder')}
        confirmLabel={t('demand.acceptance.rejectDialog.confirm')}
        requiredMessage={t('demand.validation.denyReasonRequired')}
        confirmVariant="danger"
        busy={rejectAcceptBusy}
        error={rejectAcceptError}
        onSubmit={(reason) => void handleSubmitRejectAcceptance(reason)}
      />
    </article>
  );
}

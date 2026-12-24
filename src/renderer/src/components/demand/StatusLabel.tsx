import type { DemandStatus } from '../../../../shared/constants';
import { useT } from '../../i18n/I18nProvider';
import { DEMAND_STAGE_KEY, DEMAND_STATUS_KEY } from '../../lib/demand';
import { cn } from '../../lib/cn';

const STATUS_TONE: Record<DemandStatus, string> = {
  PENDING: 'status-label--muted',
  PLAN_REVIEW: 'status-label--accent',
  RUNNING: 'status-label--muted',
  AWAITING_ACCEPTANCE: 'status-label--muted',
  SUCCESS: 'status-label--success',
  FAILED: 'status-label--danger',
  ABORTED: 'status-label--secondary',
};

export interface StatusLabelProps {
  status: DemandStatus;
  stage?: string | null;
  className?: string;
}

export function StatusLabel({ status, stage, className }: StatusLabelProps) {
  const { t } = useT();
  const statusText = t(DEMAND_STATUS_KEY[status]);
  const stageKey =
    stage === 'PLANNING' || stage === 'VERIFYING' ? DEMAND_STAGE_KEY[stage] : undefined;
  const text = stageKey
    ? t('demand.status.withStage', { status: statusText, stage: t(stageKey) })
    : statusText;
  return (
    <span className={cn('status-label', STATUS_TONE[status], className)}>
      <span className="status-dot" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

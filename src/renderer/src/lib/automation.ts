import type { MessageKey } from '../../../shared/i18n';
import {
  errorMessageKey,
  type FlowRunStatus,
  type FlowStepStatus,
  type JobRunStatus,
  type ScheduleKind,
  type ScheduleRule,
  type TFunction,
} from './ipc';

export type StatusTone = 'muted' | 'accent' | 'success' | 'danger' | 'warning' | 'secondary';

const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  muted: 'status-label--muted',
  accent: 'status-label--accent',
  success: 'status-label--success',
  danger: 'status-label--danger',
  warning: 'status-label--warning',
  secondary: 'status-label--secondary',
};

export function statusToneClass(tone: StatusTone): string {
  return `status-label ${STATUS_TONE_CLASS[tone]}`;
}

export const RULE_KIND_KEY: Record<ScheduleKind, MessageKey> = {
  daily: 'automation.rule.daily',
  weekly: 'automation.rule.weekly',
  monthly: 'automation.rule.monthly',
  cron: 'automation.rule.cron',
};

export const WEEKDAY_KEY: Record<number, MessageKey> = {
  0: 'automation.weekday.0',
  1: 'automation.weekday.1',
  2: 'automation.weekday.2',
  3: 'automation.weekday.3',
  4: 'automation.weekday.4',
  5: 'automation.weekday.5',
  6: 'automation.weekday.6',
};

// Monday-first display order; stored values stay 0=Sunday..6=Saturday.
export const WEEKDAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const JOB_RUN_STATUS: Record<JobRunStatus, { key: MessageKey; tone: StatusTone }> = {
  RUNNING: { key: 'automation.jobRun.status.running', tone: 'accent' },
  SUCCESS: { key: 'automation.jobRun.status.success', tone: 'success' },
  FAILED: { key: 'automation.jobRun.status.failed', tone: 'danger' },
  SKIPPED: { key: 'automation.jobRun.status.skipped', tone: 'muted' },
};

export const FLOW_RUN_STATUS: Record<FlowRunStatus, { key: MessageKey; tone: StatusTone }> = {
  RUNNING: { key: 'automation.flowStatus.running', tone: 'accent' },
  WAITING_CONFIRM: { key: 'automation.flowStatus.waitingConfirm', tone: 'warning' },
  SUCCESS: { key: 'automation.flowStatus.success', tone: 'success' },
  FAILED: { key: 'automation.flowStatus.failed', tone: 'danger' },
  REJECTED: { key: 'automation.flowStatus.rejected', tone: 'secondary' },
  ABORTED: { key: 'automation.flowStatus.aborted', tone: 'muted' },
};

export const FLOW_STEP_STATUS: Record<FlowStepStatus, { key: MessageKey; tone: StatusTone }> = {
  PENDING: { key: 'automation.stepStatus.pending', tone: 'muted' },
  WAITING_CONFIRM: { key: 'automation.stepStatus.waitingConfirm', tone: 'warning' },
  RUNNING: { key: 'automation.stepStatus.running', tone: 'accent' },
  SUCCESS: { key: 'automation.stepStatus.success', tone: 'success' },
  FAILED: { key: 'automation.stepStatus.failed', tone: 'danger' },
  REJECTED: { key: 'automation.stepStatus.rejected', tone: 'secondary' },
  SKIPPED: { key: 'automation.stepStatus.skipped', tone: 'muted' },
};

export function describeRule(t: TFunction, rule: ScheduleRule): string {
  switch (rule.kind) {
    case 'daily':
      return t('automation.rule.dailySummary', { time: rule.time ?? '' });
    case 'weekly': {
      const weekdays = rule.weekdays ?? [];
      const days = WEEKDAY_DISPLAY_ORDER.filter((day) => weekdays.includes(day))
        .map((day) => t(WEEKDAY_KEY[day]))
        .join(t('automation.rule.weekdaySeparator'));
      return t('automation.rule.weeklySummary', { days, time: rule.time ?? '' });
    }
    case 'monthly':
      return t('automation.rule.monthlySummary', {
        day: rule.dayOfMonth ?? '',
        time: rule.time ?? '',
      });
    case 'cron':
      return t('automation.rule.cronSummary', { cron: rule.cron ?? '' });
    default:
      return '';
  }
}

export function formatRunDuration(t: TFunction, durationMs: number | null): string {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) return '—';
  if (durationMs < 60_000) {
    return t('automation.duration.seconds', { value: (durationMs / 1000).toFixed(1) });
  }
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return t('automation.duration.minutesSeconds', { minutes, seconds });
}

export function runStatusLabel(t: TFunction, status: JobRunStatus): string {
  // SKIPPED runs intentionally surface the full "previous run in progress" reason.
  if (status === 'SKIPPED') return t('automation.skipped');
  return t(JOB_RUN_STATUS[status].key);
}

export function automationErrorText(
  t: TFunction,
  code: string | null,
  detail?: string | null,
): string {
  let base = '';
  if (code) {
    base = code === 'automation.skipped' ? t('automation.skipped') : t(errorMessageKey(code));
  }
  const trimmedDetail = detail?.trim();
  if (trimmedDetail && trimmedDetail !== code && trimmedDetail !== base) {
    return base ? `${base} · ${trimmedDetail}` : trimmedDetail;
  }
  return base;
}

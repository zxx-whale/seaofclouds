import type { MessageKey } from '../../../shared/i18n';
import type { DemandStatus } from '../../../shared/constants';
import type {
  AttemptDto,
  DemandDetail,
  DemandDto,
  FileChangeDto,
  LogLine,
  PermissionDto,
  PlanDto,
} from './ipc';

export const EXEC_RETRY_MAX = 3;
export const PLAN_REJECT_MAX = 3;

export const DEMAND_STATUS_KEY: Record<DemandStatus, MessageKey> = {
  PENDING: 'demand.status.pending',
  PLAN_REVIEW: 'demand.status.planReview',
  RUNNING: 'demand.status.running',
  AWAITING_ACCEPTANCE: 'demand.status.awaitingAcceptance',
  SUCCESS: 'demand.status.success',
  FAILED: 'demand.status.failed',
  ABORTED: 'demand.status.aborted',
};

export const DEMAND_STAGE_KEY: Record<string, MessageKey> = {
  PLANNING: 'demand.stage.planning',
  QUEUED: 'demand.stage.queued',
  EXECUTING: 'demand.stage.executing',
  VERIFYING: 'demand.stage.verifying',
  ACCEPT_WAITING: 'demand.stage.acceptWaiting',
  DONE: 'demand.stage.done',
};

export const FAILURE_CODE_KEY: Record<string, MessageKey> = {
  PLAN_REJECT_LIMIT: 'errors.PLAN_REJECT_LIMIT',
  PLAN_GEN_FAILED: 'errors.PLAN_GEN_FAILED',
  EXEC_FAILED: 'errors.EXEC_FAILED',
  EXEC_LIMIT: 'errors.EXEC_LIMIT',
  EXEC_TIMEOUT: 'errors.EXEC_TIMEOUT',
  VERIFY_LIMIT: 'errors.VERIFY_LIMIT',
  APP_CRASH: 'errors.APP_CRASH',
  TIMEOUT: 'errors.TIMEOUT',
  LEGACY: 'errors.LEGACY',
  'demand.roleMissing': 'errors.demand.roleMissing',
};

export const RISK_TYPE_KEY: Record<PermissionDto['riskType'], MessageKey> = {
  delete: 'permission.risk.delete',
  overwrite: 'permission.risk.overwrite',
  systemCommand: 'permission.risk.systemCommand',
  outsideProject: 'permission.risk.outsideProject',
  unknown: 'permission.risk.unknown',
};

export const CHANGE_TYPE_KEY: Record<FileChangeDto['changeType'], MessageKey> = {
  ADDED: 'diff.change.added',
  MODIFIED: 'diff.change.modified',
  DELETED: 'diff.change.deleted',
  RENAMED: 'diff.change.renamed',
};

export const ATTEMPT_KIND_KEY: Record<AttemptDto['kind'], MessageKey> = {
  EXECUTE: 'demand.attempt.kind.execute',
  VERIFY: 'demand.attempt.kind.verify',
};

export const DEMAND_LOG_CODE_KEY: Record<string, MessageKey> = {
  'demand.log.planStarted': 'demand.log.planStarted',
  'demand.log.planReady': 'demand.log.planReady',
  'demand.log.executeStarted': 'demand.log.executeStarted',
  'demand.log.executeFinished': 'demand.log.executeFinished',
  'demand.log.executeFailed': 'demand.log.executeFailed',
  'demand.log.verifyStarted': 'demand.log.verifyStarted',
  'demand.log.verifyReady': 'demand.log.verifyReady',
  'demand.log.aborted': 'demand.log.aborted',
  'demand.log.permissionAllowed': 'demand.log.permissionAllowed',
  'demand.log.permissionDenied': 'demand.log.permissionDenied',
  'demand.log.permissionTimeout': 'demand.log.permissionTimeout',
  'demand.log.rollbackDone': 'demand.log.rollbackDone',
  'demand.log.rollbackUnsupported': 'demand.log.rollbackUnsupported',
  'demand.log.queued': 'demand.log.queued',
};

export const ATTEMPT_STATUS_KEY: Record<AttemptDto['status'], MessageKey> = {
  RUNNING: 'demand.attempt.status.running',
  SUCCEEDED: 'demand.attempt.status.succeeded',
  FAILED: 'demand.attempt.status.failed',
  ABORTED: 'demand.attempt.status.aborted',
};

export function failureMessageKey(code: string | null): MessageKey {
  if (code && FAILURE_CODE_KEY[code]) return FAILURE_CODE_KEY[code];
  return 'errors.demand.failureUnknown';
}

export function isActiveDemand(demand: DemandDto): boolean {
  return (
    demand.status === 'PENDING' ||
    demand.status === 'PLAN_REVIEW' ||
    demand.status === 'RUNNING' ||
    demand.status === 'AWAITING_ACCEPTANCE'
  );
}

export function isQueuedDemand(demand: DemandDto): boolean {
  return (
    demand.status === 'PENDING' &&
    (demand.stage === 'QUEUED' || (demand.stage !== 'PLANNING' && demand.queueAhead !== null))
  );
}

export function isPlanningDemand(demand: DemandDto): boolean {
  return demand.status === 'PENDING' && !isQueuedDemand(demand);
}

export function canRetryDemand(demand: DemandDto): boolean {
  return (
    demand.status === 'FAILED' &&
    demand.execRetryCount < EXEC_RETRY_MAX &&
    demand.planRejectCount < PLAN_REJECT_MAX &&
    demand.currentPlanId !== null &&
    ['TIMEOUT', 'APP_CRASH', 'EXEC_FAILED'].includes(demand.failureCode ?? '')
  );
}

export function sortAttempts(attempts: AttemptDto[]): AttemptDto[] {
  return [...attempts].sort((a, b) => b.attemptNo - a.attemptNo);
}

export function findRunningAttempt(
  attempts: AttemptDto[],
  kind: AttemptDto['kind'],
): AttemptDto | null {
  const sorted = sortAttempts(attempts.filter((attempt) => attempt.kind === kind));
  return sorted.find((attempt) => attempt.status === 'RUNNING') ?? sorted[0] ?? null;
}

export function latestAttemptOfKind(
  detail: DemandDetail | undefined,
  kind: AttemptDto['kind'],
): AttemptDto | null {
  if (!detail) return null;
  return findRunningAttempt(detail.attempts, kind);
}

export interface ExecutionProgress {
  current: number;
  total: number;
  ratio: number;
  stepTitle: string | null;
}

function parseStepArg(value: string | number | undefined, total: number): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const rounded = Math.round(value);
    if (rounded >= 1 && (total === 0 || rounded <= total)) return rounded;
    if (rounded === 0 && total > 0) return 1;
    return null;
  }
  if (typeof value === 'string') {
    const slash = value.match(/^(\d+)\/(\d+)$/);
    if (slash) {
      const index = Number(slash[1]);
      if (index >= 1) return index;
    }
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric >= 1) return Math.round(numeric);
  }
  return null;
}

// The main process reports step progress through app log args (`step` / `stepIndex`)
// when available. Without it, fall back to the first plan step as a static start marker.
export function resolveExecutionProgress(
  plan: PlanDto | null | undefined,
  logs: LogLine[],
): ExecutionProgress {
  const total = plan?.steps.length ?? 0;
  let current = total > 0 ? 1 : 0;
  for (let index = logs.length - 1; index >= 0; index -= 1) {
    const line = logs[index];
    if (line.source !== 'app' || !line.args) continue;
    const raw = line.args.step ?? line.args.stepIndex;
    if (raw === undefined) continue;
    const parsed = parseStepArg(raw, total);
    if (parsed !== null) {
      current = total > 0 ? Math.min(parsed, total) : parsed;
      break;
    }
  }
  const ratio = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
  const stepTitle = total > 0 && current >= 1 ? plan?.steps[current - 1]?.title ?? null : null;
  return { current, total, ratio, stepTitle };
}

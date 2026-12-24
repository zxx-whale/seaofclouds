import type { AppErrorCode, DemandDto, DemandStatus } from '../../shared/types'

export class DemandError extends Error {
  constructor(readonly code: AppErrorCode, readonly params?: Record<string, string | number>) { super(code) }
}

export type MachineState = Pick<DemandDto, 'status' | 'stage' | 'planRejectCount' | 'execRetryCount' | 'failureCode'>
export type DemandEvent = 'roleMissing' | 'waitPlan' | 'startPlan' | 'planReady' | 'planFailed' | 'approvePlan' | 'rejectPlan'
  | 'start' | 'executed' | 'verifyReady' | 'failed' | 'timeout' | 'abort' | 'retry' | 'cancelQueued'
  | 'accept' | 'rejectAcceptance' | 'crash'

export function initialState(): MachineState {
  return { status: 'PENDING', stage: 'PLANNING', planRejectCount: 0, execRetryCount: 0, failureCode: null }
}

/** 校验来源状态和阶段。只有取消排队返回 null，调用方在同一事务内删除记录。 */
export function transition(s: MachineState, event: 'cancelQueued'): null
export function transition(s: MachineState, event: Exclude<DemandEvent, 'cancelQueued'>): MachineState
export function transition(s: MachineState, event: DemandEvent): MachineState | null {
  let { planRejectCount, execRetryCount } = s
  const next = (status: DemandStatus, stage: string | null, failureCode: string | null = null) =>
    ({ status, stage, failureCode, planRejectCount, execRetryCount })
  const fail = (code: string) => next('FAILED', 'DONE', code)
  const planning = s.status === 'PENDING' && s.stage === 'PLANNING'
  const executing = s.status === 'RUNNING' && s.stage === 'EXECUTING'
  const verifying = s.status === 'AWAITING_ACCEPTANCE' && s.stage === 'VERIFYING'
  if (event === 'roleMissing' && (planning || executing || verifying)) {
    if (verifying) execRetryCount++
    return fail('demand.roleMissing')
  }
  if (event === 'crash' && (planning || executing || verifying)) {
    execRetryCount++
    return fail('APP_CRASH')
  }
  if (planning) {
    if (event === 'waitPlan') return next('PENDING', 'QUEUED')
    if (event === 'planReady') return next('PLAN_REVIEW', null)
    if (event === 'planFailed') return fail('PLAN_GEN_FAILED')
    if (event === 'timeout') return fail('TIMEOUT')
  }
  if (s.status === 'PLAN_REVIEW') {
    if (event === 'approvePlan') return next('PENDING', 'QUEUED')
    if (event === 'rejectPlan') {
      planRejectCount++
      return planRejectCount >= 3 ? fail('PLAN_REJECT_LIMIT') : next('PENDING', 'PLANNING')
    }
  }
  if (s.status === 'PENDING' && s.stage === 'QUEUED') {
    if (event === 'cancelQueued') return null
    if (event === 'startPlan') return next('PENDING', 'PLANNING')
    if (event === 'start' && execRetryCount < 3) return next('RUNNING', 'EXECUTING')
  }
  if (executing) {
    if (event === 'abort') return next('ABORTED', 'DONE')
    if (event === 'executed') return next('AWAITING_ACCEPTANCE', 'VERIFYING')
  }
  if ((executing || verifying) && (event === 'failed' || event === 'timeout')) {
    execRetryCount++
    return fail(execRetryCount >= 3 ? 'EXEC_LIMIT' : event === 'timeout' ? 'TIMEOUT' : 'EXEC_FAILED')
  }
  if (verifying && event === 'verifyReady') return next('AWAITING_ACCEPTANCE', 'ACCEPT_WAITING')
  if (s.status === 'AWAITING_ACCEPTANCE' && s.stage === 'ACCEPT_WAITING') {
    if (event === 'accept') return next('SUCCESS', 'DONE')
    if (event === 'rejectAcceptance') {
      execRetryCount++
      return execRetryCount >= 3 ? fail('VERIFY_LIMIT') : next('PENDING', 'PLANNING')
    }
  }
  if (event === 'retry' && s.status === 'FAILED') {
    if (planRejectCount >= 3) throw new DemandError('demand.planRejectLimit')
    if (execRetryCount >= 3) throw new DemandError('demand.retryLimit')
    if (['TIMEOUT', 'APP_CRASH', 'EXEC_FAILED', 'demand.roleMissing'].includes(s.failureCode ?? '')) return next('PENDING', 'QUEUED')
  }
  throw new DemandError('demand.invalidState')
}

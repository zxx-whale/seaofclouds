import type { AppErrorCode } from '../../../shared/types'
import { redact } from '../demandLog'

type AutomationCode = Extract<AppErrorCode, `automation.${string}`>

export class AutomationError extends Error {
  constructor(readonly code: AutomationCode, readonly detail?: string) {
    super(code)
  }
}

export function failure(error: unknown) {
  if (error instanceof AutomationError) return error
  return new AutomationError('automation.cliFailed', error instanceof Error ? redact(error.message).slice(0, 200) : undefined)
}

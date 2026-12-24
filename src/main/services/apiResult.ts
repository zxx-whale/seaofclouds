import type { ApiResult, AppError, AppErrorCode } from '../../shared/types'

export function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data }
}

export function fail<T = never>(code: AppErrorCode, detail?: string, params?: Record<string, string | number>): ApiResult<T> {
  const error: AppError = { code }
  if (params) error.params = params
  if (detail) error.detail = detail.slice(0, 500)
  return { ok: false, error }
}

export function errorCode(error: unknown, fallback: AppErrorCode = 'unknown'): AppErrorCode {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code as AppErrorCode
  }
  return fallback
}

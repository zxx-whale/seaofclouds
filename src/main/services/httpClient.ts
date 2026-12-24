import * as electron from 'electron'

/** 使用 Electron 网络栈以复用会话代理，开发/测试环境回退到全局 fetch。 */
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let electronFetch: typeof fetch | undefined
  try { electronFetch = (electron as unknown as { net?: { fetch?: typeof fetch } }).net?.fetch } catch { electronFetch = undefined }
  const options = electronFetch ? { ...init, redirect: 'manual' as RequestRedirect } : init
  const response = electronFetch
    ? await electronFetch(input as string | Request, options)
    : await fetch(input, options)
  if (response.status >= 300 && response.status < 400) throw new Error('Redirect is not allowed')
  return response
}

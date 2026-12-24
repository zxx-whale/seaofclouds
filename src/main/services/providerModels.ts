import type { ProviderProtocol } from '../../shared/providerPresets'

/** 显式传入空数组表示清空选择，只有缺少 models 时才回退到旧字段。 */
export function selectedModels(input: { models?: string[]; model?: string }): string[] {
  return (input.models ?? [input.model ?? '']).map((model) => model.trim()).filter(Boolean)
}

/** 保留旧版单模型字符串，即使模型名恰好是合法的 JSON 数字。 */
export function readModels(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return selectedModels({ models: parsed.filter((id) => typeof id === 'string') })
  } catch { /* 旧版直接存储模型名 */ }
  return selectedModels({ model: value })
}

export function normalizeModelsUrl(baseUrl: string, protocol: ProviderProtocol = 'openai-compatible'): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (base.endsWith('/models')) {
    return protocol === 'azure-openai' && !base.includes('openai.azure.com') ? base + '?api-version=2024-10-21' : base
  }
  switch (protocol) {
    case 'anthropic-messages':
      return base + (base.endsWith('/v1') ? '/models' : '/v1/models')
    case 'google-gemini':
      return base + (base.endsWith('/v1beta') ? '/models' : '/v1beta/models')
    case 'azure-openai':
      if (!base.includes('openai.azure.com')) return base + '/models?api-version=2024-10-21'
      return base.replace(/\/openai(?:\/v1)?$/, '') + '/openai/v1/models'
    default:
      return base + '/models'
  }
}

/** 只解析协议对应字段，并兼容旧的 OpenAI 字符串数组。 */
export function extractModels(body: unknown, protocol: ProviderProtocol = 'openai-compatible'): string[] {
  if (!body || typeof body !== 'object') return []
  const google = protocol === 'google-gemini'
  const data = google ? ('models' in body ? body.models : []) : ('data' in body ? body.data : body)
  if (!Array.isArray(data)) return []
  const ids: string[] = []
  for (const item of data) {
    const id = google ? item?.name : typeof item === 'string' ? item : item?.id
    if (typeof id !== 'string') continue
    const model = google ? id.replace(/^models\//, '') : id
    if (model) ids.push(model)
  }
  return ids
}

function authHeaders(protocol: ProviderProtocol, key: string): Record<string, string> {
  switch (protocol) {
    case 'anthropic-messages': return { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    case 'google-gemini': return { 'x-goog-api-key': key }
    case 'azure-openai': return { 'api-key': key, Authorization: 'Bearer ' + key }
    default: return { Authorization: 'Bearer ' + key }
  }
}

/** 在截断前处理完整的密钥与常见认证头，避免截断后遗漏密钥前缀。 */
function safeDetail(message: string, key: string): string {
  let detail = message
  if (key) {
    detail = detail.split(key).join('****').split(encodeURIComponent(key)).join('****')
  }
  return detail.replace(/bearer\s+[^\s"']+/gi, 'Bearer ****')
    .replace(/((?:x-goog-api-key|x-api-key|api[-_]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1****')
    .slice(0, 500)
}

function serverMessage(body: unknown): string {
  if (typeof body === 'string') return body
  if (!body || typeof body !== 'object') return ''
  const error = 'error' in body ? body.error : body
  if (typeof error === 'string') return error
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : ''
}

/** 只有此类错误可传到渲染进程，其他异常统一隐藏细节。 */
export class ModelRequestError extends Error {}

/** 连接测试和拉取模型共用请求。禁止跨地址重定向带走自定义认证头。 */
export async function requestModels(baseUrl: string, protocol: ProviderProtocol, key: string): Promise<string[]> {
  const signal = AbortSignal.timeout(15_000)
  let response: Response
  let text: string
  try {
    response = await fetch(normalizeModelsUrl(baseUrl, protocol), {
      method: 'GET', signal, redirect: 'error',
      headers: { Accept: 'application/json', ...authHeaders(protocol, key) },
    })
    text = await response.text()
  } catch {
    // 底层异常可能回显无效的 header 或 URL，不能原样传出。
    throw new ModelRequestError(signal.aborted ? 'Request timed out' : 'Request failed')
  }
  let body: unknown
  try { body = text ? JSON.parse(text) : null } catch {
    if (response.ok) throw new ModelRequestError('Invalid model response')
    body = text
  }
  if (!response.ok) {
    const message = serverMessage(body)
    throw new ModelRequestError(safeDetail(message || 'HTTP ' + response.status, key))
  }
  const models = extractModels(body, protocol)
  if (key && models.some((model) => model.includes(key))) throw new ModelRequestError('Invalid model response')
  return models
}

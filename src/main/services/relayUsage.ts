import type { RelayUsageDto } from '../../shared/types'
import { appFetch } from './httpClient'

/** 只从用户配置的同一 origin 派生候选根路径，不接受凭证或查询参数。 */
export function deriveRelayRoots(baseUrl: string): string[] {
  const url = URL.parse(baseUrl.trim())
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return []
  const base = url.href.replace(/\/+$/, '')
  const roots = [base]
  if (/\/v1$/i.test(base)) roots.push(base.slice(0, -3))
  if (/\/api\/v1$/i.test(base)) roots.push(base.slice(0, -7))
  return [...new Set(roots)]
}

/** billing 协议以美分返回用量，接受十进制字符串，拒绝负数与非有限值。 */
export function parseBillingUsage(json: unknown): number | null {
  if (!json || typeof json !== 'object') return null
  const raw = (json as { total_usage?: unknown }).total_usage
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^\d+(?:\.\d+)?$/.test(raw.trim()))) return null
  const amount = Number(raw)
  return Number.isFinite(amount) && amount >= 0 ? amount / 100 : null
}

function localDate(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

/** 用日历加减跨越夏令时，不能固定减去 24 小时。 */
export function dailyQueryDates(days: number, today = new Date()): string[] {
  if (!Number.isInteger(days) || days < 1 || days > 7) return []
  return Array.from({ length: days }, (_, index) => localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1 + index)))
}

/** 复用已校验的同源根路径，/v1 地址不能重复拼接 /v1。 */
export function deriveSub2ApiUsageUrls(baseUrl: string): string[] {
  return [...new Set(deriveRelayRoots(baseUrl).map(root => /\/v1$/i.test(root) ? root + '/usage' : root + '/v1/usage'))]
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function nonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function sub2ApiCurrency(json: Record<string, unknown>): string {
  return typeof json.unit === 'string' && /^[A-Z]{3}$/.test(json.unit) ? json.unit : 'USD'
}

/** actual_cost 是实际扣费，只有缺失时才使用 cost，不能把 0 当成缺失。 */
function sub2ApiCost(value: unknown): number | null {
  const row = record(value)
  const cost = row?.actual_cost ?? row?.cost
  return nonNegative(cost) ? cost : null
}

export function parseSub2ApiUsage(json: unknown): { balance: number; used: number; currency: string } | null {
  const value = record(json)
  if (!value) return null
  const balance = value.remaining ?? value.balance
  if (!nonNegative(balance)) return null
  const total = record(record(value.usage)?.total)?.actual_cost
  let used = nonNegative(total) ? total : null
  if (used === null && Array.isArray(value.daily_usage)) {
    const costs = value.daily_usage.map(sub2ApiCost)
    const sum = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0)
    if (costs.every(cost => cost !== null) && Number.isFinite(sum)) used = sum
  }
  // 余额字段可独立使用，缺少有效统计时按协议返回 0，不从页面 HTML 猜测金额。
  return { balance, used: used ?? 0, currency: sub2ApiCurrency(value) }
}

/** 按本地日历补齐缺日，只接受有效的非负每日金额，避免残缺图表显示为成功。 */
export function parseSub2ApiDaily(json: unknown, days = 7, today = new Date()): { date: string; used: number }[] | null {
  const value = record(json)
  const dates = dailyQueryDates(days, today)
  if (!value || !Array.isArray(value.daily_usage) || !dates.length) return null
  const amounts = new Map(dates.map(date => [date, 0]))
  for (const entry of value.daily_usage) {
    const row = record(entry)
    if (!row || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null
    const parsed = new Date(row.date + 'T00:00:00Z')
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== row.date) return null
    if (!amounts.has(row.date)) continue
    const cost = sub2ApiCost(row)
    if (cost === null) return null
    const sum = amounts.get(row.date)! + cost
    if (!Number.isFinite(sum)) return null
    amounts.set(row.date, sum)
  }
  return dates.map(date => ({ date, used: amounts.get(date)! }))
}

type JsonResult = { status: 'ok'; value: unknown } | { status: 'unsupported' | 'failed'; error: string }

/** 流式限制响应体，避免把中转站错误页或无限响应完整载入内存。 */
export async function readBillingJson(url: string, key: string, fetchImpl: typeof fetch = appFetch): Promise<JsonResult> {
  const signal = AbortSignal.timeout(8000)
  try {
    const response = await fetchImpl(url, { method: 'GET', headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal })
    if (!response.ok) {
      await response.body?.cancel()
      return { status: response.status === 404 ? 'unsupported' : 'failed', error: 'HTTP ' + response.status }
    }
    const limit = 64 * 1024
    if (Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      return { status: 'unsupported', error: 'Invalid billing response' }
    }
    if (!response.body) return { status: 'unsupported', error: 'Invalid billing response' }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let bytes = 0
    try {
      while (true) {
        signal.throwIfAborted()
        const part = await reader.read()
        if (part.done) break
        bytes += part.value.byteLength
        if (bytes > limit) { await reader.cancel(); return { status: 'unsupported', error: 'Invalid billing response' } }
        chunks.push(part.value)
      }
    } finally { reader.releaseLock() }
    try { return { status: 'ok', value: JSON.parse(Buffer.concat(chunks).toString('utf8')) } }
    catch { return { status: 'unsupported', error: 'Invalid billing response' } }
  } catch {
    // 不返回异常 message，第三方库异常可能带 URL、请求头或响应正文。
    return { status: 'failed', error: signal.aborted ? 'Request timed out' : 'Request failed' }
  }
}

export interface RelayUsageProvider { id: string; baseUrl: string; apiKey: string; supported?: boolean }

/** Sub2API 一次返回每日统计，复用 billing 的请求限制和脱敏，不读取其它管理接口。 */
export async function querySub2ApiDailyUsage(provider: RelayUsageProvider, days = 7,
  config: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<RelayUsageDto> {
  const today = config.now?.() ?? new Date()
  const result = (status: RelayUsageDto['status'], error?: string): RelayUsageDto => ({
    providerId: provider.id, status, days: [], currency: 'USD', fetchedAt: today.toISOString(), ...(error ? { error } : {}),
  })
  const urls = deriveSub2ApiUsageUrls(provider.baseUrl)
  if (provider.supported === false || !urls.length || !dailyQueryDates(days, today).length) return result('unsupported')
  if (!provider.apiKey.trim()) return result('failed', 'MISSING_API_KEY')
  let failure: string | undefined
  for (const url of urls) {
    const reply = await readBillingJson(url, provider.apiKey, config.fetchImpl)
    if (reply.status === 'failed') failure = reply.error
    if (reply.status !== 'ok') continue
    const daily = parseSub2ApiDaily(reply.value, days, today)
    const value = record(reply.value)
    if (daily && value) return { ...result('ok'), days: daily, currency: sub2ApiCurrency(value) }
  }
  return failure ? result('failed', failure) : result('unsupported')
}

/** 每个候选根路径按天并发查询，任意一天失败时返回完整状态，不显示残缺统计。 */
export async function queryRelayDailyUsage(provider: RelayUsageProvider, days = 7,
  config: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<RelayUsageDto> {
  const today = config.now?.() ?? new Date()
  const result = (status: RelayUsageDto['status'], error?: string): RelayUsageDto => ({
    providerId: provider.id, status, days: [], currency: 'USD', fetchedAt: today.toISOString(), ...(error ? { error } : {}),
  })
  const dates = dailyQueryDates(days, today)
  const roots = deriveRelayRoots(provider.baseUrl)
  if (provider.supported === false || !roots.length || !dates.length) return result('unsupported')
  if (!provider.apiKey.trim()) return result('failed', 'MISSING_API_KEY')
  let failure: string | undefined
  for (const root of roots) {
    const replies = await Promise.allSettled(dates.map(async date => {
      const [year, month, day] = date.split('-').map(Number)
      const next = localDate(new Date(year, month - 1, day + 1))
      const reply = await readBillingJson(root + '/dashboard/billing/usage?start_date=' + date + '&end_date=' + next, provider.apiKey, config.fetchImpl)
      if (reply.status !== 'ok') return reply
      const used = parseBillingUsage(reply.value)
      return used === null ? { status: 'unsupported' as const, error: 'Invalid billing response' } : { status: 'ok' as const, date, used }
    }))
    if (replies.every(reply => reply.status === 'fulfilled' && reply.value.status === 'ok')) {
      return { ...result('ok'), days: replies.map(reply => {
        const value = (reply as PromiseFulfilledResult<{ date: string; used: number }>).value
        return { date: value.date, used: value.used }
      }) }
    }
    for (const reply of replies) {
      if (reply.status === 'rejected') failure = 'Request failed'
      else if (reply.value.status === 'failed') failure = reply.value.error
    }
  }
  // 只有 billing 所有候选均失败才尝试 Sub2API，成功路径仍保持七次逐日请求。
  const fallback = await querySub2ApiDailyUsage(provider, days, { ...config, now: () => today })
  if (fallback.status === 'ok') return fallback
  return failure ? result('failed', failure) : result('unsupported')
}

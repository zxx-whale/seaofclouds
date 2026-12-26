import type Database from 'better-sqlite3'
import { z } from 'zod'
import { providerPresets } from '../../shared/providerPresets'
import type { BalanceItemDto, BalanceQueryResult, RelayUsageDto } from '../../shared/types'
import { redact } from './demandLog'
import { SecretService } from './secretService'
import { appFetch } from './httpClient'
import { deriveRelayRoots, deriveSub2ApiUsageUrls, parseBillingUsage, parseSub2ApiUsage, queryRelayDailyUsage, readBillingJson } from './relayUsage'
export { deriveRelayRoots, parseBillingUsage, queryRelayDailyUsage } from './relayUsage'

type Provider = { id: string; name: string; base_url: string; kind: string }
const endpoints = {
  deepseek: 'https://api.deepseek.com/user/balance',
  moonshot: 'https://api.moonshot.cn/v1/users/me/balance',
  openrouter: 'https://openrouter.ai/api/v1/credits',
} as const
type NativeBalanceKind = keyof typeof endpoints
type BalanceKind = NativeBalanceKind | 'relay'

/** 认可已知厂商的固定 HTTPS origin，自定义提供商使用其配置的中转站地址。 */
export function balanceSupport(baseUrl: string, kind?: string): BalanceKind | undefined {
  const url = URL.parse(baseUrl)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return
  if (url.protocol === 'https:') {
    const native = (Object.keys(endpoints) as NativeBalanceKind[])
      .find(candidate => new URL(endpoints[candidate]).origin === url.origin)
    if (native) return native
  }
  return kind === 'custom' ? 'relay' : undefined
}

/** 生成中转站的候选根地址，/v1 地址会额外尝试去掉 /v1 的根地址。 */
export function relayBillingPrefixes(baseUrl: string): string[] {
  return deriveRelayRoots(baseUrl)
}

// 接受 JSON number 与十进制字符串，拒绝空串、布尔值和非有限值。
const amount = z.union([z.number(), z.string().trim().regex(/^[+-]?\d+(?:\.\d+)?$/)])
  .transform(Number).pipe(z.number().finite())
const nonNegativeAmount = amount.refine(value => value >= 0)
const deepseek = z.object({ balance_infos: z.tuple([z.object({
  total_balance: amount, currency: z.string().trim().regex(/^[A-Z]{3}$/).default('CNY'),
})]).rest(z.unknown()) })
const moonshot = z.object({ data: z.object({ available_balance: amount }) })
const openrouter = z.object({ data: z.object({ total_credits: amount, total_usage: amount }) })
const relaySubscription = z.object({ hard_limit_usd: nonNegativeAmount })

/** 解析中转站订阅总额与以美分表示的近 30 天用量。 */
export function parseRelayBilling(subscriptionJson: unknown, usageJson: unknown) {
  const hardLimit = relaySubscription.parse(subscriptionJson).hard_limit_usd
  const used = parseBillingUsage(usageJson)
  if (used === null) throw new Error('Invalid balance response')
  return { balance: hardLimit - used, used, currency: 'USD' }
}

/** 仅返回已知厂商余额，解析异常由调用方映射为不含响应正文的短错误。 */
export function parseBalance(kind: NativeBalanceKind, json: unknown) {
  switch (kind) {
    case 'deepseek': {
      const [first] = deepseek.parse(json).balance_infos
      return { balance: first.total_balance, currency: first.currency }
    }
    case 'moonshot':
      return { balance: moonshot.parse(json).data.available_balance, currency: 'CNY' }
    case 'openrouter': {
      const { total_credits, total_usage } = openrouter.parse(json).data
      return { balance: z.number().finite().parse(total_credits - total_usage), currency: 'USD' }
    }
  }
}

type JsonResult = { ok: true; value: unknown } | { ok: false; error: string }

export class BalanceService {
  private readonly secrets: SecretService
  private readonly usageCache = new Map<string, { stamp: number; result: Promise<RelayUsageDto> }>()

  /** 缓存绑定当前地址与密钥，修改配置后不会沿用旧账号的统计。 */
  async usage(providerId: string, days = 7): Promise<RelayUsageDto> {
    const now = this.config.now?.() ?? new Date()
    const empty = (status: RelayUsageDto['status'], error?: string): RelayUsageDto => ({
      providerId, status, days: [], currency: 'USD', fetchedAt: now.toISOString(), ...(error ? { error } : {}),
    })
    if (!Number.isInteger(days) || days < 1 || days > 7) return empty('unsupported')
    const provider = this.db.prepare('SELECT id,name,base_url,kind FROM providers WHERE id=? AND enabled=1').get(providerId) as Provider | undefined
    if (!provider || balanceSupport(provider.base_url, provider.kind) !== 'relay') return empty('unsupported')
    let key = ''
    try { key = this.secrets.read(providerId)?.trim() ?? '' } catch { /* 解密失败只返回状态 */ }
    if (!key) return empty('failed', 'MISSING_API_KEY')
    const fingerprint = JSON.stringify([provider.id, provider.base_url, key, days])
    const cached = this.usageCache.get(fingerprint)
    if (cached && now.getTime() - cached.stamp < 300000) return structuredClone(await cached.result)
    // 同一账号重复展开共用在途请求，避免瞬间发起多组逐日查询。
    for (const [id, entry] of this.usageCache) {
      if (now.getTime() - entry.stamp >= 300000) this.usageCache.delete(id)
    }
    const result = queryRelayDailyUsage({ id: provider.id, baseUrl: provider.base_url, apiKey: key }, days, this.config)
    this.usageCache.set(fingerprint, { stamp: now.getTime(), result })
    const reply = await result
    // 临时网络错误不缓存五分钟，让界面的“重试”能立即重新发起请求。
    if (reply.status === 'failed' && this.usageCache.get(fingerprint)?.result === result) this.usageCache.delete(fingerprint)
    return structuredClone(reply)
  }

  constructor(private readonly db: Database.Database, private readonly config: { now?: () => Date; fetchImpl?: typeof fetch } = {}) {
    this.secrets = new SecretService(db)
  }

  async queryAll(): Promise<BalanceQueryResult & { error?: 'balance.queryFailed' }> {
    this.usageCache.clear()
    try {
      const providers = this.db.prepare<[], Provider>('SELECT id,name,base_url,kind FROM providers WHERE enabled=1').all()
      const items = await Promise.all(providers.map(provider => this.query(provider)))
      return { items, fetchedAt: (this.config.now?.() ?? new Date()).toISOString() }
    } catch {
      // 列表读取失败时让 IPC 返回失败，避免把数据库异常显示为“没有提供商”。
      return { items: [], fetchedAt: new Date().toISOString(), error: 'balance.queryFailed' }
    }
  }

  private async requestJson(url: string, key: string): Promise<JsonResult> {
    const reply = await readBillingJson(url, key, this.config.fetchImpl)
    return reply.status === 'ok' ? { ok: true, value: reply.value } : { ok: false, error: reply.error === 'Invalid billing response' ? 'Invalid balance response' : reply.error }
  }

  private async relay(provider: Provider, item: Pick<BalanceItemDto, 'providerId' | 'providerName'>, key: string): Promise<BalanceItemDto> {
    if (!key) return { ...item, status: 'failed', error: 'MISSING_API_KEY' }
    const prefixes = relayBillingPrefixes(provider.base_url)
    const now = this.config.now?.() ?? new Date()
    const day = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset))
      .toISOString().slice(0, 10)
    const startDate = day(-29)
    const endDate = day(1)
    let lastError = 'Invalid balance response'

    for (const prefix of prefixes) {
      const subscription = await this.requestJson(prefix + '/dashboard/billing/subscription', key)
      if (!subscription.ok) { lastError = subscription.error; continue }
      if (!relaySubscription.safeParse(subscription.value).success) { lastError = 'Invalid balance response'; continue }

      const usage = await this.requestJson(prefix + '/dashboard/billing/usage?start_date=' + startDate + '&end_date=' + endDate, key)
      if (!usage.ok) { lastError = usage.error; continue }
      try {
        return { ...item, status: 'ok', ...parseRelayBilling(subscription.value, usage.value) }
      } catch {
        lastError = 'Invalid balance response'
      }
    }
    // 部分中转站的 billing 路径返回 HTML 200，仅无效响应触发协议回退，认证和网络错误保持原语义。
    if (lastError === 'Invalid balance response') {
      for (const url of deriveSub2ApiUsageUrls(provider.base_url)) {
        const reply = await this.requestJson(url, key)
        if (!reply.ok) continue
        const parsed = parseSub2ApiUsage(reply.value)
        if (parsed) return { ...item, status: 'ok', ...parsed }
      }
    }
    return { ...item, status: 'failed', error: lastError }
  }

  /** 每个提供商独立查询，异常、响应正文和认证头均不能传给渲染层。 */
  private async query(provider: Provider): Promise<BalanceItemDto> {
    const item = { providerId: provider.id, providerName: provider.name }
    const kind = balanceSupport(provider.base_url, provider.kind)
    if (!kind) return { ...item, status: 'unsupported' }

    let key = ''
    try { key = this.secrets.read(provider.id)?.trim() ?? '' }
    catch { key = '' }
    if (!key && kind !== 'relay') {
      const preset = providerPresets.find(p => p.defaultBaseUrl && new URL(p.defaultBaseUrl).origin === new URL(endpoints[kind]).origin)
      if (preset?.envKey) key = process.env[preset.envKey]?.trim() ?? ''
    }
    if (!key) return { ...item, status: 'failed', error: 'MISSING_API_KEY' }
    if (kind === 'relay') return this.relay(provider, item, key)

    const endpoint = endpoints[kind]
    const signal = AbortSignal.timeout(8000)
    let reason = 'Request failed'
    try {
      const response = await (this.config.fetchImpl ?? appFetch)(endpoint, {
        method: 'GET', headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal,
      })
      if (!response.ok) return { ...item, status: 'failed', error: 'HTTP ' + response.status }
      reason = 'Invalid balance response'
      const result = parseBalance(kind, await response.json())
      if (result.currency === key) throw new Error(reason)
      return { ...item, status: 'ok', ...result }
    } catch {
      return { ...item, status: 'failed', error: redact(signal.aborted ? 'Request timed out' : reason, key).slice(0, 200) }
    }
  }
}

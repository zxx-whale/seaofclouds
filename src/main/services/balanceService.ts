import type Database from 'better-sqlite3'
import { z } from 'zod'
import { providerPresets } from '../../shared/providerPresets'
import type { BalanceItemDto, BalanceQueryResult } from '../../shared/types'
import { redact } from './demandLog'
import { SecretService } from './secretService'

type Provider = { id: string; name: string; base_url: string }
const endpoints = {
  deepseek: 'https://api.deepseek.com/user/balance',
  moonshot: 'https://api.moonshot.cn/v1/users/me/balance',
  openrouter: 'https://openrouter.ai/api/v1/credits',
} as const
type BalanceKind = keyof typeof endpoints

/** 只认可原生 HTTPS 地址。请求始终使用固定端点，不拼接用户提供的路径。 */
export function balanceSupport(baseUrl: string): BalanceKind | undefined {
  const url = URL.parse(baseUrl)
  if (!url || url.protocol !== 'https:' || url.username || url.password) return
  return (Object.keys(endpoints) as BalanceKind[]).find(kind => new URL(endpoints[kind]).origin === url.origin)
}

// 允许十进制字符串，但不能把 null、空串或布尔值当成余额 0。
const amount = z.union([z.number(), z.string().trim().regex(/^[+-]?\d+(?:\.\d+)?$/)])
  .transform(Number).pipe(z.number().finite())
const deepseek = z.object({ balance_infos: z.tuple([z.object({
  total_balance: amount, currency: z.string().trim().regex(/^[A-Z]{3}$/).default('CNY'),
})]).rest(z.unknown()) })
const moonshot = z.object({ data: z.object({ available_balance: amount }) })
const openrouter = z.object({ data: z.object({ total_credits: amount, total_usage: amount }) })

/** 仅返回原币种余额，解析异常由调用方统一映射，不透传响应正文。 */
export function parseBalance(kind: BalanceKind, json: unknown) {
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

export class BalanceService {
  private readonly secrets: SecretService

  constructor(private readonly db: Database.Database, private readonly config: { now?: () => Date; fetchImpl?: typeof fetch } = {}) {
    this.secrets = new SecretService(db)
  }

  async queryAll(): Promise<BalanceQueryResult & { error?: 'balance.queryFailed' }> {
    try {
      const providers = this.db.prepare<[], Provider>('SELECT id,name,base_url FROM providers WHERE enabled=1').all()
      const items = await Promise.all(providers.map(provider => this.query(provider)))
      return { items, fetchedAt: (this.config.now?.() ?? new Date()).toISOString() }
    } catch {
      // 列表读取失败时让 IPC 返回失败，避免把数据库异常显示为“没有提供商”。
      return { items: [], fetchedAt: new Date().toISOString(), error: 'balance.queryFailed' }
    }
  }

  /** 每个提供商独立超时。底层异常、响应正文和认证头均不能传给渲染层。 */
  private async query(provider: Provider): Promise<BalanceItemDto> {
    const item = { providerId: provider.id, providerName: provider.name }
    const kind = balanceSupport(provider.base_url)
    if (!kind) return { ...item, status: 'unsupported' }
    const endpoint = endpoints[kind]
    const signal = AbortSignal.timeout(8000)
    let key = ''
    let reason = 'Request failed'
    try {
      key = this.secrets.read(provider.id)?.trim() ?? ''
      if (!key) {
        const origin = new URL(endpoint).origin
        const preset = providerPresets.find(p => p.defaultBaseUrl && new URL(p.defaultBaseUrl).origin === origin)
        if (preset?.envKey) key = process.env[preset.envKey]?.trim() ?? ''
      }
      if (!key) return { ...item, status: 'failed', error: 'MISSING_API_KEY' }
      const response = await (this.config.fetchImpl ?? fetch)(endpoint, {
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

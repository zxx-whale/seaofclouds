import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { ipcMain } from 'electron'
import { registerUsageIpc } from '../../src/main/ipc/usage'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialMigrationSql } from '../../src/main/db/migrationSql'
import { BalanceService } from '../../src/main/services/balanceService'
import { dailyQueryDates, deriveRelayRoots, deriveSub2ApiUsageUrls, parseBillingUsage, parseSub2ApiDaily, parseSub2ApiUsage, queryRelayDailyUsage, querySub2ApiDailyUsage, readBillingJson } from '../../src/main/services/relayUsage'
import { SecretService } from '../../src/main/services/secretService'
import { CHART_COLORS, formatBalance, isBalanceLow } from '../../src/renderer/src/lib/billing'

vi.mock('electron', () => ({ app: { isReady: () => false }, ipcMain: { handle: vi.fn() }, safeStorage: { isEncryptionAvailable: () => false } }))
afterEach(() => { vi.restoreAllMocks() })
const now = () => new Date(2026, 11, 26, 12)
const provider = { id: 'p', baseUrl: 'https://relay.example', apiKey: 'private-test-key' }
const sub2ApiPayload = {
  balance: 25, remaining: 20, unit: 'USD', isValid: true, planName: '钱包余额',
  daily_usage: [
    { date: '2026-12-26', requests: 8, actual_cost: 3.29, cost: 6.86 },
    { date: '2026-12-24', requests: 4, actual_cost: 0, cost: 2 },
    { date: '2026-12-22', requests: 1, cost: 1.5 },
    { date: '2026-12-01', requests: 1, actual_cost: 2, cost: 4 },
  ],
  usage: { today: { actual_cost: 3.29 }, total: { actual_cost: 16.17, cost: 33.72 } },
  model_stats: [],
}

describe('M9 余额显示与解析', () => {
  it('两种符号只改前缀，非有限值归零，低余额继续按数值比较', () => {
    expect(formatBalance(12.34, 'cny')).toBe('￥12.34')
    expect(formatBalance(12.34, 'usd')).toBe('$12.34')
    expect(formatBalance(-1.2, 'usd')).toBe('$-1.20')
    expect(formatBalance(NaN)).toBe('￥0.00')
    expect(formatBalance(Infinity, 'usd')).toBe('$0.00')
    expect(isBalanceLow({ providerId: 'p', providerName: 'p', status: 'ok', balance: 10 }, 20)).toBe(true)
    expect(isBalanceLow({ providerId: 'p', providerName: 'p', status: 'ok', balance: 20 }, 20)).toBe(false)
    expect(CHART_COLORS).toEqual(Array.from({ length: 6 }, (_, i) => 'var(--chart-' + (i + 1) + ')'))
  })
  it('billing 以美分解析，非法、负数与非对象返回 null', () => {
    expect(parseBillingUsage({ total_usage: 1234 })).toBe(12.34)
    expect(parseBillingUsage({ total_usage: ' 1250.5 ' })).toBe(12.505)
    expect(parseBillingUsage({ total_usage: 0 })).toBe(0)
    for (const total_usage of [-1, '-1', '', ' ', false, null, Infinity, NaN, '1e3', 'secret']) {
      expect(parseBillingUsage({ total_usage })).toBeNull()
    }
    for (const json of [null, {}, 'html']) expect(parseBillingUsage(json)).toBeNull()
  })
  it('根地址归一且始终同源，拒绝凭证、参数及非 HTTP 协议', () => {
    expect(deriveRelayRoots('https://relay.example/v1/')).toEqual(['https://relay.example/v1', 'https://relay.example'])
    expect(deriveRelayRoots('https://relay.example/api/v1/')).toEqual([
      'https://relay.example/api/v1', 'https://relay.example/api', 'https://relay.example',
    ])
    expect(deriveRelayRoots('https://relay.example///')).toEqual(['https://relay.example'])
    for (const url of ['bad', 'file:///x', 'https://user:pass@relay.example', 'https://relay.example?q=key', 'https://relay.example/#x']) {
      expect(deriveRelayRoots(url)).toEqual([])
    }
    expect(dailyQueryDates(3, new Date(2026, 0, 1))).toEqual(['2025-12-30', '2025-12-31', '2026-01-01'])
    expect(dailyQueryDates(8)).toEqual([])
  })
})

describe('M9c Sub2API 余额与每日统计', () => {
  it('同源派生 /v1/usage，去重并拒绝带凭证、参数和非法协议的地址', () => {
    expect(deriveSub2ApiUsageUrls(provider.baseUrl)).toEqual([provider.baseUrl + '/v1/usage'])
    expect(deriveSub2ApiUsageUrls(provider.baseUrl + '/v1/')).toEqual([provider.baseUrl + '/v1/usage'])
    expect(deriveSub2ApiUsageUrls(provider.baseUrl + '/api/v1')).toEqual([
      provider.baseUrl + '/api/v1/usage', provider.baseUrl + '/v1/usage',
    ])
    expect(deriveSub2ApiUsageUrls(provider.baseUrl + '/custom')).toEqual([provider.baseUrl + '/custom/v1/usage'])
    expect(deriveSub2ApiUsageUrls('http://localhost:3000/v1')).toEqual(['http://localhost:3000/v1/usage'])
    for (const url of ['bad', 'file:///x', 'https://user:pass@relay.example', provider.baseUrl + '?key=x', provider.baseUrl + '#x']) {
      expect(deriveSub2ApiUsageUrls(url)).toEqual([])
    }
  })

  it('remaining 优先于 balance，实际总扣费优先，缺少总额时累计每日实际扣费', () => {
    expect(parseSub2ApiUsage(sub2ApiPayload)).toEqual({ balance: 20, used: 16.17, currency: 'USD' })
    expect(parseSub2ApiUsage({ ...sub2ApiPayload, remaining: 0, usage: { total: { actual_cost: 0 } } }))
      .toEqual({ balance: 0, used: 0, currency: 'USD' })
    const fallback = parseSub2ApiUsage({ ...sub2ApiPayload, remaining: null, usage: { total: { actual_cost: Infinity } }, unit: 'CNY' })!
    expect(fallback).toMatchObject({ balance: 25, currency: 'CNY' })
    expect(fallback.used).toBeCloseTo(6.79)
    expect(parseSub2ApiUsage({ balance: 5 })).toEqual({ balance: 5, used: 0, currency: 'USD' })
    expect(parseSub2ApiUsage({ balance: 5, daily_usage: [], unit: 'usd' })).toEqual({ balance: 5, used: 0, currency: 'USD' })
    expect(parseSub2ApiUsage({ balance: 5, unit: 'not-a-currency', daily_usage: [{ actual_cost: -1 }] }))
      .toEqual({ balance: 5, used: 0, currency: 'USD' })
  })

  it('拒绝无效余额，不把非法 remaining 偷换为 balance 或接受字符串金额', () => {
    for (const json of [null, [], {}, 'html', false]) expect(parseSub2ApiUsage(json)).toBeNull()
    for (const balance of [-1, NaN, Infinity, '5', true, '', {}]) {
      expect(parseSub2ApiUsage({ balance })).toBeNull()
      expect(parseSub2ApiUsage({ remaining: balance, balance: 20 })).toBeNull()
    }
    // 统计字段可缺失，非法统计不会污染独立有效的余额，也不能累计为非有限数。
    expect(parseSub2ApiUsage({ balance: 1, usage: { total: { actual_cost: -1 } } })?.used).toBe(0)
    expect(parseSub2ApiUsage({ balance: 1, daily_usage: [{ cost: Number.MAX_VALUE }, { cost: Number.MAX_VALUE }] })?.used).toBe(0)
  })

  it('最近七天排序并补缺日为 0，actual_cost 为 0 不使用标价，旧日期排除', () => {
    expect(parseSub2ApiDaily(sub2ApiPayload, 7, now())).toEqual([
      { date: '2026-12-20', used: 0 }, { date: '2026-12-21', used: 0 },
      { date: '2026-12-22', used: 1.5 }, { date: '2026-12-23', used: 0 },
      { date: '2026-12-24', used: 0 }, { date: '2026-12-25', used: 0 },
      { date: '2026-12-26', used: 3.29 },
    ])
    expect(parseSub2ApiDaily({ daily_usage: [] }, 3, new Date(2026, 0, 1))).toEqual([
      { date: '2025-12-30', used: 0 }, { date: '2025-12-31', used: 0 }, { date: '2026-01-01', used: 0 },
    ])
    expect(parseSub2ApiDaily({ daily_usage: [
      { date: '2026-12-26', actual_cost: null, cost: 2 }, { date: '2026-12-26', actual_cost: 3, cost: 4 },
    ] }, 1, now())).toEqual([{ date: '2026-12-26', used: 5 }])
  })

  it('每日统计缺数组、非法日期或非负有限金额校验失败时返回 null', () => {
    for (const json of [null, [], {}, { daily_usage: {} }]) expect(parseSub2ApiDaily(json, 7, now())).toBeNull()
    for (const row of [null, {}, { date: '2026-02-30', cost: 1 }, { date: '2026-12-26T00:00:00Z', cost: 1 },
      ...[-1, NaN, Infinity, '1', false, {}].map(actual_cost => ({ date: '2026-12-26', actual_cost, cost: 5 })),
      { date: '2026-12-26' }]) {
      expect(parseSub2ApiDaily({ daily_usage: [row] }, 7, now())).toBeNull()
    }
    for (const days of [0, 8, 1.5, NaN]) expect(parseSub2ApiDaily(sub2ApiPayload, days, now())).toBeNull()
    expect(parseSub2ApiDaily({ daily_usage: [
      { date: '2026-12-26', cost: Number.MAX_VALUE }, { date: '2026-12-26', cost: Number.MAX_VALUE },
    ] }, 1, now())).toBeNull()
  })

  it('一次请求得到每日统计，复用 Bearer、8 秒超时及禁止重定向限制', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json(sub2ApiPayload))
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const result = await querySub2ApiDailyUsage(provider, 7, { now, fetchImpl })
    expect(result).toEqual({ providerId: 'p', status: 'ok', currency: 'USD', fetchedAt: now().toISOString(), days: parseSub2ApiDaily(sub2ApiPayload, 7, now()) })
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(provider.baseUrl + '/v1/usage', expect.objectContaining({
      method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + provider.apiKey }, signal: expect.any(AbortSignal),
    }))
    expect(timeout).toHaveBeenCalledWith(8000)
    const foreignCurrency = await querySub2ApiDailyUsage(provider, 1, {
      now, fetchImpl: vi.fn<typeof fetch>(async () => Response.json({ daily_usage: [], unit: 'EUR' })),
    })
    expect(foreignCurrency).toMatchObject({ status: 'ok', currency: 'EUR', days: [{ date: '2026-12-26', used: 0 }] })
  })

  it('Sub2API 候选按顺序回退，无密钥、不支持项和非法天数不请求', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => String(url).includes('/api/')
      ? new Response('', { status: 404 }) : Response.json(sub2ApiPayload))
    expect((await querySub2ApiDailyUsage({ ...provider, baseUrl: provider.baseUrl + '/api/v1' }, 7, { now, fetchImpl })).status).toBe('ok')
    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([provider.baseUrl + '/api/v1/usage', provider.baseUrl + '/v1/usage'])
    fetchImpl.mockClear()
    expect((await querySub2ApiDailyUsage({ ...provider, apiKey: '' }, 7, { now, fetchImpl })).error).toBe('MISSING_API_KEY')
    for (const input of [{ ...provider, supported: false }, { ...provider, baseUrl: 'file:///x' }]) {
      expect((await querySub2ApiDailyUsage(input, 7, { now, fetchImpl })).status).toBe('unsupported')
    }
    expect((await querySub2ApiDailyUsage(provider, 8, { now, fetchImpl })).status).toBe('unsupported')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('非 JSON、404、超限和无效统计降级，5xx、异常及超时失败且不泄漏响应或密钥', async () => {
    for (const response of [() => new Response(provider.apiKey, { status: 404 }), () => new Response('<html>' + provider.apiKey + '</html>'),
      () => new Response('x'.repeat(65537)), () => Response.json({ daily_usage: [{ date: '2026-12-26', cost: -1 }] }),
      () => Response.json({ balance: 20 }), () => new Response('x', { headers: { 'content-length': '65537' } })]) {
      const result = await querySub2ApiDailyUsage(provider, 7, { now, fetchImpl: vi.fn<typeof fetch>(async () => response()) })
      expect(result.status).toBe('unsupported')
      expect(result.days).toEqual([])
      expect(JSON.stringify(result)).not.toContain(provider.apiKey)
    }
    for (const fetchImpl of [vi.fn<typeof fetch>(async () => new Response(provider.apiKey, { status: 500 })),
      vi.fn<typeof fetch>(async () => { throw new Error('header url ' + provider.apiKey) })]) {
      const result = await querySub2ApiDailyUsage(provider, 7, { now, fetchImpl })
      expect(result.status).toBe('failed')
      expect(result.days).toEqual([])
      expect(JSON.stringify(result)).not.toContain(provider.apiKey)
    }
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort(provider.apiKey))
    const result = await querySub2ApiDailyUsage(provider, 7, { now, fetchImpl: vi.fn<typeof fetch>(async () => { throw new Error(provider.apiKey) }) })
    expect(result).toMatchObject({ status: 'failed', error: 'Request timed out', days: [] })
    expect(JSON.stringify(result)).not.toContain(provider.apiKey)
  })

  it('billing 全部无效后查询 Sub2API，成功返回七日实际扣费', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => String(url).includes('/dashboard/billing/')
      ? new Response('<html>app</html>', { headers: { 'content-type': 'text/html' } }) : Response.json(sub2ApiPayload))
    const result = await queryRelayDailyUsage(provider, 7, { now, fetchImpl })
    expect(result).toMatchObject({ status: 'ok', currency: 'USD', days: parseSub2ApiDaily(sub2ApiPayload, 7, now()) })
    expect(fetchImpl).toHaveBeenCalledTimes(8)
    expect(fetchImpl.mock.calls.at(-1)![0]).toBe(provider.baseUrl + '/v1/usage')
  })

  it('Sub2API 回退失败仍保留 billing 的 failed/unsupported 及原始短错误', async () => {
    for (const [billingStatus, fallbackStatus, expected] of [[503, 404, 'failed'], [404, 500, 'unsupported']] as const) {
      const fetchImpl = vi.fn<typeof fetch>(async url => new Response(provider.apiKey, {
        status: String(url).includes('/dashboard/billing/') ? billingStatus : fallbackStatus,
      }))
      const result = await queryRelayDailyUsage(provider, 7, { now, fetchImpl })
      expect(result.status).toBe(expected)
      expect(result.error).toBe(expected === 'failed' ? 'HTTP 503' : undefined)
      expect(result.days).toEqual([])
      expect(fetchImpl).toHaveBeenCalledTimes(8)
      expect(JSON.stringify(result)).not.toContain(provider.apiKey)
    }
  })

  it.each(['', '/v1'])('BalanceService 地址后缀 %s 在 HTML 200 后回退余额，展开用量复用新协议', async suffix => {
    const raw = new DatabaseSync(':memory:')
    raw.exec(initialMigrationSql)
    raw.prepare("INSERT INTO providers(id,name,kind,protocol,base_url,created_at,updated_at) VALUES('p','relay','custom','openai-compatible',?,'','')").run(provider.baseUrl + suffix)
    vi.spyOn(SecretService.prototype, 'read').mockReturnValue(provider.apiKey)
    const fetchImpl = vi.fn<typeof fetch>(async url => String(url).includes('/dashboard/billing/')
      ? new Response('<html>app</html>', { headers: { 'content-type': 'text/html' } }) : Response.json(sub2ApiPayload))
    const service = new BalanceService(raw as unknown as Database.Database, { now, fetchImpl })
    try {
      expect((await service.queryAll()).items).toEqual([{ providerId: 'p', providerName: 'relay', status: 'ok', balance: 20, used: 16.17, currency: 'USD' }])
      expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
        ...deriveRelayRoots(provider.baseUrl + suffix).map(root => root + '/dashboard/billing/subscription'), provider.baseUrl + '/v1/usage',
      ])
      fetchImpl.mockClear()
      expect((await service.usage('p')).days).toEqual(parseSub2ApiDaily(sub2ApiPayload, 7, now()))
      const usageRequests = suffix ? 15 : 8
      expect(fetchImpl).toHaveBeenCalledTimes(usageRequests)
      await service.usage('p')
      expect(fetchImpl).toHaveBeenCalledTimes(usageRequests)
      for (const [, options] of fetchImpl.mock.calls) expect(options).toMatchObject({
        method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + provider.apiKey }, signal: expect.any(AbortSignal),
      })
    } finally { raw.close() }
  })

  it('余额 Sub2API 失败保留无效响应，401、404、网络异常不触发余额协议回退', async () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec(initialMigrationSql)
    raw.prepare("INSERT INTO providers(id,name,kind,protocol,base_url,created_at,updated_at) VALUES('p','relay','custom','openai-compatible',?,'','')").run(provider.baseUrl)
    vi.spyOn(SecretService.prototype, 'read').mockReturnValue(provider.apiKey)
    try {
      for (const response of [() => new Response('<html>app</html>'), () => Response.json({ balance: -1 }),
        () => new Response(provider.apiKey, { status: 500 }), () => { throw new Error(provider.apiKey) }]) {
        const fetchImpl = vi.fn<typeof fetch>(async url => String(url).includes('/dashboard/billing/') ? new Response('<html>app</html>') : response())
        expect((await new BalanceService(raw as unknown as Database.Database, { now, fetchImpl }).queryAll()).items[0])
          .toMatchObject({ status: 'failed', error: 'Invalid balance response' })
        expect(fetchImpl).toHaveBeenCalledTimes(2)
      }
      for (const status of [401, 404, 500]) {
        const fetchImpl = vi.fn<typeof fetch>(async () => new Response(provider.apiKey, { status }))
        const result = await new BalanceService(raw as unknown as Database.Database, { now, fetchImpl }).queryAll()
        expect(result.items[0]).toMatchObject({ status: 'failed', error: 'HTTP ' + status })
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(result)).not.toContain(provider.apiKey)
      }
      const fetchImpl = vi.fn<typeof fetch>(async () => { throw new Error(provider.apiKey) })
      expect((await new BalanceService(raw as unknown as Database.Database, { now, fetchImpl }).queryAll()).items[0].error).toBe('Request failed')
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    } finally { raw.close() }
  })
})

describe('M9 中转站逐日用量', () => {
  it('balance:usage 校验提供商和天数，失败隐藏底层异常', async () => {
    const sqlite = new DatabaseSync(':memory:')
    sqlite.exec(initialMigrationSql)
    vi.mocked(ipcMain.handle).mockClear()
    registerUsageIpc(sqlite as unknown as Database.Database)
    const handler = vi.mocked(ipcMain.handle).mock.calls.find(([channel]) => channel === 'balance:usage')![1]
    const event = {} as Electron.IpcMainInvokeEvent
    try {
      for (const input of [undefined, { providerId: '' }, { providerId: 'p', days: 8 }, { providerId: 'p', days: '7' }]) {
        expect(await handler(event, input)).toEqual({ ok: false, error: { code: 'usage.invalidInput' } })
      }
      expect(await handler(event, { providerId: 'missing' })).toMatchObject({ ok: true, data: { status: 'unsupported', days: [] } })
      vi.spyOn(BalanceService.prototype, 'usage').mockRejectedValueOnce(new Error(provider.apiKey))
      expect(await handler(event, { providerId: 'p', days: 7 })).toEqual({ ok: false, error: { code: 'balance.queryFailed' } })
    } finally { sqlite.close() }
  })
  it('七天同时发起，每日单独时间窗口，统一超时与重定向限制', async () => {
    const replies: ((response: Response) => void)[] = []
    const fetchImpl = vi.fn<typeof fetch>(() => new Promise(resolve => { replies.push(resolve) }))
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const pending = queryRelayDailyUsage(provider, 7, { now, fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(7)
    replies.forEach((resolve, i) => resolve(Response.json({ total_usage: (i + 1) * 100 })))
    const result = await pending
    expect(result).toMatchObject({ providerId: 'p', status: 'ok', currency: 'USD', fetchedAt: now().toISOString() })
    expect(result.days).toEqual(dailyQueryDates(7, now()).map((date, i) => ({ date, used: i + 1 })))
    expect(String(fetchImpl.mock.calls[0][0])).toContain('start_date=2026-12-20&end_date=2026-12-21')
    for (const [, options] of fetchImpl.mock.calls) expect(options).toMatchObject({
      method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + provider.apiKey }, signal: expect.any(AbortSignal),
    })
    expect(timeout).toHaveBeenCalledTimes(7)
    expect(timeout).toHaveBeenCalledWith(8000)
  })
  it('404、非 JSON 和超限降级 unsupported，500 与异常失败且脱敏', async () => {
    for (const response of [() => new Response('', { status: 404 }), () => new Response('<html>secret</html>'),
      () => new Response('x'.repeat(65537)), () => Response.json({ total_usage: -1 })]) {
      const fetchImpl = vi.fn<typeof fetch>(async () => response())
      expect((await queryRelayDailyUsage(provider, 7, { now, fetchImpl })).status).toBe('unsupported')
    }
    for (const fetchImpl of [vi.fn<typeof fetch>(async () => new Response(provider.apiKey, { status: 500 })),
      vi.fn<typeof fetch>(async () => { throw new Error('url header ' + provider.apiKey) })]) {
      const result = await queryRelayDailyUsage(provider, 7, { now, fetchImpl })
      expect(result.status).toBe('failed')
      expect(result.days).toEqual([])
      expect(JSON.stringify(result)).not.toContain(provider.apiKey)
    }
  })
  it('根路径回退、缺少密钥、不支持提供商和非法天数均不阻塞', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async url => String(url).includes('/v1/')
      ? new Response('', { status: 404 }) : Response.json({ total_usage: 100 }))
    expect((await queryRelayDailyUsage({ ...provider, baseUrl: provider.baseUrl + '/v1' }, 7, { now, fetchImpl })).status).toBe('ok')
    expect(fetchImpl).toHaveBeenCalledTimes(14)
    fetchImpl.mockClear()
    expect((await queryRelayDailyUsage({ ...provider, supported: false }, 7, { fetchImpl })).status).toBe('unsupported')
    expect((await queryRelayDailyUsage(provider, 8, { fetchImpl })).status).toBe('unsupported')
    expect((await queryRelayDailyUsage({ ...provider, apiKey: '' }, 7, { fetchImpl })).error).toBe('MISSING_API_KEY')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('超时分支只返回固定短错误', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort('private-test-key'))
    const fetchImpl = vi.fn<typeof fetch>(async () => { throw new Error(provider.apiKey) })
    expect(await readBillingJson(provider.baseUrl, provider.apiKey, fetchImpl)).toEqual({ status: 'failed', error: 'Request timed out' })
  })
  it('五分钟缓存与在途复用，地址和密钥变化失效，余额刷新清缓存', async () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec(initialMigrationSql)
    raw.prepare("INSERT INTO providers(id,name,kind,protocol,base_url,created_at,updated_at) VALUES('p','relay','custom','openai-compatible',?,'','')").run(provider.baseUrl)
    const db = raw as unknown as Database.Database
    let stamp = now().getTime()
    const secret = vi.spyOn(SecretService.prototype, 'read').mockReturnValue(provider.apiKey)
    const fetchImpl = vi.fn<typeof fetch>(async url => Response.json(String(url).includes('/subscription') ? { hard_limit_usd: 20 } : { total_usage: 100 }))
    const service = new BalanceService(db, { now: () => new Date(stamp), fetchImpl })
    try {
      const [first, second] = await Promise.all([service.usage('p'), service.usage('p')])
      expect(first).toEqual(second)
      expect(fetchImpl).toHaveBeenCalledTimes(7)
      first.days[0].used = 999
      expect((await service.usage('p')).days[0].used).toBe(1)
      stamp += 300001
      await service.usage('p')
      expect(fetchImpl).toHaveBeenCalledTimes(14)
      secret.mockReturnValue('changed-key')
      await service.usage('p')
      expect(fetchImpl).toHaveBeenCalledTimes(21)
      raw.prepare('UPDATE providers SET base_url=?').run(provider.baseUrl + '/custom')
      await service.usage('p')
      expect(fetchImpl).toHaveBeenCalledTimes(28)
      await service.queryAll()
      await service.usage('p')
      expect(fetchImpl).toHaveBeenCalledTimes(37)
      expect((await service.usage('missing')).status).toBe('unsupported')
      // 失败后立即重试必须真正走网络，不能被成功缓存策略挡住。
      secret.mockReturnValue('retry-key')
      fetchImpl.mockImplementation(async () => new Response('', { status: 500 }))
      expect((await service.usage('p')).status).toBe('failed')
      const failedCalls = fetchImpl.mock.calls.length
      fetchImpl.mockImplementation(async () => Response.json({ total_usage: 0 }))
      expect((await service.usage('p')).status).toBe('ok')
      expect(fetchImpl.mock.calls.length).toBeGreaterThan(failedCalls)
    } finally { raw.close() }
  })
})

import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { contextBridge, ipcMain, ipcRenderer } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../src/main/db'
import { registerUsageIpc } from '../../src/main/ipc/usage'
import type { AutomationConfig } from '../../src/main/services/automation/docRunner'
import { FlowService } from '../../src/main/services/automation/flowService'
import { AutomationScheduler } from '../../src/main/services/automation/scheduler'
import { AutomationStore } from '../../src/main/services/automation/store'
import { BalanceService, balanceSupport, parseBalance } from '../../src/main/services/balanceService'
import { SecretService } from '../../src/main/services/secretService'
import { SettingsService } from '../../src/main/services/settingsService'
import { UsageService } from '../../src/main/services/usageService'
import type { SeaOfCloudsApi } from '../../src/preload/api'
import { M6_CHANNELS } from '../../src/shared/constants'

vi.mock('electron', () => ({
  app: { isReady: () => false, setLoginItemSettings: vi.fn(), getVersion: () => '1' },
  nativeTheme: { shouldUseDarkColors: false },
  contextBridge: { exposeInMainWorld: vi.fn() }, ipcMain: { handle: vi.fn() }, ipcRenderer: { invoke: vi.fn() },
}))

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0)) close()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const now = () => new Date(2026, 0, 2, 12)
const date = (offset = 0) => new Date(2026, 0, 2 + offset)
const price = { model: 'alpha', input: 2, output: 4, cached: 0.5 }

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sof-m6-'))
  vi.stubEnv('SOF_DATA_DIR', dir)
  const sqlite = new DatabaseSync(':memory:')
  const db = Object.assign(sqlite, {
    memory: true, transaction: (work: () => void) => () => {
      sqlite.exec('BEGIN')
      try { work(); sqlite.exec('COMMIT') } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
  cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  migrateDatabase(db)
  const usage = new UsageService(db, { dataDir: dir, now })
  const insert = db.prepare(`INSERT INTO usage_records(id, model, input_tokens, output_tokens, cached_tokens, recorded_at)
    VALUES (hex(randomblob(16)), ?, ?, ?, ?, ?)`)
  function record(at: Date, model = 'alpha', input = 1, output = 0, cached = 0) {
    insert.run(model, input, output, cached, at.toISOString())
  }
  function provider(id: string, base: string, enabled = 1) {
    db.prepare(`INSERT INTO providers(id,name,kind,protocol,base_url,enabled,created_at,updated_at)
      VALUES(?,?,'cloud','openai-compatible',?,?,'','')`).run(id, id, base, enabled)
  }
  return { dir, db, usage, record, provider }
}

describe('本地自然日用量', () => {
  it.each([[1, '2026-01-02'], [3, '2025-12-31'], [7, '2025-12-27'], [30, '2025-12-04']] as const)(
    '%i 天首尾零点、跨年和补零', (days, from) => {
      const { usage, record } = fixture()
      record(new Date(+date(1 - days) - 1), 'outside')
      record(date(1 - days))
      record(new Date(+date(1) - 1))
      record(date(1), 'tomorrow')
      const summary = usage.summary(days)
      expect(summary).toMatchObject({ days, from, to: '2026-01-02', total: 2, hasData: true, cost: null, unpricedModels: ['alpha'] })
      expect(summary.dates).toHaveLength(days)
      expect(summary.dates).toEqual([...new Set(summary.dates)].sort())
      expect(summary.series).toHaveLength(1)
      const points = summary.series[0].points
      expect(points.map(p => p.date)).toEqual(summary.dates)
      expect(points.map(p => p.total)).toEqual(days === 1 ? [2] : [1, ...Array(days - 2).fill(0), 1])
    })

  it('同日合并、跨模型排序，缓存仅计费，按去空格后的模型名精确匹配', () => {
    const { usage, record } = fixture()
    usage.saveModelPrices([price, { ...price, model: 'beta' }])
    record(date(-2), ' alpha ', 10, 20, 50)
    record(date(-2), 'alpha', 5, 5, 10)
    record(date(), 'alpha', 2, 1, 0)
    record(date(-1), 'gamma', 1, 1, 100)
    record(date(-1), 'beta', 2)
    record(date(), 'ALPHA')
    const result = usage.summary(3)
    expect(result).toMatchObject({ dates: ['2025-12-31', '2026-01-01', '2026-01-02'],
      input: 21, output: 27, cached: 160, total: 48, unpricedModels: ['gamma', 'ALPHA'] })
    expect(result.series.map(s => s.model)).toEqual(['alpha', 'beta', 'gamma', 'ALPHA'])
    expect(result.series[0]).toMatchObject({ input: 17, output: 26, cached: 60, total: 43, cost: 168 / 1e6 })
    expect(result.series[0].points).toEqual([
      { date: '2025-12-31', input: 15, output: 25, cached: 60, total: 40 },
      { date: '2026-01-01', input: 0, output: 0, cached: 0, total: 0 },
      { date: '2026-01-02', input: 2, output: 1, cached: 0, total: 3 },
    ])
    expect(result.series[2].cost).toBeNull()
    expect(result.cost).toBeCloseTo(172 / 1e6, 12)
  })

  it('区分空数据、零用量、零费用，拒绝非契约天数', () => {
    const { usage, record } = fixture()
    for (const days of [0, 2, 31, 1.5, '7', null, NaN]) {
      expect(() => usage.summary(days)).toThrow(expect.objectContaining({ code: 'usage.invalidInput' }))
    }
    expect(usage.summary(1)).toMatchObject({ series: [], hasData: false, cost: null, total: 0, unpricedModels: [] })
    record(date(), '  ', 0)
    expect(usage.summary(1)).toMatchObject({ hasData: true, total: 0, cost: null, unpricedModels: ['unknown'] })
    usage.saveModelPrices([{ ...price, model: 'unknown' }])
    expect(usage.summary(1).cost).toBe(0)
  })

  it('配置目录为外部目录链接时拒绝读写', () => {
    const { usage, dir } = fixture()
    const other = mkdtempSync(join(tmpdir(), 'sof-m6-other-'))
    cleanup.push(() => rmSync(other, { recursive: true, force: true }))
    const file = join(other, 'models.json')
    const original = JSON.stringify([price])
    writeFileSync(file, original)
    symlinkSync(other, join(dir, 'config'), 'junction')
    expect(usage.getModelPrices()).toEqual([])
    expect(() => usage.saveModelPrices([])).toThrow('Invalid model prices path')
    expect(readFileSync(file, 'utf8')).toBe(original)
  })

  it('单价净化后保存，非法输入不覆盖文件，损坏或重复时安全回退', () => {
    const { usage, dir } = fixture()
    const file = join(dir, 'config', 'models.json')
    expect(usage.getModelPrices()).toEqual([])
    const rows = [{ ...price, cached: 0 }]
    expect(usage.saveModelPrices([{ model: ' alpha ', input: 2, output: 4, ignore: true }])).toEqual(rows)
    expect(readFileSync(file, 'utf8').trim()).toBe(JSON.stringify(rows, null, 2))
    const duplicate = [price, { ...price, model: ' ALPHA ' }]
    for (const bad of [null, duplicate, [{ ...price, model: ' ' }], [{ ...price, model: 'a'.repeat(121) }],
      [{ ...price, input: -1 }], [{ ...price, output: 1e6 + 1 }], [{ ...price, cached: Infinity }],
      Array.from({ length: 201 }, (_, i) => ({ ...price, model: String(i) }))]) {
      expect(() => usage.saveModelPrices(bad)).toThrow(expect.objectContaining({ code: 'usage.invalidPrices' }))
    }
    expect(usage.getModelPrices()).toEqual(rows)
    for (const text of ['{', '{}', JSON.stringify(duplicate)]) {
      writeFileSync(file, text)
      expect(usage.getModelPrices()).toEqual([])
    }
    expect(usage.saveModelPrices([])).toEqual([])
  })
})

describe('服务端余额', () => {
  it('提供商列表读取异常时不抛出底层错误', async () => {
    const { db } = fixture()
    db.exec('ALTER TABLE providers RENAME TO unavailable')
    const fetchImpl = vi.fn<typeof fetch>()
    await expect(new BalanceService(db, { fetchImpl }).queryAll()).resolves.toEqual({
      items: [], fetchedAt: expect.any(String), error: 'balance.queryFailed',
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('三家按原币解析，拒绝不完整的响应和非数值', () => {
    expect(parseBalance('deepseek', { balance_infos: [{ total_balance: '0.00' }] })).toEqual({ balance: 0, currency: 'CNY' })
    expect(parseBalance('moonshot', { data: { available_balance: -1.25 } })).toEqual({ balance: -1.25, currency: 'CNY' })
    expect(parseBalance('openrouter', { data: { total_credits: 9, total_usage: 3.25 } })).toEqual({ balance: 5.75, currency: 'USD' })
    expect(() => parseBalance('deepseek', { balance_infos: [] })).toThrow()
    expect(() => parseBalance('openrouter', { data: { total_credits: 1 } })).toThrow()
    for (const value of [null, '', ' ', false, Infinity, 'NaN']) {
      expect(() => parseBalance('moonshot', { data: { available_balance: value } })).toThrow()
    }
  })

  it('固定 HTTPS 端点，优先存储密钥，环境密钥仅回退到预设同源，禁用项与其他地址不请求', async () => {
    const { db, provider } = fixture()
    provider('d', 'https://api.deepseek.com/v1')
    provider('m', 'https://api.moonshot.cn/custom')
    provider('o', 'https://openrouter.ai/api/v1')
    provider('disabled', 'https://api.moonshot.cn', 0)
    const others = ['http://api.deepseek.com', 'https://api.deepseek.com.example.org', 'https://openrouter.ai:8443',
      'https://example.org', 'bad', 'blob:https://api.moonshot.cn/id']
    others.forEach((url, i) => {
      expect(balanceSupport(url)).toBeUndefined()
      provider('other' + i, url)
    })
    vi.stubEnv('DEEPSEEK_API_KEY', 'unused-env')
    vi.stubEnv('MOONSHOT_API_KEY', ' moon-env ')
    vi.stubEnv('OPENROUTER_API_KEY', 'open-env')
    const read = vi.spyOn(SecretService.prototype, 'read').mockImplementation(id => id === 'd' ? 'local-key' : null)
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ balance_infos: [{ total_balance: '3.14', currency: 'USD' }, {}] }))
      .mockResolvedValueOnce(Response.json({ data: { available_balance: 2.25 } }))
      .mockResolvedValueOnce(Response.json({ data: { total_credits: 5, total_usage: 2 } }))
    const result = await new BalanceService(db, { fetchImpl, now }).queryAll()
    expect(result.fetchedAt).toBe(now().toISOString())
    expect(result.items.slice(0, 3)).toMatchObject([
      { providerId: 'd', providerName: 'd', status: 'ok', balance: 3.14, currency: 'USD' },
      { providerId: 'm', status: 'ok', balance: 2.25, currency: 'CNY' },
      { providerId: 'o', status: 'ok', balance: 3, currency: 'USD' },
    ])
    expect(result.items.slice(3).map(i => i.status)).toEqual(others.map(() => 'unsupported'))
    expect(read).toHaveBeenCalledTimes(3)
    expect(timeout).toHaveBeenCalledWith(8000)
    expect(fetchImpl.mock.calls).toEqual([
      ['https://api.deepseek.com/user/balance', 'local-key'],
      ['https://api.moonshot.cn/v1/users/me/balance', 'moon-env'],
      ['https://openrouter.ai/api/v1/credits', 'open-env'],
    ].map(([url, key]) => [url, expect.objectContaining({
      method: 'GET', redirect: 'error', signal: expect.any(AbortSignal), headers: { Authorization: 'Bearer ' + key },
    })]))
  })

  it('缺密钥、401、网络异常、坏 JSON、字段缺失、响应回显均隔离且不泄露密钥', async () => {
    const { db, provider } = fixture()
    vi.stubEnv('DEEPSEEK_API_KEY', '')
    const key = 'private-test-value'
    for (const id of ['missing', 'http', 'network', 'json', 'field', 'echo', 'success']) provider(id, 'https://api.deepseek.com')
    vi.spyOn(SecretService.prototype, 'read').mockImplementation(id => id === 'missing' ? null : key)
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(key, { status: 401 }))
      .mockRejectedValueOnce(new Error('Bearer ' + key))
      .mockResolvedValueOnce(new Response('invalid: ' + key))
      .mockResolvedValueOnce(Response.json({ error: key }))
      .mockResolvedValueOnce(Response.json({ balance_infos: [{ total_balance: 5, currency: key }] }))
      .mockResolvedValueOnce(Response.json({ balance_infos: [{ total_balance: '0.1' }] }))
    const { items } = await new BalanceService(db, { fetchImpl }).queryAll()
    expect(items).toMatchObject([
      { status: 'failed', error: 'MISSING_API_KEY' }, { status: 'failed', error: 'HTTP 401' },
      { status: 'failed', error: 'Request failed' }, { status: 'failed', error: 'Invalid balance response' },
      { status: 'failed', error: 'Invalid balance response' }, { status: 'failed', error: 'Invalid balance response' },
      { status: 'ok', balance: 0.1 },
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(6)
    expect(JSON.stringify(items)).not.toContain(key)
  })
})

it('余额阈值默认 20，关闭、部分更新和重新加载保持一致，越界时不改写', () => {
  fixture()
  const settings = new SettingsService()
  settings.load()
  expect(settings.snapshot().balance.warnThreshold).toBe(20)
  settings.update({ balance: { warnThreshold: 1e9 } })
  expect(settings.snapshot().balance.warnThreshold).toBe(1e9)
  settings.update({ balance: { warnThreshold: 0 } })
  settings.update({ language: 'zh-CN', balance: {} })
  for (const warnThreshold of [-1, 1e9 + 1, NaN]) expect(() => settings.update({ balance: { warnThreshold } })).toThrow()
  const restored = new SettingsService()
  restored.load()
  expect(restored.snapshot()).toMatchObject({ balance: { warnThreshold: 0 }, settings: { language: 'zh-CN' } })
})

it('preload 四通道经 IPC 往返，校验错误与底层异常仅返回契约错误码', async () => {
  const { db } = fixture()
  registerUsageIpc(db)
  const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
  expect([...handlers.keys()].sort()).toEqual(Object.values(M6_CHANNELS).sort())
  vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) =>
    handlers.get(channel)!({} as Electron.IpcMainInvokeEvent, ...args))
  await import('../../src/preload/index')
  const { usage } = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi
  expect(await usage.summary(3)).toMatchObject({ ok: true, data: { days: 3, hasData: false } })
  expect(await usage.saveModelPrices([price])).toEqual({ ok: true, data: [price] })
  expect(await usage.getModelPrices()).toEqual({ ok: true, data: [price] })
  expect(await usage.balanceQuery()).toMatchObject({ ok: true, data: { items: [] } })
  expect(vi.mocked(ipcRenderer.invoke).mock.calls).toEqual([
    ['usage:summary', 3], ['usage:modelPrices:save', [price]], ['usage:modelPrices:get'], ['balance:query'],
  ])
  expect(await usage.summary(2)).toEqual({ ok: false, error: { code: 'usage.invalidInput' } })
  expect(await usage.saveModelPrices([price, price])).toEqual({ ok: false, error: { code: 'usage.invalidPrices' } })
  vi.spyOn(UsageService.prototype, 'summary').mockImplementationOnce(() => { throw new Error('private') })
  vi.spyOn(BalanceService.prototype, 'queryAll').mockRejectedValueOnce(new Error('private'))
  expect(await usage.summary(1)).toEqual({ ok: false, error: { code: 'unknown' } })
  expect(await usage.balanceQuery()).toEqual({ ok: false, error: { code: 'balance.queryFailed' } })
  db.exec('ALTER TABLE providers RENAME TO unavailable')
  expect(await usage.balanceQuery()).toEqual({ ok: false, error: { code: 'balance.queryFailed' } })
})

it('定时任务重试、流程失败和续跑仅为成功且带 usage 的文档记一次账', async () => {
  const { db, dir } = fixture()
  db.prepare("INSERT INTO projects(id,name,path,created_at,updated_at) VALUES('p','项目',?,'','')").run(dir)
  db.prepare("INSERT INTO agents(id,name,kind,executable_path,created_at,updated_at) VALUES('a','测试','claude-code',?,'','')").run(process.execPath)
  const usage = { model: 'fake', input: 9, output: 2, cached: 3 }
  const output = { text: '正文', outputPath: join(dir, 'result.md'), usage }
  const docRunner = vi.fn<NonNullable<AutomationConfig['docRunner']>>()
    .mockRejectedValueOnce(new Error('retry')).mockResolvedValueOnce(output)
    .mockResolvedValueOnce(output).mockRejectedValueOnce(new Error('step failed'))
    .mockResolvedValueOnce({ ...output, usage: undefined })
  const config: AutomationConfig = {
    dataDir: dir, fake: '', hook: '', locale: () => 'zh-CN', emit: vi.fn(), runtime: () => ({ timeouts: {} }), docRunner,
  }
  const scheduler = new AutomationScheduler(db, { ...config, statusChanged: vi.fn() })
  const flows = new FlowService(db, { ...config, notify: vi.fn() })
  const input = { name: '周报', projectId: 'p', agentId: 'a', outputDir: dir }
  const rows = () => db.prepare('SELECT * FROM usage_records').all()
  try {
    new AutomationStore(db).addUsage('a', undefined)
    expect(rows()).toHaveLength(0)
    const job = scheduler.saveJob({ ...input, requirement: '汇总', rule: { kind: 'daily', time: '09:00' } })
    scheduler.tick(new Date(job.nextRunAt!))
    await vi.waitFor(() => expect(scheduler.getActiveJobIds()).toEqual([]))
    expect(scheduler.getJobRuns(job.id)[0].status).toBe('SUCCESS')
    expect(rows()).toHaveLength(1)
    const template = flows.saveTemplate({ ...input, steps: [{ title: '一', instruction: '收集' }, { title: '二', instruction: '汇总' }] })
    const run = flows.runFlow({ templateId: template.id, instruction: '周报', outputDir: dir })
    await vi.waitFor(() => expect(flows.listFlowRuns()[0].status).toBe('FAILED'))
    expect(rows()).toHaveLength(2)
    flows.resumeFlow(run.id)
    await vi.waitFor(() => expect(flows.listFlowRuns()[0].status).toBe('SUCCESS'))
    expect(docRunner).toHaveBeenCalledTimes(5)
    expect(rows()).toHaveLength(2)
    for (const row of rows()) expect(row).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/), demand_id: null, attempt_id: null, agent_id: 'a',
      model: 'fake', input_tokens: 9, output_tokens: 2, cached_tokens: 3, recorded_at: expect.stringMatching(/T.*Z$/),
    })
    expect(new UsageService(db, { dataDir: dir }).summary(1)).toMatchObject({ input: 18, output: 4, cached: 6, total: 22 })
  } finally { await scheduler.stop(); await flows.stop() }
})


import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { app, dialog, ipcMain, Notification } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql, m6MigrationSql, m7DemandOutputSql } from '../../src/main/db/migrationSql'
import { registerAppIpc } from '../../src/main/ipc/app'
import { registerDemandsIpc } from '../../src/main/ipc/demands'
import { registerSettingsIpc } from '../../src/main/ipc/settings'
import { applyWindowTheme, createMainWindow, setQuitting } from '../../src/main/window'
import { AgentRegistry } from '../../src/main/services/agentRegistry'
import { AttemptLog, readLogs } from '../../src/main/services/demandLog'
import { i18nService } from '../../src/main/services/i18nService'
import { notifyDemandUpdate, notifyFlowConfirm, resetNotificationState } from '../../src/main/services/notificationService'
import { ProviderService } from '../../src/main/services/providerService'
import { SettingsService, settingsService, getAppConfigPath } from '../../src/main/services/settingsService'
import { defaultRoles, hasRole, pickPlanner, pickVerifier } from '../../src/shared/agentRoles'
import { estimateTokens } from '../../src/shared/tokens'
import { PALETTE_VALUES, PALETTE_WINDOW_COLORS } from '../../src/shared/palette'
import { DemandStore } from '../../src/main/services/demandStore'
import { buildPrompt } from '../../src/main/services/prompts'
import { EDIT_ACTIONS } from '../../src/shared/constants'
import { LLM_PROTOCOLS } from '../../src/shared/providerPresets'
import { appConfigSchema, demandInputSchema, providerInputSchema, settingsPatchSchema } from '../../src/shared/schemas'
import type { DemandDto, LogLevel } from '../../src/shared/types'

const mocks = vi.hoisted(() => ({ show: vi.fn(), balloon: vi.fn(), send: vi.fn() }))
vi.mock('../../src/main/tray', () => ({ getTray: () => ({ displayBalloon: mocks.balloon }) }))
vi.mock('electron', () => ({
  BrowserWindow: class extends EventEmitter {
    hide = vi.fn()
    isDestroyed = () => false
    setBackgroundColor = vi.fn()
    setTitleBarOverlay = vi.fn()
    loadFile = vi.fn()
    loadURL = vi.fn()
  },
  app: { quit: vi.fn(), getName: () => 'seaofclouds', getVersion: () => '1.2.3', getAppPath: () => process.cwd(),
    isReady: () => false, setLoginItemSettings: vi.fn() },
  nativeTheme: { shouldUseDarkColors: true },
  webContents: { getAllWebContents: () => [{ send: mocks.send, isDestroyed: () => false }] },
  dialog: { showSaveDialog: vi.fn() }, ipcMain: { handle: vi.fn() },
  Notification: class {
    static isSupported = vi.fn(() => true)
    constructor(private options: unknown) {}
    show() { mocks.show(this.options) }
  },
}))

function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'sof-m4-'))
  vi.stubEnv('SOF_DATA_DIR', dir)
  return dir
}

function invoke(channel: string, ...args: unknown[]) {
  const handler = vi.mocked(ipcMain.handle).mock.calls.find(([key]) => key === channel)![1]
  return handler({} as Electron.IpcMainInvokeEvent, ...args)
}

function fixture() {
  const dir = temp()
  const db = new DatabaseSync(':memory:')
  Object.assign(db, { transaction: (work: () => unknown) => () => {
    db.exec('BEGIN')
    try { const result = work(); db.exec('COMMIT'); return result }
    catch (error) { db.exec('ROLLBACK'); throw error }
  } })
  db.exec(initialMigrationSql + m3MigrationSql)
  db.prepare("INSERT INTO projects(id,name,path,created_at,updated_at) VALUES('p','test',?,'','')").run(dir)
  const insert = db.prepare(`INSERT INTO agents(id,name,kind,executable_path,created_at,updated_at,is_default,last_test_error)
    VALUES(?,'fake-agent',?,?,?,'',?,'private-log')`)
  insert.run('a', 'claude-code', process.execPath, '2026-01-03', 1)
  insert.run('b', 'hermes', process.execPath, '2026-01-01', 0)
  insert.run('c', 'custom', process.execPath, '2026-01-02', 0)
  db.exec(`INSERT INTO providers(id,name,kind,protocol,base_url,model,env_map_json,created_at,updated_at)
    VALUES('m','test','cloud','azure-openai','https://user:private-pass@example.test/v1?key=private-query','private-model','private-env','','');
    INSERT INTO provider_secrets VALUES('m','private-cipher','');
    INSERT INTO demands(id,project_name,project_path,agent_name,title,requirement,status,created_at,updated_at)
    VALUES('d','private-name','private-path','','private-title','private-text','PENDING','','');`)
  db.exec(m4MigrationSql)
  db.exec(m6MigrationSql + m7DemandOutputSql)
  return db as unknown as Database.Database
}

afterEach(() => {
  resetNotificationState()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('M4 角色与迁移', () => {
  it('003 回填角色、旧需求和提供商，排序不改变输入，验收排除决策与执行', () => {
    const db = fixture()
    try {
      const agents = new AgentRegistry(db).list()
      expect(agents.map(a => a.roles)).toEqual([['decide'], ['deploy', 'verify'], ['execute']])
      for (const agent of agents) expect(defaultRoles(agent.kind)).toEqual(agent.roles)
      expect(db.prepare('SELECT difficulty,estimated_tokens FROM demands').get()).toMatchObject({ difficulty: 'medium', estimated_tokens: 0 })
      expect(db.prepare('SELECT protocol FROM providers').get()).toMatchObject({ protocol: 'openai-compatible' })
      const [a, b, c] = agents
      expect(hasRole(b, 'deploy')).toBe(true)
      for (const agent of agents) agent.roles = ['decide', 'execute', 'verify']
      expect(pickPlanner(agents, 'c')).toBe(c)
      expect(pickPlanner(agents, 'other')).toBe(a)
      expect(pickVerifier(agents, ['a', 'c'])).toBe(b)
      expect(pickVerifier(agents, ['c'])).toBe(a)
      a.enabled = false
      expect(pickPlanner([c, b, a], 'a')).toBe(b)
      expect(pickVerifier(agents, ['b', 'c'])).toBeNull()
      expect(agents).toEqual([a, b, c])
    } finally { db.close() }
  })

  it('创建需求缺少角色时 IPC 返回具体 role，执行者与决策者都不能自验', async () => {
    const db = fixture()
    const service = registerDemandsIpc(db)
    try {
      const registry = new AgentRegistry(db)
      const create = (agentId: string) => invoke('demands:create', { projectId: 'p', requirement: 'demo', agentId })
      const missing = (role: string) => ({ ok: false, error: { code: 'demand.roleMissing', params: { role } } })
      expect(await create('a')).toEqual(missing('execute'))
      registry.setRoles('a', [])
      expect(await create('c')).toEqual(missing('decide'))
      registry.setRoles('a', ['decide', 'verify'])
      registry.setRoles('c', ['execute', 'verify'])
      registry.setEnabled('b', false)
      expect(await create('c')).toEqual(missing('verify'))
      expect(() => registry.setRoles('a', ['bad'])).toThrow()
      expect(service.list()).toHaveLength(1)
    } finally { await service.shutdown(); db.close() }
  })

  it('按字符数去空白、乘二并向上取整到千，拒绝无效难度', () => {
    expect(estimateTokens('easy', '  ')).toBe(6000)
    expect(estimateTokens('medium', '  需求  ')).toBe(21000)
    expect(estimateTokens('hard', '云'.repeat(500))).toBe(61000)
    expect(estimateTokens('hard', '云'.repeat(501))).toBe(62000)
    expect(demandInputSchema.safeParse({ difficulty: 'invalid' }).success).toBe(false)
  })
})

it('旧配置补默认值，部分更新保留同组设置，并广播、同步登录项和重启恢复', () => {
  temp()
  settingsService.load()
  writeFileSync(getAppConfigPath(), JSON.stringify({
    schemaVersion: 1, appearance: { language: 'zh-CN', theme: 'light', fontSize: 'large' },
    runtime: { agentConcurrency: 3 }, timeouts: { executeMs: 120000 },
  }))
  vi.mocked(app.setLoginItemSettings).mockClear()
  settingsService.load()
  expect(settingsService.snapshot()).toEqual({
    balance: { warnThreshold: 20, currency: 'cny' },
    shortcuts: { submitDemand: 'Ctrl+Enter' },
    cache: { auto: false, keepDays: 7, maxBytes: 5368709120, dir: '' },
    network: { mode: 'system', host: '', port: 7890 },
    updates: { autoCheck: true, feedUrl: '' },
    settings: { language: 'zh-CN', theme: 'light', palette: 'mist-teal', sidebarCollapsed: false, sidebarWidth: 240, fontSize: 16 },
    resolvedLocale: 'zh-CN', resolvedTheme: 'light', appVersion: '1.2.3', onboardingDone: false,
    runtime: { agentConcurrency: 3, closeToTray: true, autoStart: false, logLevel: 'info' },
    timeouts: { planMs: 600000, executeMs: 120000, verifyMs: 900000, permissionConfirmMs: 300000 },
    notifications: { enabled: true },
  })
  const changed = vi.fn()
  registerSettingsIpc(changed)
  invoke('settings:update', { theme: 'system', runtime: { autoStart: true }, notifications: { enabled: false } })
  const snapshot = invoke('settings:update', { runtime: { closeToTray: false, logLevel: 'warn' },
    sidebarWidth: 280, sidebarCollapsed: true, timeouts: { verifyMs: 180000 }, language: 'en-US', onboardingDone: true })
  expect(snapshot).toMatchObject({
    settings: { theme: 'system', language: 'en-US', fontSize: 16, sidebarWidth: 280, sidebarCollapsed: true }, resolvedTheme: 'dark',
    runtime: { agentConcurrency: 3, closeToTray: false, autoStart: true, logLevel: 'warn' },
    notifications: { enabled: false }, onboardingDone: true,
    timeouts: { executeMs: 120000, verifyMs: 180000 },
  })
  expect(changed).toHaveBeenLastCalledWith(snapshot)
  expect(mocks.send).toHaveBeenLastCalledWith('settings.updated', snapshot)
  expect(vi.mocked(app.setLoginItemSettings).mock.calls).toEqual([[{ openAtLogin: false }], [{ openAtLogin: true }]])
  const reloaded = new SettingsService()
  reloaded.load()
  expect(reloaded.snapshot()).toEqual(snapshot)
  expect(reloaded.getRuntime()).toMatchObject({ concurrency: 3, timeouts: { verifyMs: 180000 } })
  const legacy = appConfigSchema.parse({
    schemaVersion: 1, appearance: reloaded.get(), runtime: { agentConcurrency: 20 },
    timeouts: { executeMs: 90000, planMs: 5000 },
  })
  expect(legacy).toMatchObject({
    runtime: { agentConcurrency: 1 }, timeouts: { executeMs: 90000, planMs: 600000 }, appearance: reloaded.get(),
  })
  // 字体大小迁移：旧枚举 small/standard/large → 13/14/16
  const fontSizeOf = (fontSize: unknown) =>
    appConfigSchema.parse({ schemaVersion: 1, appearance: { language: 'zh-CN', theme: 'light', fontSize } })
      .appearance.fontSize
  expect(fontSizeOf('small')).toBe(13)
  expect(fontSizeOf('standard')).toBe(14)
  expect(fontSizeOf('large')).toBe(16)
  // 超时取消 1440 分钟上限，大值可用；小于 1 分钟 / 非整数仍被拒
  expect(settingsPatchSchema.safeParse({ timeouts: { executeMs: 86400001 } }).success).toBe(true)
  for (const patch of [{ runtime: { agentConcurrency: 11 } }, { runtime: { logLevel: 'none' } },
    { timeouts: { planMs: 59999 } }, { timeouts: { planMs: 0 } }, { timeouts: { planMs: -60000 } },
    { timeouts: { planMs: 60000.5 } }, { fontSize: 9 }, { fontSize: 25 }, { fontSize: 12.5 }]) {
    expect(settingsPatchSchema.safeParse(patch).success).toBe(false)
  }
})

it('关闭窗口按当前设置隐藏到托盘或退出，退出过程中不拦截', () => {
  temp()
  settingsService.load()
  const window = createMainWindow()
  const event = { preventDefault: vi.fn() }
  window.emit('close', event)
  expect(event.preventDefault).toHaveBeenCalledTimes(1)
  expect(window.hide).toHaveBeenCalledOnce()
  expect(app.quit).not.toHaveBeenCalled()
  settingsService.update({ runtime: { closeToTray: false } })
  window.emit('close', event)
  expect(app.quit).toHaveBeenCalledOnce()
  setQuitting(true)
  try {
    window.emit('close', event)
    expect(app.quit).toHaveBeenCalledOnce()
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
  } finally { setQuitting(false) }
})

it('日志阈值即时生效，落盘和推送一致，过滤的行不占序号', () => {
  const path = join(temp(), 'log.ndjson')
  const send = vi.fn()
  let level: LogLevel = 'warn'
  const log = new AttemptLog(path, 'attempt', send, () => level)
  log.cli('private-cli')
  log.app('queued')
  log.flush()
  expect(send).not.toHaveBeenCalled()
  expect(readLogs(path)).toEqual([])
  log.app('permissionDenied', 'warn')
  level = 'error'
  log.app('permissionTimeout', 'warn')
  log.app('executeFailed', 'error')
  level = 'debug'
  log.app('queued', 'debug')
  log.cli('visible')
  log.flush()
  const lines = readLogs(path)
  expect(lines.map(l => [l.seq, l.level])).toEqual([[1, 'warn'], [2, 'error'], [3, 'debug'], [4, 'info']])
  expect(send).toHaveBeenCalledWith({ attemptId: 'attempt', lines })
})

it('仅进入可通知状态时弹出，遵循开关、时间戳去重与托盘回退', () => {
  temp()
  settingsService.load()
  i18nService.setLocale('zh-CN')
  const verifying = { id: 'd', title: '示例', updatedAt: '1', status: 'AWAITING_ACCEPTANCE', stage: 'VERIFYING' } as DemandDto
  const waiting = { ...verifying, stage: 'ACCEPT_WAITING' }
  const success = { ...waiting, stage: 'DONE', status: 'SUCCESS' } as const
  const failed = { ...success, status: 'FAILED' } as const
  notifyDemandUpdate(null, verifying)
  expect(mocks.show).not.toHaveBeenCalled()
  notifyDemandUpdate(verifying, waiting)
  notifyDemandUpdate(null, waiting)
  notifyDemandUpdate(waiting, { ...waiting, updatedAt: '2' })
  expect(mocks.show).toHaveBeenCalledTimes(1)
  expect(mocks.show).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('示例') }))
  settingsService.update({ notifications: { enabled: false } })
  notifyDemandUpdate(waiting, success)
  notifyDemandUpdate(null, failed)
  notifyDemandUpdate(verifying, { ...waiting, updatedAt: '3' })
  expect(mocks.show).toHaveBeenCalledTimes(1)
  settingsService.update({ notifications: { enabled: true } })
  vi.mocked(Notification.isSupported).mockReturnValueOnce(false)
  notifyDemandUpdate(waiting, { ...success, updatedAt: '4' })
  expect(mocks.balloon).toHaveBeenCalledTimes(1)
  notifyDemandUpdate(null, { ...failed, updatedAt: '5' })
  expect(mocks.show).toHaveBeenCalledTimes(2)
})

it('导出仅含诊断摘要，取消不写文件，过滤密文、敏感 URL、日志、路径与需求', async () => {
  const db = fixture()
  try {
    registerAppIpc(db)
    const path = join(temp(), 'diagnostics.json')
    const save = vi.mocked(dialog.showSaveDialog)
    save.mockResolvedValueOnce({ canceled: true, filePath: '' }).mockResolvedValueOnce({ canceled: false, filePath: path })
    expect(await invoke('app:exportDiagnostics')).toEqual({ ok: true, data: null })
    expect(await invoke('app:exportDiagnostics')).toEqual({ ok: true, data: { path } })
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      defaultPath: expect.stringMatching(/^seaofclouds-diagnostics-\d{8}-\d{6}\.json$/),
    }))
    const text = readFileSync(path, 'utf8')
    expect(text).not.toMatch(/private-|apiKey|maskedKey|ciphertext|executablePath|lastTestError|requirement|logPath/i)
    expect(JSON.parse(text)).toMatchObject({
      app: { name: 'seaofclouds', version: '1.2.3' }, settings: { appVersion: '1.2.3' },
      providers: [{ baseUrl: 'https://example.test/v1', hasKey: true, enabled: true }],
      agents: [{ roles: ['decide'] }, { roles: ['deploy', 'verify'] }, { roles: ['execute'] }],
      counts: { projects: 1, demands: 1, plans: 0, attempts: 0 },
    })
  } finally { db.close() }
})

it('Responses 使用 GET /models 和 Bearer，旧 Azure 协议不能再次保存', async () => {
  expect(LLM_PROTOCOLS).toEqual(['openai-compatible', 'openai-responses', 'anthropic-messages', 'google-gemini'])
  const input = { name: 'demo', kind: 'custom', baseUrl: 'https://gateway.test/v1', protocol: 'openai-responses' }
  expect(providerInputSchema.safeParse({ ...input, protocol: 'azure-openai' }).success).toBe(false)
  const fetch = vi.fn(async () => Response.json({ data: [{ id: 'demo' }] }))
  vi.stubGlobal('fetch', fetch)
  const service = new ProviderService({} as Database.Database)
  expect(() => service.save({ ...input, protocol: 'azure-openai' })).toThrow()
  expect(await service.fetchModels({ ...input, apiKey: 'fixture-key' })).toEqual(['demo'])
  expect(fetch).toHaveBeenCalledWith(input.baseUrl + '/models', expect.objectContaining({
    method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer fixture-key' },
  }))
})

it('M9 编辑 IPC 只调用发起方七种白名单动作，退出调用 app.quit', async () => {
  const db = fixture()
  try {
    registerAppIpc(db)
    const handler = vi.mocked(ipcMain.handle).mock.calls.find(([key]) => key === 'app:edit')![1]
    const sender = Object.fromEntries(EDIT_ACTIONS.map(action => [action, vi.fn()]))
    const event = { sender } as unknown as Electron.IpcMainInvokeEvent
    for (const action of EDIT_ACTIONS) {
      expect(await handler(event, action)).toEqual({ ok: true, data: undefined })
      expect(sender[action]).toHaveBeenCalledTimes(1)
    }
    for (const input of ['reload', '__proto__', null, {}, '']) {
      expect(await handler(event, input)).toEqual({ ok: false, error: { code: 'unknown' } })
    }
    for (const action of EDIT_ACTIONS) expect(sender[action]).toHaveBeenCalledTimes(1)
    await invoke('app:quit')
    expect(app.quit).toHaveBeenCalledOnce()
  } finally { db.close() }
})

it('M9 原生窗口颜色随配色和深浅重算，通知总开关覆盖流程确认', () => {
  temp()
  settingsService.load()
  const window = createMainWindow()
  for (const palette of PALETTE_VALUES) for (const theme of ['dark', 'light'] as const) {
    settingsService.update({ palette, theme })
    applyWindowTheme(theme)
    expect(window.setBackgroundColor).toHaveBeenLastCalledWith(PALETTE_WINDOW_COLORS[palette][theme].canvas)
    expect(window.setTitleBarOverlay).toHaveBeenLastCalledWith({ color: PALETTE_WINDOW_COLORS[palette][theme].canvas,
      symbolColor: PALETTE_WINDOW_COLORS[palette][theme].ink, height: 40 })
  }
  settingsService.update({ notifications: { enabled: false } })
  notifyFlowConfirm('流程')
  expect(mocks.show).not.toHaveBeenCalled()
  settingsService.update({ notifications: { enabled: true } })
  notifyFlowConfirm('流程')
  expect(mocks.show).toHaveBeenCalledOnce()
})

it('M9 产物目录默认根目录并落库，拒绝相对/缺失/文件路径，提示词保留项目边界', async () => {
  const db = fixture()
  const service = registerDemandsIpc(db)
  const root = (db.prepare("SELECT path FROM projects WHERE id='p'").get() as { path: string }).path
  const outputDir = temp()
  const file = join(outputDir, 'file.txt')
  writeFileSync(file, 'text')
  // 阻止测试启动 CLI，仅验证创建时校验与持久化，执行链路由独立工作流测试覆盖。
  vi.spyOn(service as unknown as { schedule(id: string): DemandDto }, 'schedule')
    .mockImplementation(id => new DemandStore(db).demand(id))
  try {
    for (const outputDir of ['relative/path', join(root, 'missing'), file]) {
      expect(await invoke('demands:create', { projectId: 'p', requirement: '测试', outputDir }))
        .toEqual({ ok: false, error: { code: 'demand.invalidOutputDir' } })
    }
    for (const selected of [undefined, '', outputDir]) {
      const result = await invoke('demands:create', { projectId: 'p', requirement: '测试', outputDir: selected }) as { ok: boolean; data: DemandDto }
      expect(result.ok).toBe(true)
      expect(result.data.outputDir).toBe(selected || root)
      expect(db.prepare('SELECT output_dir FROM demands WHERE id=?').get(result.data.id)).toMatchObject({ output_dir: selected || root })
    }
    const legacy = new DemandStore(db).demand('d')
    expect(legacy.outputDir).toBe(legacy.projectPath)
    for (const locale of ['zh-CN', 'en-US'] as const) {
      const prompt = buildPrompt('execute', locale, { requirement: '测试', outputDir })
      expect(prompt).toContain('context.outputDir')
      expect(prompt).toContain(JSON.stringify(outputDir))
      expect(prompt).toContain(locale === 'zh-CN' ? '回滚范围仍为项目根目录' : 'rollback scope remain the project root')
    }
  } finally { await service.shutdown(); db.close() }
})

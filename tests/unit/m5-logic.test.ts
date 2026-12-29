import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { contextBridge, ipcMain, ipcRenderer, Menu, Notification, webContents } from 'electron'
import { migrateDatabase } from '../../src/main/db'
import { m5MigrationSql, m6MigrationSql, m7DemandOutputSql } from '../../src/main/db/migrationSql'
import { registerAutomationIpc } from '../../src/main/ipc/automation'
import { AutomationScheduler } from '../../src/main/services/automation/scheduler'
import { FlowService } from '../../src/main/services/automation/flowService'
import { AutomationStore } from '../../src/main/services/automation/store'
import { docContext, runDocument, sanitize, writeDocument, type AutomationConfig, type DocInput } from '../../src/main/services/automation/docRunner'
import { cliArgs } from '../../src/main/services/agentAdapters/demandCli'
import { buildDocPrompt } from '../../src/main/services/prompts'
import { notifyFlowConfirm } from '../../src/main/services/notificationService'
import { createTray, getTray, rebuildTrayMenu } from '../../src/main/tray'
import { M5_CHANNELS, M5_EVENT } from '../../src/shared/constants'
import type { OutputLocale, ScheduledJobInput, ScheduleRule } from '../../src/shared/types'
import type { SeaOfCloudsApi } from '../../src/preload/api'

vi.mock('electron', () => ({
  app: { isReady: () => false, getAppPath: () => process.cwd() },
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
  webContents: { getAllWebContents: vi.fn(() => []) },
  Menu: { buildFromTemplate: vi.fn() }, nativeImage: { createFromPath: vi.fn() },
  Tray: class { setToolTip() {} setContextMenu() {} on() {} displayBalloon = vi.fn() },
  Notification: Object.assign(vi.fn(function () { return { show: vi.fn() } }), { isSupported: vi.fn(() => true) }),
}))

// 调度状态机使用固定的一分钟间隔。下方规则测试独立加载真实 Croner 适配器。
vi.mock('../../src/main/services/automation/cron', () => ({
  cronExprForRule: () => '* * * * *',
  nextRunAfter: (_: string, from: Date) => new Date(Math.floor(+from / 60000) * 60000 + 60000).toISOString(),
}))

describe('真实 Croner', () => {
  const actual = () => vi.importActual<typeof import('../../src/main/services/automation/cron')>('../../src/main/services/automation/cron')
  it('四类规则归一化，星期去重', async () => {
    const { cronExprForRule: expr } = await actual()
    expect(expr({ kind: 'daily', time: '08:05' })).toBe('5 8 * * *')
    expect(expr({ kind: 'weekly', time: '00:00', weekdays: [1, 4, 1] })).toBe('0 0 * * 1,4')
    expect(expr({ kind: 'monthly', time: '23:59', dayOfMonth: 31 })).toBe('59 23 31 * *')
    expect(expr({ kind: 'cron', cron: ' */15  9 * * MON-FRI ' })).toBe('*/15 9 * * MON-FRI')
  })
  it('本地时间严格向后，跨日、周、月和闰年', async () => {
    const { nextRunAfter: next } = await actual()
    const from = new Date(2024, 0, 31, 9, 0)
    expect(next('0 9 * * *', from)).toBe(new Date(2024, 1, 1, 9).toISOString())
    expect(next('0 9 * * 3', from)).toBe(new Date(2024, 1, 7, 9).toISOString())
    expect(next('0 9 31 * *', from)).toBe(new Date(2024, 2, 31, 9).toISOString())
    expect(next('0 9 29 2 *', from)).toBe(new Date(2024, 1, 29, 9).toISOString())
    expect(next('* * * * *', new Date(+from + 59999))).toBe(new Date(+from + 60000).toISOString())
  })
  it('拒绝非法时间、字段和非标准 Cron', async () => {
    const { cronExprForRule: expr } = await actual()
    const invalid: ScheduleRule[] = [{ kind: 'daily', time: '24:00' }, { kind: 'weekly', time: '10:00', weekdays: [] },
      { kind: 'monthly', time: '10:00', dayOfMonth: 32 }, { kind: 'daily' }]
    for (const cron of ['* * * *', '0 * * * * *', '60 * * * *', '*/0 * * * *', '0 0 L * *', '@daily', '* * * * 9'])
      invalid.push({ kind: 'cron', cron })
    for (const rule of invalid) expect(() => expr(rule)).toThrow('automation.invalidRule')
  })
})

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function fixture(real = false) {
  vi.stubEnv('SOF_FAKE_AGENT', '0')
  const dir = mkdtempSync(join(tmpdir(), '云海 M5-'))
  const sqlite = new DatabaseSync(':memory:')
  const db = Object.assign(sqlite, {
    memory: true, transaction: (work: () => void) => () => {
      sqlite.exec('BEGIN')
      try { work(); sqlite.exec('COMMIT') } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
  migrateDatabase(db)
  const fake = resolve('tests/fake-agent/fake-agent.mjs')
  db.prepare("INSERT INTO projects(id,name,path,created_at,updated_at) VALUES('p','项目',?,'','')").run(dir)
  db.prepare("INSERT INTO agents(id,name,kind,executable_path,created_at,updated_at) VALUES('a','fake-agent','custom',?,'','')").run(fake)
  const clock = { time: new Date(2026, 0, 1, 9), locale: 'zh-CN' as OutputLocale, verifyMs: 5000 }
  const advance = (ms = 60000) => { clock.time = new Date(+clock.time + ms) }
  const doc = vi.fn(async (input: DocInput): Promise<{ text: string; outputPath: string | null }> =>
    ({ text: '正文', outputPath: input.outputDir ? 'doc.md' : null }))
  const config = {
    dataDir: dir, fake, hook: '', locale: () => clock.locale, now: () => clock.time, emit: vi.fn(),
    runtime: () => ({ timeouts: { verifyMs: clock.verifyMs } }), docRunner: real ? undefined : doc,
    notify: vi.fn(), statusChanged: vi.fn(),
  } satisfies AutomationConfig & { notify: (name: string) => void; statusChanged: () => void }
  const scheduler = new AutomationScheduler(db, config)
  const flows = new FlowService(db, config)
  const store = new AutomationStore(db)
  const base = { name: '周报', projectId: 'p', agentId: 'a', outputDir: dir }
  const job: ScheduledJobInput = { ...base, requirement: '统计进展', rule: { kind: 'cron', cron: '* * * * *' } }
  const template = { ...base, description: '说明', steps: [
    { title: '起草', instruction: '整理' }, { title: '审核', instruction: '审校' },
  ] }
  const run = (templateId: string) => flows.runFlow({ templateId, instruction: '', outputDir: dir })
  const wait = async (id: string, status: string) => {
    await vi.waitFor(() => expect(store.flow(id).status).toBe(status), { timeout: 5000, interval: 10 })
    return store.flow(id)
  }
  const idle = () => vi.waitFor(() => expect(scheduler.getActiveJobIds()).toEqual([]), { timeout: 5000, interval: 10 })
  cleanup.push(async () => { await scheduler.stop(); await flows.stop(); db.close() })
  return { db, dir, clock, config, advance, doc, scheduler, store, flows, job, template, run, wait, idle }
}

it('004–006 与内嵌 SQL 一致，重启迁移幂等', () => {
  const { db } = fixture()
  migrateDatabase(db)
  expect(readFileSync('src/main/db/migrations/004_m5_automation.sql', 'utf8').replaceAll('\r', '').trim()).toBe(m5MigrationSql.trim())
  expect(readFileSync('src/main/db/migrations/005_demand_attachments.sql', 'utf8').replaceAll('\r', '').trim()).toBe(m6MigrationSql.trim())
  // 同时核对发布包使用的内嵌 SQL 与实际列结构，避免只更新迁移版本号却漏掉产物目录。
  expect(readFileSync('src/main/db/migrations/006_demand_output.sql', 'utf8').replaceAll('\r', '').trim()).toBe(m7DemandOutputSql.trim())
  expect(db.prepare('PRAGMA table_info(demands)').all()).toContainEqual(expect.objectContaining({ name: 'output_dir', type: 'TEXT', notnull: 1, dflt_value: "''" }))
  expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(version => ({ version })))
})

it('保存校验、软删除显示、编辑语言保持、启停与级联删除', async () => {
  const { db, scheduler: s, job, dir, clock, advance, idle } = fixture()
  expect(() => s.saveJob({ ...job, rule: { kind: 'weekly' } })).toThrow('automation.invalidRule')
  expect(() => s.saveJob({ ...job, name: ' ' })).toThrow('automation.invalidInput')
  expect(() => s.saveJob({ ...job, projectId: 'missing' })).toThrow('automation.projectNotFound')
  expect(() => s.saveJob({ ...job, agentId: 'missing' })).toThrow('automation.agentUnavailable')
  expect(() => s.saveJob({ ...job, outputDir: join(dir, 'missing') })).toThrow('automation.outputDirInvalid')
  const saved = s.saveJob(job)
  expect(saved).toMatchObject({ enabled: true, projectName: '项目', agentName: 'fake-agent', outputLocale: 'zh-CN' })
  clock.locale = 'en-US'
  const id = saved.id
  expect(s.saveJob({ ...job, id, name: '新版' }).outputLocale).toBe('zh-CN')
  s.setJobEnabled(id, false)
  advance()
  s.tick()
  expect(s.getJobRuns(id)).toHaveLength(0)
  s.setJobEnabled(id, true)
  db.exec("UPDATE agents SET enabled=0")
  expect(() => s.saveJob(job)).toThrow('automation.agentUnavailable')
  db.prepare("UPDATE agents SET enabled=1,name='WorkBuddy',kind='workbuddy',executable_path=?").run(process.execPath)
  expect(() => s.saveJob(job)).toThrow('automation.agentUnsupported')
  db.exec("UPDATE projects SET deleted_at='gone'")
  expect(s.listJobs()[0].projectName).toBe('p')
  advance()
  s.tick()
  await idle()
  expect(s.getJobRuns(id)[0].errorCode).toBe('automation.projectNotFound')
  s.removeJob(id)
  expect(db.prepare('SELECT * FROM job_runs').all()).toHaveLength(0)
})

it('真实 fake-agent doc 只读、无 hook，产出和日志保留创建语言', async () => {
  const { scheduler: s, job, advance, idle, dir, clock } = fixture(true)
  expect(cliArgs('doc', 'ignored')).toEqual(cliArgs('plan'))
  expect(cliArgs('doc')).not.toContain('--settings')
  const saved = s.saveJob({ ...job, name: '周报 / 一' })
  clock.locale = 'en-US'
  advance()
  s.tick()
  await idle()
  const result = s.getJobRuns(saved.id)[0]
  expect(result).toMatchObject({ status: 'SUCCESS', trigger: 'SCHEDULE', durationMs: 0 })
  expect(basename(result.outputPath!)).toMatch(/^周报-一-\d{8}-\d{6}\.md$/)
  expect(readFileSync(result.outputPath!, 'utf8')).toContain('[OUTPUT_LOCALE=zh-CN]')
  expect(existsSync(join(dir, 'cache', 'logs', 'automation', 'jobs', result.id + '.ndjson'))).toBe(true)
  expect(s.listJobs()[0].nextRunAt).toBe(new Date(+clock.time + 60000).toISOString())
})

it('同名文件独占创建、文件名净化、超时 abort', async () => {
  const { dir, db, config, clock, job } = fixture(true)
  expect(sanitize(' \\/:*?"<>| ')).toBe('output')
  expect(sanitize('a'.repeat(200))).toHaveLength(80)
  const first = writeDocument(dir, 'test', 'A')
  expect(writeDocument(dir, 'test', 'B')).not.toBe(first)
  expect(readFileSync(first, 'utf8')).toBe('A')
  clock.verifyMs = 50
  await expect(runDocument(config, { ...docContext(db, job), signal: new AbortController().signal,
    logPath: join(dir, 'log.ndjson'), prompt: buildDocPrompt('zh-CN', { title: 'x', requirement: '[DOC_SLOW]', attempt: 1 }),
  })).rejects.toMatchObject({ code: 'automation.cliFailed', detail: 'TIMEOUT' })
})

it('重复到期只写 SKIPPED，失败尝试三次，错误脱敏限长', async () => {
  const { scheduler: s, job, advance, idle, doc } = fixture()
  doc.mockRejectedValue(new Error('token=mock-secret ' + 'x'.repeat(250)))
  const { id } = s.saveJob({ ...job, requirement: '[DOC_FAIL]' })
  advance()
  s.tick()
  expect(s.getActiveJobIds()).toEqual([id])
  advance()
  s.tick()
  await idle()
  expect(doc.mock.calls.map(([input]) => JSON.parse(input.prompt.split('\n').at(-1)!).attempt)).toEqual([1, 2, 3])
  const [skip, failed] = s.getJobRuns(id)
  expect(skip).toMatchObject({ status: 'SKIPPED', errorCode: 'automation.skipped', durationMs: 0 })
  expect(failed).toMatchObject({ status: 'FAILED', errorCode: 'automation.cliFailed' })
  expect(failed.errorDetail).toHaveLength(200)
  expect(failed.errorDetail).not.toContain('mock-secret')
})

it('真实 DOC_FAIL 连续三次失败，仅保留一条运行和三次退出记录', async () => {
  const { scheduler: s, job, advance, idle, dir } = fixture(true)
  const { id } = s.saveJob({ ...job, requirement: '[DOC_FAIL]' })
  advance()
  s.tick()
  await idle()
  const runs = s.getJobRuns(id)
  expect(runs).toHaveLength(1)
  expect(runs[0]).toMatchObject({ status: 'FAILED', errorCode: 'automation.cliFailed', errorDetail: 'CLI_EXIT_7' })
  const log = readFileSync(join(dir, 'cache', 'logs', 'automation', 'jobs', runs[0].id + '.ndjson'), 'utf8')
  expect(log.match(/CLI_EXIT_7/g)).toHaveLength(3)
})

it('每任务仅存最近 30 条，启动恢复 RUNNING 和缺失的 next_run_at', () => {
  const { db, store, job, scheduler: s, advance, clock } = fixture()
  const saved = s.saveJob(job)
  for (let i = 0; i < 31; i++) {
    store.insertJobRun(saved, 'SCHEDULE', clock.time.toISOString(), 'busy')
    advance()
  }
  store.insertJobRun(saved, 'SCHEDULE', clock.time.toISOString())
  store.setNext(saved.id, null)
  s.start()
  expect(db.prepare('SELECT COUNT(*) n FROM job_runs').get()).toMatchObject({ n: 30 })
  expect(s.getJobRuns(saved.id)[0]).toMatchObject({ status: 'FAILED', errorCode: 'automation.appCrash' })
  expect(s.listJobs()[0].nextRunAt).toBeTruthy()
})

it('错过严格超过 60 秒，先等决定，再按原计划逐个补跑', async () => {
  const { scheduler: s, store, job, clock, doc, idle } = fixture()
  const jobs = [60001, 80000, 60000].map(delay => {
    const saved = s.saveJob({ ...job, name: String(delay) })
    store.setNext(saved.id, new Date(+clock.time - delay).toISOString())
    return saved
  })
  s.start()
  expect(s.getMissed().jobs.map(j => j.name)).toEqual(['80000', '60001'])
  s.tick()
  await idle()
  expect(doc).toHaveBeenCalledTimes(1)
  const pending = s.resolveMissed(true)
  expect(s.getMissed().count).toBe(0)
  expect(s.getActiveJobIds()).toEqual([jobs[1].id])
  await pending
  expect(doc.mock.calls.map(([d]) => d.fileName)).toEqual(['60000', '80000', '60001'])
  expect(s.getJobRuns(jobs[0].id)[0]).toMatchObject({ trigger: 'MISSED', status: 'SUCCESS' })
  expect(s.listJobs().every(j => Date.parse(j.nextRunAt!) > +clock.time)).toBe(true)
})

it('补跑期间退出，未轮到的任务重启仍然提示，已开始的标记 appCrash', async () => {
  const { scheduler: s, job, advance, doc } = fixture()
  const first = s.saveJob(job)
  advance()
  const second = s.saveJob(job)
  advance(130000)
  doc.mockImplementationOnce(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error()))))
  s.start()
  const pending = s.resolveMissed(true)
  s.tick()
  expect(s.getActiveJobIds()).toEqual([first.id])
  await s.stop()
  await pending
  s.start()
  expect(s.getMissed().jobs.map(j => j.id)).toEqual([second.id])
  expect(s.getJobRuns(first.id)[0].errorCode).toBe('automation.appCrash')
})

it('跳过错过任务，暂停期间不执行，恢复后只下推时间', async () => {
  const { scheduler: s, job, clock, doc, advance } = fixture()
  const { id } = s.saveJob(job)
  advance(130000)
  s.start()
  await s.resolveMissed(false)
  expect(s.getJobRuns(id)[0]).toMatchObject({ trigger: 'MISSED', status: 'SKIPPED', errorCode: null, outputPath: null })
  s.setPaused(true)
  advance()
  s.tick()
  s.setPaused(false)
  s.tick()
  expect(Date.parse(s.listJobs()[0].nextRunAt!)).toBeGreaterThan(+clock.time)
  expect(doc).not.toHaveBeenCalled()
  expect(s.getJobRuns(id)).toHaveLength(1)
})

it('模板调序保留 id，流程快照保留语言，前文截断与合并文档', async () => {
  const { flows, template, clock, doc, run, wait } = fixture()
  const saved = flows.saveTemplate(template)
  clock.locale = 'en-US'
  const updated = flows.saveTemplate({ ...template, id: saved.id, steps: [...saved.steps].reverse() })
  expect(updated.steps.map(s => s.id)).toEqual(saved.steps.map(s => s.id).reverse())
  expect(updated.outputLocale).toBe('zh-CN')
  doc.mockResolvedValueOnce({ text: 'X'.repeat(51000), outputPath: null })
  const created = run(saved.id)
  expect(created.status).toBe('RUNNING')
  expect(() => flows.removeTemplate(saved.id)).toThrow('automation.invalidState')
  const result = await wait(created.id, 'SUCCESS')
  expect(result.currentStepIndex).toBe(2)
  expect(result.steps[0].outputText).toHaveLength(50000)
  const prompt = doc.mock.calls[1][0].prompt.split('\n')
  expect(prompt.slice(0, 2)).toEqual(['[OUTPUT_LOCALE=zh-CN]', '[PHASE=doc]'])
  expect(JSON.parse(prompt.at(-1)!)).toMatchObject({ requirement: '说明', stepTitle: '起草',
    priorOutputs: [{ title: '审核', output: 'X'.repeat(2000) }] })
  expect(basename(result.outputPath!)).toMatch(/^flow-周报-\d{8}-\d{6}\.md$/)
  expect(readFileSync(result.outputPath!, 'utf8')).toContain('## 2. 起草\n\n正文')
  flows.removeTemplate(saved.id)
  expect(flows.listFlowRuns()).toHaveLength(0)
})

it('等待确认跨重启，允许继续，拒绝时跳过后续步骤', async () => {
  const { flows, config, template, run, wait } = fixture()
  const saved = flows.saveTemplate({ ...template, steps: [
    template.steps[0], { ...template.steps[1], needConfirm: true }, { title: '发布', instruction: '汇总' },
  ] })
  for (const allow of [true, false]) {
    const { id } = run(saved.id)
    const waiting = await wait(id, 'WAITING_CONFIRM')
    expect(waiting.steps.map(s => s.status)).toEqual(['SUCCESS', 'WAITING_CONFIRM', 'PENDING'])
    expect(() => flows.removeTemplate(saved.id)).toThrow('automation.invalidState')
    expect(() => flows.resumeFlow(id)).toThrow('automation.invalidState')
    flows.recover()
    flows.confirmFlow(id, allow)
    expect(() => flows.confirmFlow(id, true)).toThrow('automation.invalidState')
    const done = await wait(id, allow ? 'SUCCESS' : 'REJECTED')
    expect(done.steps[1].confirmed).toBe(allow)
    expect(done.steps.map(s => s.status)).toEqual(allow ? ['SUCCESS', 'SUCCESS', 'SUCCESS'] : ['SUCCESS', 'REJECTED', 'SKIPPED'])
  }
  expect(config.notify).toHaveBeenCalledTimes(2)
  expect(config.notify).toHaveBeenCalledWith(template.name)
})

it('真实 fake-agent 首次失败，确认过的步骤续跑 attempt+1，不重复前序', async () => {
  const { flows, template, run, wait, dir, config } = fixture(true)
  const saved = flows.saveTemplate({ ...template, steps: [
    template.steps[0], { ...template.steps[1], instruction: '[DOC_FAIL_ONCE]', needConfirm: true },
  ] })
  const { id } = run(saved.id)
  await wait(id, 'WAITING_CONFIRM')
  flows.confirmFlow(id, true)
  const failed = await wait(id, 'FAILED')
  expect(failed.errorCode).toBe('automation.cliFailed')
  const retry = flows.resumeFlow(id)
  expect(retry).toMatchObject({ currentStepIndex: 1, errorCode: null, durationMs: null, endedAt: null })
  const result = await wait(id, 'SUCCESS')
  expect(result.steps[0]).toEqual(failed.steps[0])
  expect(result.steps[1].attempt).toBe(2)
  expect(result.steps[1].outputText).toContain('attempt=2')
  expect(config.notify).toHaveBeenCalledTimes(1)
  expect(existsSync(join(dir, 'cache', 'logs', 'automation', 'flows', id, result.steps[1].id + '.ndjson'))).toBe(true)
})

it('退出中断后重启恢复失败步骤，后续仍为 PENDING，可续跑', async () => {
  const { flows, template, run, doc, config, db, wait, store } = fixture()
  doc.mockImplementationOnce(({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error()))))
  const { id } = run(flows.saveTemplate(template).id)
  await vi.waitFor(() => expect(store.flow(id).steps[0].status).toBe('RUNNING'))
  await flows.stop()
  const restarted = new FlowService(db, config)
  restarted.recover()
  const failed = store.flow(id)
  expect(failed.errorCode).toBe('automation.appCrash')
  expect(failed.steps.map(s => s.status)).toEqual(['FAILED', 'PENDING'])
  restarted.resumeFlow(id)
  expect((await wait(id, 'SUCCESS')).steps.map(s => s.attempt)).toEqual([2, 1])
  await restarted.stop()
})

it('流程列表仅含最近 20 条且带步骤', () => {
  const { flows, template, store, clock, dir } = fixture()
  const saved = flows.saveTemplate(template)
  for (let i = 0; i < 21; i++) store.createFlow(saved, { templateId: saved.id, outputDir: dir, instruction: String(i) }, clock.time.toISOString())
  const list = flows.listFlowRuns()
  expect(list).toHaveLength(20)
  expect(list[0].instruction).toBe('20')
  expect(list[19].steps).toHaveLength(2)
})

it('IPC/preload 通道、Zod 错误、广播订阅、托盘双向同步与通知回退', async () => {
  const { db, job } = fixture()
  const send = vi.fn()
  vi.mocked(webContents.getAllWebContents).mockReturnValue([{ send, isDestroyed: () => false } as unknown as Electron.WebContents])
  const quit = vi.fn()
  const { scheduler } = registerAutomationIpc(db, () => rebuildTrayMenu(quit, scheduler))
  const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
  expect([...handlers.keys()].sort()).toEqual(Object.values(M5_CHANNELS).sort())
  vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) =>
    handlers.get(channel)!({} as Electron.IpcMainInvokeEvent, ...args))
  await import('../../src/preload/index')
  const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi
  const listener = vi.fn()
  const off = api.onAutomationUpdated(listener)
  const [name, callback] = vi.mocked(ipcRenderer.on).mock.calls.at(-1)!
  expect(name).toBe(M5_EVENT)
  callback({} as Electron.IpcRendererEvent, { scope: 'jobs' })
  expect(listener).toHaveBeenCalledWith({ scope: 'jobs' })
  off()
  expect(ipcRenderer.removeListener).toHaveBeenCalledWith(name, callback)
  const a = api.automation
  expect(await a.saveJob({ ...job, rule: { kind: 'monthly' } })).toEqual({ ok: false, error: { code: 'automation.invalidRule' } })
  expect(await a.saveJob({ ...job, name: '' })).toEqual({ ok: false, error: { code: 'automation.invalidInput' } })
  expect(await ipcRenderer.invoke(M5_CHANNELS.pauseAll, 1)).toEqual({ ok: false, error: { code: 'automation.invalidInput' } })
  expect(await a.removeTemplate('missing')).toEqual({ ok: false, error: { code: 'automation.notFound' } })
  expect(await a.saveJob(job)).toMatchObject({ ok: true, data: { enabled: true } })
  expect(send).toHaveBeenCalledWith(M5_EVENT, { scope: 'jobs', jobId: expect.any(String) })
  createTray(quit, scheduler)
  const menu = () => vi.mocked(Menu.buildFromTemplate).mock.calls.at(-1)![0][1] as Electron.MenuItemConstructorOptions
  expect(menu().checked).toBe(false)
  await a.pauseAll(true)
  expect(menu().checked).toBe(true)
  menu().click!({ checked: false } as Electron.MenuItem, undefined, {} as Electron.KeyboardEvent)
  expect(await a.getStatus()).toEqual({ ok: true, data: { pausedAll: false, activeJobIds: [] } })
  expect(menu().checked).toBe(false)
  expect(send).toHaveBeenCalledWith(M5_EVENT, { scope: 'status' })
  notifyFlowConfirm('周报')
  expect(Notification).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining('周报') }))
  vi.mocked(Notification.isSupported).mockReturnValue(false)
  notifyFlowConfirm('月报')
  expect(getTray()?.displayBalloon).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('月报') }))
  await scheduler.stop()
})

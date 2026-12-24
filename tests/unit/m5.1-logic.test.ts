import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { contextBridge, ipcMain, ipcRenderer } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql, m5MigrationSql } from '../../src/main/db/migrationSql'
import { registerAgentsIpc } from '../../src/main/ipc/agents'
import { npmShimEntry } from '../../src/main/services/agentAdapters/demandCli'
import { docCommand } from '../../src/main/services/agentAdapters/docCli'
import { AgentRegistry } from '../../src/main/services/agentRegistry'
import { docContext, runDocument, type AutomationConfig } from '../../src/main/services/automation/docRunner'
import { AutomationScheduler } from '../../src/main/services/automation/scheduler'
import { FlowService } from '../../src/main/services/automation/flowService'
import { buildDocPrompt } from '../../src/main/services/prompts'
import type { SeaOfCloudsApi } from '../../src/preload/api'

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() }, ipcMain: { handle: vi.fn() }, ipcRenderer: { invoke: vi.fn() },
}))

const fake = resolve('tests/fake-agent/fake-agent.mjs')
const prompt = buildDocPrompt('zh-CN', { title: '周报', requirement: '检查 "引号" & %PATH% | <说明>\n第二行', attempt: 1 })
const cleanup: (() => void)[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const close of cleanup.splice(0)) close()
})

function fixture() {
  vi.stubEnv('SOF_FAKE_AGENT', '0')
  const dir = mkdtempSync(join(tmpdir(), '云海 M5.1-'))
  const sqlite = new DatabaseSync(':memory:')
  const db = Object.assign(sqlite, {
    transaction: (work: () => void) => () => {
      sqlite.exec('BEGIN')
      try { work(); sqlite.exec('COMMIT') } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
  cleanup.push(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  db.exec(initialMigrationSql + m3MigrationSql + m4MigrationSql + m5MigrationSql)
  db.prepare("INSERT INTO projects(id,name,path,created_at,updated_at) VALUES('p','项目',?,'','')").run(dir)
  function add(kind: string, file = process.execPath) {
    db.prepare("INSERT INTO agents(id,name,kind,executable_path,version,last_test_status,last_test_error,created_at,updated_at) VALUES(?,?,?,?,'old','FAILED','old error','','')")
      .run(kind, kind, kind, file)
    return { projectId: 'p', agentId: kind }
  }
  const config: AutomationConfig = {
    dataDir: dir, fake, hook: '', locale: () => 'zh-CN', emit: vi.fn(), runtime: () => ({ timeouts: { verifyMs: 5000 } }),
  }
  return { dir, db, add, config }
}

it('同一轮巡检写回版本、保留失败旧版本，WorkBuddy 仅检查文件存在', async () => {
  const { dir, db, add } = fixture()
  add('custom', fake)
  add('dsh', join(dir, 'missing.exe'))
  const desktop = join(dir, 'WorkBuddy.exe')
  writeFileSync(desktop, '')
  add('workbuddy', desktop)
  const registry = new AgentRegistry(db)
  const checked = await registry.checkAll()
  expect(checked).toEqual(registry.list())
  expect(checked).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'custom', version: '1.0.0', lastTestStatus: 'SUCCESS', lastTestError: null }),
    expect.objectContaining({ kind: 'dsh', version: 'old', lastTestStatus: 'FAILED', lastTestError: 'agent version probe failed' }),
    expect.objectContaining({ kind: 'workbuddy', version: 'old', lastTestStatus: 'SUCCESS', lastTestError: null }),
  ]))
  expect(checked.every(agent => agent.updatedAt && (agent.lastTestError?.length ?? 0) <= 300)).toBe(true)
  db.prepare("UPDATE agents SET executable_path=? WHERE kind='workbuddy'").run(join(dir, 'gone.exe'))
  expect((await registry.checkAll()).find(agent => agent.kind === 'workbuddy')).toMatchObject({
    version: 'old', lastTestStatus: 'FAILED', lastTestError: 'WorkBuddy executable not found',
  })
})

it('preload 经 agents:check 巡检，单次只传 --version', async () => {
  const { db, dir, add } = fixture()
  const script = join(dir, 'fake-agent.mjs')
  const calls = join(dir, 'calls.txt')
  writeFileSync(script, "import { appendFileSync } from 'node:fs'\nappendFileSync(" + JSON.stringify(calls) +
    ", process.argv.slice(2).join(' '))\nconsole.log('fake-agent 2.3.4')")
  add('custom', script)
  registerAgentsIpc(db)
  const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
  vi.mocked(ipcRenderer.invoke).mockImplementation(async channel => handlers.get(channel)!({} as Electron.IpcMainInvokeEvent))
  await import('../../src/preload/index')
  const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi
  expect(await api.agents.check()).toMatchObject({ ok: true, data: [{ version: '2.3.4', lastTestStatus: 'SUCCESS' }] })
  expect(ipcRenderer.invoke).toHaveBeenCalledWith('agents:check')
  expect(readFileSync(calls, 'utf8')).toBe('--version')
})

it.each(['dsh', 'codex', 'opencode', 'hermes', 'custom'])('%s 可用于定时任务与流程模板', kind => {
  const { db, dir, add, config } = fixture()
  const data = { ...add(kind), name: '周报', outputDir: dir }
  expect(docContext(db, data).agent.kind).toBe(kind)
  const scheduler = new AutomationScheduler(db, { ...config, statusChanged: vi.fn() })
  const flows = new FlowService(db, { ...config, notify: vi.fn() })
  expect(scheduler.saveJob({ ...data, requirement: '总结', rule: { kind: 'daily', time: '09:00' } }).agentId).toBe(kind)
  expect(flows.saveTemplate({ ...data, steps: [{ title: '总结', instruction: '汇总' }] }).agentId).toBe(kind)
})

it('拒绝桌面版，路径不可用优先报错，保留 fake 例外', () => {
  const { db, dir, add } = fixture()
  const ids = add('workbuddy')
  expect(() => docContext(db, ids)).toThrow('automation.agentUnsupported')
  vi.stubEnv('SOF_FAKE_AGENT', '1')
  expect(docContext(db, ids).agent.kind).toBe('workbuddy')
  db.prepare('UPDATE agents SET executable_path=?').run(join(dir, 'missing'))
  expect(() => docContext(db, ids)).toThrow('automation.agentUnavailable')
})

it('文档命令把完整提示词放在指定的单个参数或标准输入中', () => {
  const command = (kind: string) => docCommand(kind, prompt, 'out.txt')
  expect(command('dsh')).toEqual({ args: ['--profile', 'headless', prompt] })
  expect(command('hermes')).toEqual({ args: ['-z', prompt] })
  expect(command('opencode')).toEqual({ args: ['run', prompt] })
  expect(command('custom')).toEqual({ args: [], stdin: prompt })
  expect(command('codex')).toEqual({
    args: ['exec', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '-o', 'out.txt', '-'], stdin: prompt,
  })
  expect(() => command('workbuddy')).toThrow('automation.agentUnsupported')
})

// 本机 npm 生成的 dsh.cmd 原文。临时目录中的同名入口只运行下面的 Node 测试脚本。
const shim = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & "%_prog%"  "%dp0%\node_modules\@deepseek-ai\dsh\lib\bin.js" %*`
const entry = join('node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
it('识别真实 dsh.cmd，拒绝跨目录或非 npm 入口', () => {
  expect(npmShimEntry(shim)).toBe(entry)
  expect(npmShimEntry(shim.replace('@deepseek-ai', '..'))).toBeNull()
  expect(npmShimEntry('@echo off\nnode "%~dp0other.js" %*')).toBeNull()
})

function localCli(kind: string, source: string) {
  const { dir, db, add, config } = fixture()
  const script = join(dir, entry)
  mkdirSync(dirname(script), { recursive: true })
  writeFileSync(script, '#!/usr/bin/env node\n' + source, { mode: 0o700 })
  const cmd = join(dir, kind + '.cmd')
  writeFileSync(cmd, shim.replaceAll('\n', '\r\n'))
  const ids = add(kind, process.platform === 'win32' ? cmd : script)
  const logPath = join(dir, 'run.ndjson')
  const run = () => runDocument(config, {
    ...docContext(db, ids), prompt, signal: new AbortController().signal, logPath, outputDir: dir, fileName: '结果',
  })
  return { dir, db, ids, config, logPath, run }
}

it('dsh 替身收到完整多行 argv 和项目 cwd，正文去色后落盘', async () => {
  const { dir, run, logPath } = localCli('dsh',
    "process.stdout.write('\\x1b[32m' + JSON.stringify([process.cwd(), ...process.argv.slice(2)]) + '\\x1b[0m')")
  const result = await run()
  expect(JSON.parse(result.text)).toEqual([dir, '--profile', 'headless', prompt])
  expect(readFileSync(result.outputPath!, 'utf8')).toBe(result.text)
  expect(JSON.parse(readFileSync(logPath, 'utf8')).text).toBe(result.text)
})

it('Codex 替身只从 stdin 读取，忽略 stdout 并回收 UUID 文件', async () => {
  const { run, dir } = localCli('codex', [
    "const fs = require('node:fs')",
    "const out = process.argv[process.argv.indexOf('-o') + 1]",
    "console.log('progress')",
    "fs.writeFileSync(out, JSON.stringify([out, fs.readFileSync(0, 'utf8')]))",
  ].join('\n'))
  const [file, input] = JSON.parse((await run()).text)
  expect(input).toBe(prompt)
  expect(dirname(file)).toBe(join(dir, 'cache', 'sessions'))
  expect(file).toMatch(/[a-f0-9-]{36}\.txt$/)
  expect(readdirSync(join(dir, 'cache', 'sessions'))).toEqual([])
})

it('custom 替身通过 stdin 接收提示词，正文及日志脱敏', async () => {
  const { run, logPath } = localCli('custom',
    "process.stdout.write(require('node:fs').readFileSync(0, 'utf8') + ' token=mock-secret')")
  expect((await run()).text).toBe(prompt + ' token=****')
  expect(readFileSync(logPath, 'utf8')).not.toContain('mock-secret')
})

it('非零退出取 stderr 末行，脱敏限长，失败也清理临时文件', async () => {
  const { run, dir, logPath } = localCli('codex', [
    "require('node:fs').readFileSync(0, 'utf8')",
    "console.log('partial')",
    "console.error('warning\\n\\x1b[31merror token=mock-secret ' + 'x'.repeat(240) + '\\x1b[0m')",
    'process.exitCode = 7',
  ].join('\n'))
  const detail = 'error token=**** '.padEnd(200, 'x')
  await expect(run()).rejects.toMatchObject({ code: 'automation.cliFailed', detail })
  expect(JSON.parse(readFileSync(logPath, 'utf8')).text).toBe(detail)
  expect(readdirSync(join(dir, 'cache', 'sessions'))).toEqual([])
})

it('无正文即使退出码为零也失败', async () => {
  const { run } = localCli('hermes', "console.log('   ')")
  await expect(run()).rejects.toMatchObject({ code: 'automation.cliFailed', detail: 'CLI_EXIT_0' })
})

it('定时任务用 dsh 替身重试三次，逐次记录脱敏后的最后一行', async () => {
  const { db, dir, ids, config } = localCli('dsh', [
    "const input = JSON.parse(process.argv.at(-1).split('\\n').at(-1))",
    "console.error('warning\\ndsh: ERROR: attempt=' + input.attempt + ' token=mock-secret')",
    'process.exitCode = 1',
  ].join('\n'))
  const scheduler = new AutomationScheduler(db, { ...config, statusChanged: vi.fn() })
  const job = scheduler.saveJob({ ...ids, outputDir: dir, name: '周报', requirement: '统计', rule: { kind: 'cron', cron: '* * * * *' } })
  scheduler.tick(new Date(job.nextRunAt!))
  try {
    await vi.waitFor(() => expect(scheduler.getActiveJobIds()).toEqual([]), { timeout: 5000 })
    const [run] = scheduler.getJobRuns(job.id)
    expect(run).toMatchObject({ status: 'FAILED', errorDetail: 'dsh: ERROR: attempt=3 token=****', outputPath: null })
    const log = readFileSync(join(dir, 'cache', 'logs', 'automation', 'jobs', run.id + '.ndjson'), 'utf8')
    expect(log.trim().split('\n').map(line => JSON.parse(line).text)).toEqual(
      [1, 2, 3].map(attempt => 'dsh: ERROR: attempt=' + attempt + ' token=****'))
  } finally { await scheduler.stop() }
})

it('stderr 截掉密钥前缀时丢弃残行，不泄露后半段', async () => {
  const { run, logPath } = localCli('opencode', "console.error('token=' + 'x'.repeat(9000)); process.exitCode = 2")
  await expect(run()).rejects.toMatchObject({ detail: 'CLI_EXIT_2' })
  expect(JSON.parse(readFileSync(logPath, 'utf8')).text).toBe('CLI_EXIT_2')
})

it.runIf(process.platform === 'win32')('非 npm 批处理拒绝把多行 prompt 拼到 shell，仍记录失败', async () => {
  const { dir, run, logPath } = localCli('dsh', '')
  writeFileSync(join(dir, 'dsh.cmd'), '@echo off\r\necho unexpected')
  await expect(run()).rejects.toMatchObject({ code: 'automation.cliFailed', detail: 'CLI_EXIT_SIGNAL' })
  expect(JSON.parse(readFileSync(logPath, 'utf8')).text).toBe('CLI_EXIT_SIGNAL')
})

it('一次性执行器复用文档超时并回收 Codex 文件', async () => {
  const { run, dir, config } = localCli('codex', 'setInterval(() => {}, 1000)')
  config.runtime = () => ({ timeouts: { verifyMs: 100 } })
  await expect(run()).rejects.toMatchObject({ code: 'automation.cliFailed', detail: 'TIMEOUT' })
  expect(readdirSync(join(dir, 'cache', 'sessions'))).toEqual([])
}, 10000)

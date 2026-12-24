import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdtempSync, readdirSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { migrateDatabase } from '../../src/main/db'
import { initialMigrationSql } from '../../src/main/db/migrationSql'
import { AgentRegistry } from '../../src/main/services/agentRegistry'
import { ProjectService } from '../../src/main/services/projectService'
import { DemandService } from '../../src/main/services/demandService'
import * as cli from '../../src/main/services/agentAdapters/demandCli'
import type { DemandLog, OutputLocale, PermissionDto } from '../../src/shared/types'

vi.mock('electron', () => ({ app: {} }))
const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const finish of cleanup.splice(0)) await finish()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function database(name: string) {
  const db = new DatabaseSync(name)
  return Object.assign(db, {
    name, memory: false,
    transaction: (work: () => void) => () => {
      db.exec('BEGIN')
      try { work(); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
}

async function fixture(git = false) {
  vi.stubEnv('SOF_FAKE_AGENT', '0')
  const dir = mkdtempSync(join(tmpdir(), 'sof m3-'))
  const path = join(dir, '测试 项目')
  mkdirSync(path)
  if (git) execFileSync('git', ['init', '-q', path])
  const db = database(join(dir, 'app.db'))
  migrateDatabase(db)
  const project = await new ProjectService(db).add(path)
  const fake = resolve('tests/fake-agent/fake-agent.mjs')
  const registry = new AgentRegistry(db)
  async function addRole(role: 'decide' | 'verify') {
    const file = join(dir, 'fake-agent-' + role + '.mjs')
    copyFileSync(fake, file)
    const agent = await registry.addManual(file)
    return registry.setRoles(agent.id, [role])
  }
  const planner = await addRole('decide')
  const verifier = await addRole('verify')
  const agent = await registry.addManual(process.platform === 'win32' ? resolve('tests/fake-agent/fake-agent.cmd') : fake)
  const input = { projectId: project.id, agentId: agent.id, requirement: '小需求' }
  const requests: PermissionDto[] = []
  const logs: DemandLog[] = []
  const settings = { locale: 'zh-CN' as OutputLocale, timeouts: { permissionConfirmMs: 5000, executeMs: 30000 } }
  const service = new DemandService(db, {
    dataDir: dir, hook: resolve('resources/hooks/permission-bridge.mjs'), fake,
    runtime: () => ({ concurrency: 1, timeouts: settings.timeouts }), locale: () => settings.locale,
    updated: () => {}, permission: p => requests.push(p), log: payload => logs.push(payload),
  })
  cleanup.push(async () => { await service.shutdown(); db.close() })
  // 普通单测不依赖回环网络。显式启用集成测试时，三个阶段均经真实子进程和 HTTP hook。
  if (process.env.SOF_TEST_LOOPBACK !== '1') {
    const run = cli.runCli
    vi.spyOn(cli, 'runCli').mockImplementation(async options => {
      if (options.phase !== 'execute' || /\[(fail|timeout)\]/.test(options.prompt)) return run(options)
      const plan = JSON.parse(options.prompt.split('\n').at(-1)!).plan
      const demand = service.get(plan.demandId).demand
      const file = join(options.cwd, 'e2e-note.txt')
      const allowed = await service.broker.authorize(demand, options.log, 'Write', { file_path: file },
        settings.timeouts.permissionConfirmMs, options.bridge!.SOF_PERMISSION_TOKEN)
      if (allowed) appendFileSync(file, '云海测试记录 ' + plan.id + '\n')
      options.log.cli(allowed ? 'written' : 'skipped')
      if (demand.requirement.includes('[slow]') && !options.signal.aborted) {
        await new Promise(resolveAbort => options.signal.addEventListener('abort', resolveAbort, { once: true }))
      }
      return { text: 'done', exitCode: 0, failed: false }
    })
  }
  const wait = async (id: string, status: string) => {
    await vi.waitFor(() => {
      const d = service.get(id).demand
      expect(d.stage === status || d.status === status, JSON.stringify(d)).toBe(true)
    }, { timeout: 12000 })
    return service.get(id)
  }
  const request = async () => {
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 12000 })
    return requests.shift()!
  }
  return { db, service, path, dir, registry, planner, verifier, settings, wait, request, input, logs }
}

it('001 升级先备份，重复启动不重跑', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sof-upgrade-'))
  const db = database(join(dir, 'old.db'))
  try {
    db.exec(initialMigrationSql)
    db.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT);
      INSERT INTO schema_migrations VALUES(1,'old');
      INSERT INTO demands(id,project_name,project_path,agent_name,title,requirement,status,created_at,updated_at,failure_reason)
        VALUES('old','','','','','','FAILED','','','legacy')`)
    migrateDatabase(db)
    migrateDatabase(db)
    expect(readdirSync(dir).filter(path => path.includes('.bak.'))).toHaveLength(1)
    expect(db.prepare('SELECT ui_locale,failure_code,failure_detail FROM demands').get()).toMatchObject({
      ui_locale: 'zh-CN', failure_code: 'LEGACY', failure_detail: 'legacy',
    })
  } finally { db.close() }
})

describe('M3 假 CLI 与权限审批', () => {
  it('默认回退、审批前重新校验、撤销验收权限和同方案重试', async () => {
    const { service, input, registry, planner, verifier, request, wait } = await fixture()
    const d = service.create({ ...input, agentId: undefined })
    expect(d).toMatchObject({ agentId: input.agentId, difficulty: 'medium', estimatedTokens: 21000 })
    const { plan } = await wait(d.id, 'PLAN_REVIEW')
    expect(plan?.agentId).toBe(planner.id)
    registry.setRoles(input.agentId, ['decide', 'execute', 'verify'])
    registry.setRoles(planner.id, ['verify'])
    registry.setRoles(verifier.id, [])
    expect(() => service.action(d.id, 'approvePlan')).toThrow('demand.roleMissing')
    registry.setRoles(verifier.id, ['verify'])
    service.action(d.id, 'approvePlan')
    const permission = await request()
    registry.setRoles(verifier.id, [])
    service.broker.respond(permission.id, false)
    const failed = await wait(d.id, 'FAILED')
    expect(failed.demand).toMatchObject({ failureCode: 'demand.roleMissing', failureDetail: 'verify', failureStep: 'VERIFYING' })
    expect(failed.attempts).toMatchObject([{ kind: 'EXECUTE', agentId: input.agentId }])
    expect(() => service.action(d.id, 'retry')).toThrow('demand.roleMissing')
    registry.setRoles(verifier.id, ['verify'])
    service.action(d.id, 'retry')
    service.broker.respond((await request()).id, true)
    const ready = await wait(d.id, 'ACCEPT_WAITING')
    expect(ready.plan?.id).toBe(plan?.id)
    expect(ready.attempts.at(-1)).toMatchObject({ kind: 'VERIFY', agentId: verifier.id })
    registry.setRoles(input.agentId, ['execute'])
    expect(() => service.action(d.id, 'rejectAcceptance', 'again')).toThrow('demand.roleMissing')
  }, 30000)

  it('执行超时结束真实子进程并释放槽位', async () => {
    const { input, service, settings, wait, dir } = await fixture()
    settings.timeouts.executeMs = 1800
    const { id } = service.create({ ...input, requirement: '[timeout]' })
    await wait(id, 'PLAN_REVIEW')
    service.action(id, 'approvePlan')
    const next = service.create(input)
    const failed = await wait(id, 'FAILED')
    expect(failed.demand).toMatchObject({ failureCode: 'TIMEOUT', execRetryCount: 1 })
    expect(failed.attempts[0]).toMatchObject({ status: 'FAILED', errorCode: 'TIMEOUT' })
    expect(service.getLogs(failed.attempts[0].id).some(l => l.source === 'cli')).toBe(true)
    expect(readdirSync(join(dir, 'cache', 'sessions'))).toHaveLength(0)
    await wait(next.id, 'PLAN_REVIEW')
  }, 20000)

  it('启动恢复遗留规划、执行、验收和审批记录，继续调度排队方案', async () => {
    const { db, input, service, wait, path } = await fixture()
    for (const [id, status, stage] of [
      ['p', 'PENDING', 'PLANNING'], ['r', 'RUNNING', 'EXECUTING'],
      ['v', 'AWAITING_ACCEPTANCE', 'VERIFYING'], ['q', 'PENDING', 'QUEUED'],
    ]) {
      db.prepare(`INSERT INTO demands(id,project_id,project_name,project_path,agent_id,agent_name,title,requirement,status,stage,created_at,updated_at)
        VALUES(?,?,'project',?,?,'fake-agent','sample','work',?,?,'2026','2026')`)
        .run(id, input.projectId, path, input.agentId, status, stage)
    }
    db.exec(`INSERT INTO attempts(id,demand_id,kind,attempt_no,status,started_at)
      VALUES('old','r','EXECUTE',1,'RUNNING','2026-01-01');
      INSERT INTO permission_requests(id,demand_id,attempt_id,risk_type,operation,status,requested_at,expires_at)
      VALUES('pending','r','old','unknown','Write','PENDING','2026','2027')`)
    service.recover()
    for (const id of ['p', 'r', 'v']) {
      expect(service.get(id).demand).toMatchObject({ status: 'FAILED', failureCode: 'APP_CRASH', execRetryCount: 1 })
    }
    expect(service.get('r').attempts[0]).toMatchObject({ status: 'FAILED', errorCode: 'APP_CRASH' })
    expect(db.prepare('SELECT status FROM permission_requests').get()).toMatchObject({ status: 'DENIED' })
    await wait('q', 'PLAN_REVIEW')
    service.recover()
    expect(service.get('r').demand.execRetryCount).toBe(1)
  }, 15000)

  it('校验、驳回、批准、验收否决、切换语言、执行与验收、Git 回滚', async () => {
    const { service, input, settings, request, wait, path, logs, db, planner, verifier } = await fixture(true)
    expect(() => service.create({ ...input, projectId: '' })).toThrow('demand.projectRequired')
    expect(() => service.create({ ...input, requirement: '  ' })).toThrow('demand.requirementRequired')
    const { id } = service.create({ ...input, requirement: '[repair] original', difficulty: 'hard' })
    await wait(id, 'PLAN_REVIEW')
    expect(() => service.action(id, 'rejectPlan', ' ')).toThrow('demand.rejectReasonRequired')
    settings.locale = 'en-US'
    service.action(id, 'rejectPlan', 'more detail')
    const revised = await wait(id, 'PLAN_REVIEW')
    expect(revised.demand).toMatchObject({ difficulty: 'hard', estimatedTokens: 61000, agentId: input.agentId })
    expect(revised.plan).toMatchObject({ agentId: planner.id, locale: 'en-US', version: 2, summary: 'more detail' })
    settings.locale = 'zh-CN'
    service.action(id, 'approvePlan')
    const denied = await request()
    expect(service.broker.respond(denied.id, false).status).toBe('DENIED')
    expect(() => service.broker.respond(denied.id, true)).toThrow('permission.notFound')
    const failed = await wait(id, 'ACCEPT_WAITING')
    expect(failed.attempts).toMatchObject([
      { kind: 'EXECUTE', agentId: input.agentId }, { kind: 'VERIFY', agentId: verifier.id },
    ])
    expect(db.prepare('SELECT DISTINCT agent_id FROM usage_records WHERE attempt_id IS NULL').all())
      .toEqual([{ agent_id: planner.id }])
    expect(db.prepare('SELECT agent_id FROM usage_records WHERE attempt_id=?').get(failed.attempts[1].id))
      .toMatchObject({ agent_id: verifier.id })
    expect(failed.report).toMatchObject({ overall: 'FAIL', locale: 'en-US' })
    expect(failed.attempts.every(a => a.locale === 'en-US')).toBe(true)
    expect(existsSync(join(path, 'e2e-note.txt'))).toBe(false)
    expect(() => service.action(id, 'rejectAcceptance', '')).toThrow('demand.denyReasonRequired')
    service.action(id, 'rejectAcceptance', '再试')
    expect((await wait(id, 'PLAN_REVIEW')).plan).toMatchObject({ locale: 'zh-CN', version: 3 })
    service.action(id, 'approvePlan')
    const allowed = await request()
    expect(service.broker.respond(allowed.id, true).status).toBe('ALLOWED')
    const ready = await wait(id, 'ACCEPT_WAITING')
    expect(ready.report).toMatchObject({ overall: 'PASS', locale: 'zh-CN' })
    expect(ready.diff?.patch).toContain('云海测试记录')
    expect(logs.some(p => p.lines.some(l => l.code === 'demand.log.permissionAllowed'))).toBe(true)
    expect(service.getLogs(allowed.attemptId).some(l => l.source === 'cli')).toBe(true)
    expect(service.action(id, 'accept')).toMatchObject({ status: 'SUCCESS', planRejectCount: 1, execRetryCount: 1 })
    expect(db.prepare('SELECT COUNT(*) n FROM acceptance_reports').get()).toMatchObject({ n: 2 })
    expect((await service.rollback(id)).rolledBackAt).toBeTruthy()
    expect(existsSync(join(path, 'e2e-note.txt'))).toBe(false)
  }, 45000)

  it('超时拒绝、不自动回滚、中止后调度下一条和取消排队', async () => {
    const { service, input, settings, request, wait, path } = await fixture()
    const { id } = service.create({ ...input, requirement: '[slow]' })
    await wait(id, 'PLAN_REVIEW')
    service.action(id, 'approvePlan')
    const p = await request()
    const next = service.create(input)
    const cancelled = service.create(input)
    expect(cancelled.queueAhead).toBe(1)
    service.cancelQueued(cancelled.id)
    expect(() => service.get(cancelled.id)).toThrow('demand.notFound')
    service.broker.respond(p.id, true)
    await vi.waitFor(() => expect(readFileSync(join(path, 'e2e-note.txt'), 'utf8')).toContain('云海'), { timeout: 5000 })
    expect((await service.abort(id)).status).toBe('ABORTED')
    expect(service.getDiff(id)).toMatchObject({ isGit: false, files: [{ path: 'e2e-note.txt' }] })
    await expect(service.rollback(id)).rejects.toThrow('demand.rollbackUnsupported')
    await wait(next.id, 'PLAN_REVIEW')
    settings.timeouts.permissionConfirmMs = 100
    service.action(next.id, 'approvePlan')
    const timed = await request()
    expect((await wait(next.id, 'ACCEPT_WAITING')).report?.overall).toBe('FAIL')
    expect(service.getLogs(timed.attemptId).map(l => l.code)).toContain('demand.log.permissionTimeout')
  }, 35000)

  it('执行异常同方案重试封顶、原始 stderr 隔离、格式修复只重试一次', async () => {
    const { service, input, wait, logs } = await fixture()
    const { id } = service.create({ ...input, requirement: '[fail]' })
    const { plan } = await wait(id, 'PLAN_REVIEW')
    for (let i = 1; i <= 3; i++) {
      service.action(id, i === 1 ? 'approvePlan' : 'retry')
      const failed = await wait(id, 'FAILED')
      expect(failed.demand.execRetryCount).toBe(i)
      expect(failed.plan?.id).toBe(plan?.id)
      expect(failed.attempts.at(-1)?.exitCode).toBe(7)
    }
    expect(() => service.action(id, 'retry')).toThrow('demand.retryLimit')
    expect(JSON.stringify([logs, service.get(id)])).not.toMatch(/raw-stderr-test|sk-synthetic/)
    const bad = service.create({ ...input, requirement: '[bad-plan]' })
    const failed = await wait(bad.id, 'FAILED')
    expect(failed.demand).toMatchObject({ failureCode: 'PLAN_GEN_FAILED', failureDetail: 'invalid plan' })
    expect(service.getLogs(bad.id).filter(line => line.text === 'invalid plan')).toHaveLength(2)
  }, 30000)
})

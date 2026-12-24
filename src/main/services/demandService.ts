import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type Database from 'better-sqlite3'
import type { DemandDto, DemandInput, LogOptions, PermissionDto } from '../../shared/types'
import { AgentRegistry } from './agentRegistry'
import { checkAdapter } from './agentAdapters/demandCli'
import { DemandError, initialState, transition } from './demandMachine'
import { DemandQueue } from './queue'
import { DemandStore } from './demandStore'
import { DemandRunner, type RunnerConfig } from './demandRunner'
import { PermissionBroker } from './permissionBroker'
import { isReadableDirectory } from './projectService'
import { logPath, readLogs } from './demandLog'
import { head, rollback } from './gitService'

export class DemandService {
  private store: DemandStore
  private queue: DemandQueue
  private runner: DemandRunner
  readonly broker: PermissionBroker
  private closing = false
  private rolling = new Set<string>()

  constructor(private db: Database.Database, private config: RunnerConfig & { permission: (p: PermissionDto) => void }) {
    this.store = new DemandStore(db)
    this.queue = new DemandQueue(() => config.runtime().concurrency)
    this.broker = new PermissionBroker(db, config.permission)
    this.runner = new DemandRunner(this.store, this.broker, config, d => this.context(d.projectId, d.agentId, d.projectPath))
  }

  /** 入队和真正启动前均检查，防止等待期间路径失效、Agent 被禁用或权限被撤回。 */
  private context(projectId: string, agentId?: string, expectedPath?: string) {
    const project = this.db.prepare(`SELECT name,path,default_agent_id,description,tech_stack,ignore_dirs_json
      FROM projects WHERE id=? AND deleted_at IS NULL`).get(projectId) as {
        name: string; path: string; default_agent_id: string | null; description: string; tech_stack: string; ignore_dirs_json: string
      } | undefined
    if (!project) throw new DemandError('demand.projectRequired')
    if (!isReadableDirectory(project.path) || (expectedPath && expectedPath !== project.path)) throw new DemandError('demand.pathMissing')
    const agents = new AgentRegistry(this.db).list()
    const agent = agentId ? agents.find(a => a.id === agentId)
      : agents.find(a => a.id === project.default_agent_id && a.enabled) ?? agents.find(a => a.isDefault)
    if (!agent?.enabled || !existsSync(agent.executablePath)) throw new DemandError('demand.agentUnavailable')
    checkAdapter(agent)
    return { project, agent, description: project.description, techStack: project.tech_stack, ignoreDirs: JSON.parse(project.ignore_dirs_json) as string[] }
  }

  list() { return this.store.list() }
  get(id: string) { return this.store.detail(id) }
  getDiff(id: string) {
    this.store.demand(id)
    return this.store.diff(id) ?? { isGit: false, patch: '', files: [] }
  }

  getLogs(id: string, options?: LogOptions) {
    // 方案没有 attempts 行，使用需求 ID 作为独立日志 ID，不接受 IPC 传入的文件路径。
    const row = this.db.prepare('SELECT demand_id FROM attempts WHERE id=?').get(id) as { demand_id: string } | undefined
    const demandId = row?.demand_id ?? this.store.demand(id).id
    return readLogs(logPath(this.config.dataDir, demandId, id), options)
  }

  create(input: DemandInput) {
    if (!input.projectId.trim()) throw new DemandError('demand.projectRequired')
    if (!input.requirement.trim()) throw new DemandError('demand.requirementRequired')
    const { project, agent } = this.context(input.projectId, input.agentId)
    const title = Array.from(input.requirement.trim().split(/[\r\n]/)[0]).slice(0, 60).join('')
    const id = randomUUID()
    const state = initialState()
    const now = new Date().toISOString()
    this.db.prepare(`INSERT INTO demands(id,project_id,project_name,project_path,agent_id,agent_name,title,requirement,
      status,stage,ui_locale,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, input.projectId, project.name, project.path, agent.id, agent.name, title, input.requirement,
        state.status, state.stage, this.config.locale(), now, now)
    return this.schedule(id)
  }

  action(id: string, event: 'approvePlan' | 'rejectPlan' | 'accept' | 'rejectAcceptance' | 'retry', reason = '') {
    if (this.rolling.has(id)) throw new DemandError('demand.invalidState')
    const d = this.store.demand(id)
    if (event === 'rejectPlan' && !reason.trim()) throw new DemandError('demand.rejectReasonRequired')
    if (event === 'rejectAcceptance' && !reason.trim()) throw new DemandError('demand.denyReasonRequired')
    const next = transition(d, event)
    if (next.status === 'PENDING') {
      if (event === 'retry' && !d.currentPlanId) throw new DemandError('demand.invalidState')
      this.context(d.projectId, d.agentId, d.projectPath)
    }
    this.db.transaction(() => {
      if (event === 'rejectPlan' || event === 'rejectAcceptance') {
        this.db.prepare('UPDATE plans SET reject_reason=? WHERE id=?').run(reason, d.currentPlanId)
      }
      this.store.move(id, event)
    })()
    return this.schedule(id)
  }

  async abort(id: string) {
    transition(this.store.demand(id), 'abort')
    await this.runner.abort(id)
    return this.store.demand(id)
  }

  cancelQueued(id: string) {
    transition(this.store.demand(id), 'cancelQueued')
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM usage_records WHERE demand_id=?').run(id)
      this.db.prepare('DELETE FROM demands WHERE id=?').run(id)
    })()
    this.dispatch()
    return { id }
  }

  private schedule(id: string) {
    const d = this.store.demand(id)
    this.config.updated(d)
    if (d.stage === 'PLANNING') {
      // 缺少 currentPlanId 的排队任务是只读规划，恢复时绝不能直接执行。
      this.store.move(id, 'waitPlan')
    }
    if (d.status === 'PENDING') {
      const log = this.runner.log(id)
      log.app('queued')
      log.flush()
      this.dispatch()
    }
    return this.store.demand(id)
  }

  private dispatch() {
    if (this.closing) return
    this.queue.dispatch(this.list().reverse(), d => {
      this.db.transaction(() => this.store.move(d.id, d.currentPlanId ? 'start' : 'startPlan'))()
      void this.runner.run(this.store.demand(d.id)).catch(() => {
        const current = this.store.demand(d.id)
        if (current.stage === 'PLANNING' || current.stage === 'EXECUTING' || current.stage === 'VERIFYING') {
          this.store.move(d.id, current.stage === 'PLANNING' ? 'planFailed' : 'failed')
          this.config.updated(this.store.demand(d.id))
        }
      }).finally(() => { this.queue.release(d.projectPath); this.dispatch() })
    })
    for (const d of this.list()) if (d.stage === 'QUEUED') this.config.updated(d)
  }

  async rollback(id: string) {
    const d = this.store.demand(id)
    const exec = this.store.lastExecution(id)
    const diff = this.store.diff(id)
    if (!exec?.ref || !diff?.isGit) throw new DemandError('demand.rollbackUnsupported')
    if (!exec.patch || !diff.files.length || d.rolledBackAt || !['DONE', 'ACCEPT_WAITING'].includes(d.stage ?? '')
      || !this.queue.acquire(d.projectPath)) throw new DemandError('demand.invalidState')
    this.rolling.add(id)
    try {
      const after = readFileSync(exec.patch + '.ref', 'utf8')
      if (await head(d.projectPath) !== exec.head) throw new DemandError('demand.rollbackFailed')
      await rollback(d.projectPath, diff.files, exec.ref, after)
      const now = new Date().toISOString()
      this.db.transaction(() => {
        this.db.prepare('UPDATE attempts SET rollback_status=? WHERE id=?').run('SUCCEEDED', exec.id)
        this.db.prepare('UPDATE demands SET rolled_back_at=?, updated_at=? WHERE id=?').run(now, now, id)
      })()
      this.runner.log(id, exec.id).app('rollbackDone')
      const updated = this.store.demand(id)
      this.config.updated(updated)
      return updated
    } catch { throw new DemandError('demand.rollbackFailed') }
    finally { this.rolling.delete(id); this.queue.release(d.projectPath); this.dispatch() }
  }

  recover() {
    this.db.transaction(() => {
      this.db.prepare("UPDATE permission_requests SET status='DENIED', responded_at=? WHERE status='PENDING'").run(new Date().toISOString())
      for (const row of this.db.prepare("SELECT id FROM attempts WHERE status='RUNNING'").all() as { id: string }[]) {
        this.store.finishAttempt(row.id, undefined, 'APP_CRASH', null)
      }
      for (const d of this.list()) {
        if (d.status === 'RUNNING' || d.stage === 'PLANNING' || d.stage === 'VERIFYING') this.store.move(d.id, 'crash')
      }
    })()
    this.dispatch()
  }

  shutdown() {
    this.closing = true
    return this.runner.shutdown()
  }
}

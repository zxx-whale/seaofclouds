import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type Database from 'better-sqlite3'
import type { AgentDto, DemandDto, DemandInput, LogOptions, PermissionDto, PlanDto } from '../../shared/types'
import { hasRole, pickPlanner, pickVerifier } from '../../shared/agentRoles'
import { estimateTokens } from '../../shared/tokens'
import type { DemandPhase } from './prompts'
import { AgentRegistry, isExecutable } from './agentRegistry'
import { checkAdapter } from './agentAdapters/demandCli'
import { DemandError, initialState, transition } from './demandMachine'
import { DemandQueue } from './queue'
import { DemandStore } from './demandStore'
import { DemandRunner, type RunnerConfig } from './demandRunner'
import { PermissionBroker } from './permissionBroker'
import { isReadableDirectory } from './projectService'
import { logPath, readLogs } from './demandLog'
import { head, rollback } from './gitService'

function checkAgent(agent: AgentDto) {
  if (!agent.enabled || !isExecutable(agent.executablePath)) throw new DemandError('demand.agentUnavailable')
  checkAdapter(agent)
}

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
    this.runner = new DemandRunner(this.store, this.broker, config, (d, phase, plan) => this.context(d, phase, plan))
  }

  /** 入队和真正启动前均检查，防止等待期间路径失效、Agent 被禁用或权限被撤回。 */
  private context(d: { projectId: string; agentId?: string; projectPath?: string }, phase: DemandPhase, plan?: PlanDto | null) {
    const { projectId, agentId, projectPath: expectedPath } = d
    const project = this.db.prepare(`SELECT name,path,default_agent_id,description,tech_stack,ignore_dirs_json
      FROM projects WHERE id=? AND deleted_at IS NULL`).get(projectId) as {
        name: string; path: string; default_agent_id: string | null; description: string; tech_stack: string; ignore_dirs_json: string
      } | undefined
    if (!project) throw new DemandError('demand.projectRequired')
    if (!isReadableDirectory(project.path) || (expectedPath && expectedPath !== project.path)) throw new DemandError('demand.pathMissing')
    const agents = new AgentRegistry(this.db).list()
    // shortcut: deploy role is display/config only until automated dispatch exists
    const preferred = agents.find(a => a.enabled && a.id === project.default_agent_id)
      ?? agents.find(a => a.enabled && a.isDefault)
    const executor = agentId !== undefined ? agents.find(a => a.id === agentId)
      : preferred && hasRole(preferred, 'execute') ? preferred : agents.find(a => a.enabled && hasRole(a, 'execute'))
    if (agentId !== undefined && !executor?.enabled) throw new DemandError('demand.agentUnavailable')
    if (!executor || !hasRole(executor, 'execute')) throw new DemandError('demand.roleMissing', { role: 'execute' })
    checkAgent(executor)
    const planner = pickPlanner(agents, executor.id)
    if (!planner) throw new DemandError('demand.roleMissing', { role: 'decide' })
    // 审批期间角色可能变化，验收必须排除实际制定这版方案的 Agent。
    const plannerId = phase === 'plan' ? planner.id : plan?.agentId ?? planner.id
    const verifier = pickVerifier(agents, [executor.id, plannerId])
    if (!verifier) throw new DemandError('demand.roleMissing', { role: 'verify' })
    const agent = phase === 'plan' ? planner : phase === 'execute' ? executor : verifier
    if (agent !== executor) checkAgent(agent)
    return { project, executor, agent, description: project.description, techStack: project.tech_stack, ignoreDirs: JSON.parse(project.ignore_dirs_json) as string[] }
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
    const { project, executor } = this.context(input, 'plan')
    const difficulty = input.difficulty ?? 'medium'
    const title = Array.from(input.requirement.trim().split(/[\r\n]/)[0]).slice(0, 60).join('')
    const id = randomUUID()
    const state = initialState()
    const now = new Date().toISOString()
    this.db.prepare(`INSERT INTO demands(id,project_id,project_name,project_path,agent_id,agent_name,title,requirement,
      difficulty,estimated_tokens,status,stage,ui_locale,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, input.projectId, project.name, project.path, executor.id, executor.name, title, input.requirement,
        difficulty, estimateTokens(difficulty, input.requirement),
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
      if (event === 'retry' && !d.currentPlanId && d.failureCode !== 'demand.roleMissing') throw new DemandError('demand.invalidState')
      if (next.stage === 'PLANNING' || !d.currentPlanId) this.context(d, 'plan')
      else this.context(d, 'execute', this.store.latestPlan(id))
    }
    this.db.transaction(() => {
      if (event === 'rejectPlan' || event === 'rejectAcceptance') {
        this.db.prepare('UPDATE plans SET reject_reason=? WHERE id=?').run(reason, d.currentPlanId)
      }
      this.store.move(id, event)
    })()
    return this.schedule(id, d)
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

  private schedule(id: string, previous: DemandDto | null = null) {
    const d = this.store.demand(id)
    this.config.updated(d, previous)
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
          this.config.updated(this.store.demand(d.id), current)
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
      this.config.updated(updated, d)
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

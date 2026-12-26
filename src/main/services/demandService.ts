import { randomUUID } from 'node:crypto'
import { accessSync, constants, statSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep, join } from 'node:path'
import type Database from 'better-sqlite3'
import type { AgentDto, DemandAttachmentData, DemandDto, DemandImageInput, DemandInput, LogOptions, PermissionDto, PlanDto } from '../../shared/types'
import { hasRole, pickDefaultExecutor, pickPlanner, pickVerifier } from '../../shared/agentRoles'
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

const imageTypes = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
} as const
const maxImageBytes = 8 * 1024 * 1024
const maxTotalImageBytes = 24 * 1024 * 1024

type PreparedImage = { name: string; mime: keyof typeof imageTypes; extension: string; data: Buffer }

function invalidImage(): never { throw new DemandError('demand.invalidImage') }

/** 在任何文件写入前完成图片数量、MIME、Base64 与体积校验。 */
function prepareImages(images: DemandImageInput[] | undefined): PreparedImage[] {
  if (images === undefined) return []
  if (!Array.isArray(images) || images.length > 4) invalidImage()
  let total = 0
  return images.map((image, index) => {
    if (!image || !Object.prototype.hasOwnProperty.call(imageTypes, image.mime) || typeof image.dataBase64 !== 'string') invalidImage()
    const encoded = image.dataBase64
    const maxEncodedLength = 4 * Math.ceil(maxImageBytes / 3)
    if (!encoded || encoded.length > maxEncodedLength
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) invalidImage()
    const data = Buffer.from(encoded, 'base64')
    if (!data.length || data.length > maxImageBytes || data.toString('base64') !== encoded) invalidImage()
    total += data.length
    if (total > maxTotalImageBytes) invalidImage()
    const name = basename((typeof image.name === 'string' ? image.name : '').replace(/\\/g, '/'))
      .replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255)
    const extension = imageTypes[image.mime as keyof typeof imageTypes]
    return { name: name || `screenshot-${index + 1}.${extension}`, mime: image.mime as keyof typeof imageTypes, extension, data }
  })
}

/** 只允许附件目录下的一层需求目录中的普通文件，拒绝符号链接和路径越界。 */
function safeAttachmentPath(dataDir: string, candidate: string): string | null {
  if (typeof candidate !== 'string' || !candidate) return null
  const root = resolve(dataDir, 'attachments')
  const target = resolve(candidate)
  const relativeFile = relative(root, target)
  if (!relativeFile || relativeFile.startsWith('..') || isAbsolute(relativeFile)) return null
  const folder = dirname(target)
  const relativeFolder = relative(root, folder)
  if (!relativeFolder || relativeFolder.startsWith('..') || isAbsolute(relativeFolder) || relativeFolder.includes(sep)) return null
  try {
    const rootStat = lstatSync(root)
    const folderStat = lstatSync(folder)
    const fileStat = lstatSync(target)
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory() || folderStat.isSymbolicLink() || !folderStat.isDirectory()
      || fileStat.isSymbolicLink() || !fileStat.isFile() || fileStat.size > maxImageBytes) return null
    return target
  } catch { return null }
}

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
  private context(d: { id?: string; projectId: string; agentId?: string; projectPath?: string; outputDir?: string }, phase: DemandPhase, plan?: PlanDto | null) {
    const { id, projectId, agentId, projectPath: expectedPath } = d
    const project = this.db.prepare(`SELECT name,path,default_agent_id,description,tech_stack,ignore_dirs_json
      FROM projects WHERE id=? AND deleted_at IS NULL`).get(projectId) as {
        name: string; path: string; default_agent_id: string | null; description: string; tech_stack: string; ignore_dirs_json: string
      } | undefined
    if (!project) throw new DemandError('demand.projectRequired')
    if (!isReadableDirectory(project.path) || (expectedPath && expectedPath !== project.path)) throw new DemandError('demand.pathMissing')
    const outputDir = d.outputDir?.trim() || project.path
    // 产物可写到用户选定的项目外目录，但必须是已存在的绝对目录。
    try {
      if (!isAbsolute(outputDir) || !statSync(outputDir).isDirectory()) throw new Error()
      accessSync(outputDir, constants.W_OK)
    } catch { throw new DemandError('demand.invalidOutputDir') }
    const agents = new AgentRegistry(this.db).list()
    const executor = agentId !== undefined ? agents.find(a => a.id === agentId)
      : pickDefaultExecutor(agents, project.default_agent_id)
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
    return { project, executor, agent, outputDir, description: project.description, techStack: project.tech_stack,
      ignoreDirs: JSON.parse(project.ignore_dirs_json) as string[], images: id ? this.imagePaths(id) : [] }
  }

  list() { return this.store.list() }
  get(id: string) { return this.store.detail(id) }
  getAttachment(id: string): DemandAttachmentData {
    const row = this.db.prepare('SELECT name,mime,size,path FROM demand_attachments WHERE id=?').get(id) as
      { name: string; mime: string; size: number; path: string } | undefined
    if (!row || !Object.prototype.hasOwnProperty.call(imageTypes, row.mime) || row.size < 1 || row.size > maxImageBytes) {
      throw new DemandError('demand.attachmentNotFound')
    }
    const path = safeAttachmentPath(this.config.dataDir, row.path)
    if (!path) throw new DemandError('demand.attachmentNotFound')
    try {
      const data = readFileSync(path)
      if (data.length !== row.size) throw new Error()
      return { dataUrl: `data:${row.mime};base64,${data.toString('base64')}`, name: row.name, mime: row.mime }
    } catch { throw new DemandError('demand.attachmentNotFound') }
  }

  private imagePaths(demandId: string): string[] {
    const rows = this.db.prepare('SELECT path FROM demand_attachments WHERE demand_id=? ORDER BY created_at,rowid')
      .all(demandId) as { path: string }[]
    return rows.map(row => {
      const path = safeAttachmentPath(this.config.dataDir, row.path)
      if (!path) throw new DemandError('demand.attachmentNotFound')
      return path
    })
  }
  getDiff(id: string) {
    this.store.demand(id)
    return this.store.diff(id) ?? { isGit: false, patch: '', files: [] }
  }

  getLogs(id: string, options?: LogOptions) {
    // 方案没有 attempts 行，使用需求 ID 作为独立日志 ID，不接受 IPC 传入的文件路径。
    const row = this.db.prepare('SELECT demand_id FROM attempts WHERE id=?').get(id) as { demand_id: string } | undefined
    const demandId = row?.demand_id ?? this.store.demand(id).id
    const cacheDir = typeof this.config.cacheDir === 'function' ? this.config.cacheDir() : this.config.cacheDir ?? join(this.config.dataDir, 'cache')
    return readLogs(logPath(cacheDir, demandId, id), options)
  }

  create(input: DemandInput) {
    if (!input.projectId.trim()) throw new DemandError('demand.projectRequired')
    if (!input.requirement.trim()) throw new DemandError('demand.requirementRequired')
    const images = prepareImages(input.images)
    const { project, executor, outputDir } = this.context(input, 'plan')
    const difficulty = input.difficulty ?? 'medium'
    const title = Array.from(input.requirement.trim().split(/[\r\n]/)[0]).slice(0, 60).join('')
    const id = randomUUID()
    const state = initialState()
    const now = new Date().toISOString()
    const written: string[] = []
    let demandDir: string | undefined
    try {
      this.db.transaction(() => {
        this.db.prepare(`INSERT INTO demands(id,project_id,project_name,project_path,agent_id,agent_name,title,requirement,
          difficulty,estimated_tokens,status,stage,ui_locale,created_at,updated_at,output_dir) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, input.projectId, project.name, project.path, executor.id, executor.name, title, input.requirement,
            difficulty, estimateTokens(difficulty, input.requirement), state.status, state.stage, this.config.locale(), now, now, outputDir || project.path)
        if (!images.length) return

        const attachmentRoot = resolve(this.config.dataDir, 'attachments')
        mkdirSync(attachmentRoot, { recursive: true, mode: 0o700 })
        const rootStat = lstatSync(attachmentRoot)
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('Invalid attachment directory')
        demandDir = join(attachmentRoot, id)
        mkdirSync(demandDir, { mode: 0o700 })
        const folderStat = lstatSync(demandDir)
        if (folderStat.isSymbolicLink() || !folderStat.isDirectory()) throw new Error('Invalid attachment directory')

        const insert = this.db.prepare(`INSERT INTO demand_attachments(id,demand_id,name,mime,size,path,created_at)
          VALUES(?,?,?,?,?,?,?)`)
        images.forEach((image, index) => {
          const attachmentId = randomUUID()
          const path = join(demandDir!, attachmentId + '.' + image.extension)
          const file = openSync(path, 'wx', 0o600)
          written.push(path)
          try { writeFileSync(file, image.data) } finally { closeSync(file) }
          insert.run(attachmentId, id, image.name || `screenshot-${index + 1}.${image.extension}`,
            image.mime, image.data.length, path, now)
        })
      })()
    } catch (error) {
      for (const path of written) { try { unlinkSync(path) } catch { /* 清理失败不覆盖原始失败 */ } }
      if (demandDir) { try { rmdirSync(demandDir) } catch { /* 仅移除已空的本次需求目录 */ } }
      throw error
    }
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

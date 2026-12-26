import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentDto, AppConfig, DemandDto, DemandLog, LogLevel, OutputLocale, PlanDto } from '../../shared/types'
import { runCli, type CliResult } from './agentAdapters/demandCli'
import { AttemptLog, logPath, redact } from './demandLog'
import { DemandError } from './demandMachine'
import { DemandStore } from './demandStore'
import * as git from './gitService'
import { PermissionBroker } from './permissionBroker'
import { parsePlan } from './planParser'
import { parseReport } from './reportParser'
import { buildPrompt, type DemandPhase, type PromptContext } from './prompts'

export interface RunnerConfig {
  dataDir: string
  cacheDir?: string | (() => string)
  hook: string
  fake: string
  locale: () => OutputLocale
  runtime: () => { concurrency: number; logLevel?: LogLevel; timeouts: NonNullable<AppConfig['timeouts']> }
  log: (payload: DemandLog) => void
  updated: (d: DemandDto, previous?: DemandDto | null) => void
}
type Context = { outputDir: string; agent: AgentDto; description: string; techStack: string; ignoreDirs: string[]; images: string[] }
type Job = { controller: AbortController; attempt?: string; finished: Promise<void> }
type Stage = { result?: CliResult; detail: string | null; log: AttemptLog; controller: AbortController }

export class DemandRunner {
  private active = new Map<string, Job>()
  private closing = false

  constructor(private store: DemandStore, readonly broker: PermissionBroker, private config: RunnerConfig,
    private context: (d: DemandDto, phase: DemandPhase, plan: PlanDto | null) => Context) {}

  log(id: string, attempt = id) {
    const cacheDir = typeof this.config.cacheDir === 'function' ? this.config.cacheDir() : this.config.cacheDir ?? join(this.config.dataDir, 'cache')
    return new AttemptLog(logPath(cacheDir, id, attempt), attempt, this.config.log,
      () => this.config.runtime().logLevel ?? 'info')
  }

  run(d: DemandDto) {
    const job: Job = { controller: new AbortController(), finished: Promise.resolve() }
    this.active.set(d.id, job)
    job.finished = this.process(d, job).finally(() => { this.active.delete(d.id) })
    return job.finished
  }

  async abort(id: string) {
    const job = this.active.get(id)
    if (!job || job.controller.signal.aborted) throw new DemandError('demand.invalidState')
    job.controller.abort('ABORTED')
    if (job.attempt) this.broker.close(job.attempt)
    await job.finished
  }

  async shutdown() {
    this.closing = true
    this.broker.shutdown()
    for (const job of this.active.values()) job.controller.abort('APP_CRASH')
    await Promise.allSettled(Array.from(this.active.values(), job => job.finished))
  }

  /** 方案独立占用槽位；执行结束马上转入同项目验收，期间没有等待用户的空档。 */
  private async process(d: DemandDto, job: Job) {
    const plan = this.store.latestPlan(d.id)
    if (d.stage === 'PLANNING') {
      await this.stage(d, job, 'plan', plan)
    } else if (plan && plan.id === d.currentPlanId) {
      await this.stage(d, job, 'execute', plan)
      const next = this.store.demand(d.id)
      if (!this.closing && next.stage === 'VERIFYING') {
        job.controller = new AbortController()
        await this.stage(next, job, 'verify', plan)
      }
    } else throw new DemandError('demand.invalidState')
  }

  private async stage(d: DemandDto, job: Job, phase: DemandPhase, plan: PlanDto | null) {
    const { store, config } = this
    const timeouts = config.runtime().timeouts
    const ms = phase === 'plan' ? timeouts.planMs ?? 600000 :
      phase === 'execute' ? timeouts.executeMs ?? 3600000 : timeouts.verifyMs ?? 900000
    const attempt = phase === 'plan' ? undefined : randomUUID()
    job.attempt = undefined
    const log = this.log(d.id, attempt)
    const locale = phase === 'plan' ? config.locale() : plan!.locale
    const { controller } = job
    const stage: Stage = { log, controller, detail: null }
    const timer = setTimeout(() => {
      controller.abort('TIMEOUT')
      if (attempt) this.broker.close(attempt)
    }, ms)
    try {
      const { agent, description, techStack, ignoreDirs, images, outputDir } = this.context(d, phase, plan)
      if (attempt) {
        store.startAttempt(plan!, agent.id, phase === 'execute' ? 'EXECUTE' : 'VERIFY', attempt, log.path)
        job.attempt = attempt
      }
      config.updated(d)
      log.app(`${phase}Started`)
      const context: PromptContext = { outputDir, description, techStack, ignoreDirs, images: images.length ? images : undefined,
        requirement: d.requirement, plan: plan ?? undefined,
        feedback: phase === 'plan' ? plan?.rejectReason : undefined }
      const invoke = async (bridge?: Record<string, string>) => {
        const result = await runCli({ ...config, agent, phase, cwd: d.projectPath, bridge, log,
          signal: controller.signal, prompt: buildPrompt(phase, locale, context) })
        stage.result = result
        store.usage(d.id, agent.id, attempt ?? null, result.usage)
        controller.signal.throwIfAborted()
        if (result.failed) {
          stage.detail = 'CLI_EXIT_' + (result.exitCode ?? 'SIGNAL')
          throw new Error()
        }
        return result.text
      }
      if (phase === 'execute') {
        await this.execute(d, stage, ignoreDirs, invoke)
        controller.signal.throwIfAborted()
        store.db.transaction(() => {
          store.finishAttempt(attempt!, stage.result, null, null)
          store.move(d.id, 'executed')
        })()
        log.app('executeFinished')
      } else {
        // 整个阶段共用一次超时预算，只有格式校验失败才重试一次。
        for (let n = 0; n < 2; n++) {
          const raw = await invoke()
          let save: () => void
          try {
            if (phase === 'plan') {
              const parsed = parsePlan(raw)
              save = () => store.savePlan(d, agent.id, locale, parsed)
            } else {
              const report = parseReport(raw, plan!.acceptance)
              save = () => store.saveReport(plan!, attempt!, report)
            }
          } catch {
            if (n === 0) { context.invalidOutput = raw || 'INVALID_JSON'; continue }
            stage.detail = raw || 'INVALID_JSON'
            throw new Error()
          }
          store.db.transaction(() => {
            if (attempt) store.finishAttempt(attempt, stage.result, null, null)
            save()
          })()
          log.app(`${phase}Ready`)
          break
        }
      }
    } catch (error) {
      const reason = controller.signal.reason
      const role = error instanceof DemandError && error.code === 'demand.roleMissing' ? error.params?.role : undefined
      const event = reason === 'ABORTED' ? 'abort' : reason === 'TIMEOUT' ? 'timeout' : reason === 'APP_CRASH' ? 'crash'
        : role ? 'roleMissing' : phase === 'plan' ? 'planFailed' : 'failed'
      const detail = role ? String(role) : stage.detail ?? (error instanceof DemandError ? error.code : null)
      store.db.transaction(() => {
        store.move(d.id, event, detail)
        if (job.attempt) store.finishAttempt(job.attempt, stage.result, reason ?? store.demand(d.id).failureCode, detail)
      })()
      if (attempt) log.app(event === 'abort' ? 'aborted' : 'executeFailed', 'error')
    } finally {
      clearTimeout(timer)
      log.flush()
      config.updated(store.demand(d.id), d)
    }
  }

  /** 即使 CLI 失败或被中止，也要在释放项目锁之前收集已发生的改动。 */
  private async execute(d: DemandDto, stage: Stage, ignoreDirs: string[], invoke: (env: Record<string, string>) => Promise<string>) {
    const { store, config } = this
    const path = d.projectPath
    const { log, controller } = stage
    const attempt = log.attemptId
    const before = await git.baseline(path)
    const scan = before.ref ? null : await git.scanFiles(path, ignoreDirs)
    store.db.prepare('UPDATE attempts SET git_branch_before=?,git_head_before=?,baseline_ref=? WHERE id=?')
      .run(before.branch, before.head, before.ref, attempt)
    if (!before.ref) log.app('rollbackUnsupported', 'warn')
    controller.signal.throwIfAborted()
    try {
      const bridge = await this.broker.open(d, log, config.runtime().timeouts.permissionConfirmMs)
      await invoke(bridge)
    } finally {
      this.broker.close(attempt)
      if (before.ref) {
        const { files, after } = await git.collectChanges(path, before.ref)
        const dir = join(config.dataDir, 'diffs')
        mkdirSync(dir, { recursive: true })
        const patch = join(dir, attempt + '.patch')
        const branch = await git.detectGitBranch(path)
        const head = await git.head(path)
        writeFileSync(patch + '.ref', after, { mode: 0o600 })
        store.db.transaction(() => {
          store.saveFiles(d.id, attempt, files)
          store.db.prepare('UPDATE attempts SET diff_path=?,git_branch_after=?,git_head_after=? WHERE id=?')
            .run(patch, branch, head, attempt)
        })()
        writeFileSync(patch, redact(await git.diffText(path, before.ref, after)), { mode: 0o600 })
      } else {
        const files = git.compareFiles(scan!, await git.scanFiles(path, ignoreDirs))
        store.db.transaction(() => store.saveFiles(d.id, attempt, files))()
      }
    }
  }
}

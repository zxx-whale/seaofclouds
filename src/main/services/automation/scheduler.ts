import { join } from 'node:path'
import type Database from 'better-sqlite3'
import type { JobRunTrigger, ScheduledJobDto, ScheduledJobInput } from '../../../shared/types'
import { scheduledJobInputSchema } from '../../../shared/schemas'
import { buildDocPrompt } from '../prompts'
import { cronExprForRule, nextRunAfter } from './cron'
import { AutomationError, checkOutputDir, docContext, failure, runDocument, type AutomationConfig } from './docRunner'
import { AutomationStore } from './store'

export class AutomationScheduler {
  private store: AutomationStore
  private timer?: NodeJS.Timeout
  private paused = false
  private pending = new Map<string, string>()
  private queued = new Set<string>()
  private active = new Map<string, Promise<void>>()
  private controller = new AbortController()

  constructor(db: Database.Database, private config: AutomationConfig & { statusChanged: () => void }) {
    this.store = new AutomationStore(db)
  }

  private now() { return this.config.now?.() ?? new Date() }

  start(now = this.now()) {
    if (this.timer) return
    this.controller = new AbortController()
    this.store.recoverJobs(now)
    this.pending.clear()
    this.queued.clear()
    for (const job of this.store.jobs().sort((a, b) => (a.nextRunAt ?? '').localeCompare(b.nextRunAt ?? ''))) {
      if (!job.enabled) continue
      if (!job.nextRunAt) this.advance(job, now)
      else if (Date.parse(job.nextRunAt) < +now - 60000) this.pending.set(job.id, job.name)
    }
    this.config.emit({ scope: 'jobs' })
    this.config.emit({ scope: 'jobRuns' })
    this.config.emit({ scope: 'missed' })
    this.timer = setInterval(() => this.tick(), 5000)
  }

  async stop() {
    clearInterval(this.timer)
    this.timer = undefined
    this.controller.abort()
    await Promise.allSettled(this.active.values())
  }

  isPaused() { return this.paused }
  getActiveJobIds() { return [...this.active.keys()] }
  getStatus() { return { pausedAll: this.paused, activeJobIds: this.getActiveJobIds() } }

  setPaused(paused: boolean, persistTray = true) {
    if (this.paused && !paused) {
      const now = this.now()
      for (const job of this.due(now)) this.advance(job, now)
      this.config.emit({ scope: 'jobs' })
    }
    this.paused = paused
    if (persistTray) this.config.statusChanged()
    this.config.emit({ scope: 'status' })
    return this.getStatus()
  }

  listJobs() { return this.store.jobs().map(job => ({ ...job, running: this.active.has(job.id) })) }
  getJobRuns(id: string) { return this.store.jobRuns(id) }

  private changed(jobId: string) {
    this.queued.delete(jobId)
    if (this.pending.delete(jobId)) this.config.emit({ scope: 'missed' })
    this.config.emit({ scope: 'jobs', jobId })
  }

  saveJob(input: ScheduledJobInput) {
    const parsed = scheduledJobInputSchema.safeParse(input)
    if (!parsed.success) {
      const ruleOnly = parsed.error.issues.every(issue => issue.path[0] === 'rule')
      throw new AutomationError(ruleOnly ? 'automation.invalidRule' : 'automation.invalidInput')
    }
    const data = parsed.data
    const cron = cronExprForRule(data.rule)
    docContext(this.store.db, data)
    checkOutputDir(data.outputDir)
    const now = this.now()
    const job = this.store.saveJob(data, cron, nextRunAfter(cron, now), this.config.locale(), now.toISOString())
    this.changed(job.id)
    return job
  }

  setJobEnabled(id: string, enabled: boolean) {
    const job = this.store.job(id)
    const now = this.now()
    this.store.db.prepare('UPDATE scheduled_jobs SET enabled=?,updated_at=?,next_run_at=? WHERE id=?')
      .run(Number(enabled), now.toISOString(), nextRunAfter(job.cronExpr, now), id)
    this.changed(id)
    return this.store.job(id)
  }

  removeJob(id: string) {
    // shortcut: 删除时让在途只读 CLI 自然结束，若引入长任务再提供取消操作。
    const result = this.store.removeJob(id)
    this.changed(id)
    this.config.emit({ scope: 'jobRuns', jobId: id })
    return result
  }

  private advance(job: ScheduledJobDto, now: Date) {
    this.store.setNext(job.id, nextRunAfter(job.cronExpr, now))
  }

  rescheduleJob(id: string) {
    this.advance(this.store.job(id), this.now())
    this.changed(id)
  }

  private due(now: Date) {
    // 尚未由用户决定的错过任务不能被正常 tick 提前消费。
    return this.store.due(now).filter(job => !this.pending.has(job.id) && !this.queued.has(job.id))
  }

  tick(now = this.now()) {
    if (this.paused || this.controller.signal.aborted) return
    for (const job of this.due(now)) {
      this.advance(job, now)
      void this.runJob(job, 'SCHEDULE', now)
    }
  }

  getMissed() {
    return { count: this.pending.size, jobs: Array.from(this.pending, ([id, name]) => ({ id, name })) }
  }

  async resolveMissed(run: boolean) {
    const ids = [...this.pending.keys()]
    for (const id of ids) this.queued.add(id)
    this.pending.clear()
    this.config.emit({ scope: 'missed' })
    // 轮到该任务时才推进时间，中途退出不会丢失尚未执行的补跑。
    for (const id of ids) {
      if (this.controller.signal.aborted) break
      if (!this.queued.delete(id)) continue
      const current = this.store.jobs(id)[0]
      if (!current?.enabled) continue
      const now = this.now()
      this.advance(current, now)
      await this.runJob(current, 'MISSED', now, !run)
    }
    return { resolved: true as const }
  }

  private report(jobId: string, runId: string) {
    this.config.emit({ scope: 'jobRuns', jobId, runId })
    this.config.emit({ scope: 'jobs', jobId })
    this.config.emit({ scope: 'status' })
  }

  private runJob(job: ScheduledJobDto, trigger: JobRunTrigger, start: Date, decline = false) {
    const skip = decline ? 'declined' : this.active.has(job.id) ? 'busy' : undefined
    const id = this.store.insertJobRun(job, trigger, start.toISOString(), skip)
    if (skip) {
      this.report(job.id, id)
      return
    }
    const task = this.execute(job, id, start).catch(() => {
      console.error('[automation] Failed to persist job result')
    }).finally(() => {
      this.active.delete(job.id)
      this.report(job.id, id)
    })
    this.active.set(job.id, task)
    this.report(job.id, id)
    return task
  }

  private async execute(job: ScheduledJobDto, id: string, start: Date) {
    const { signal } = this.controller
    const cacheDir = typeof this.config.cacheDir === 'function' ? this.config.cacheDir() : this.config.cacheDir ?? join(this.config.dataDir, 'cache')
    const logPath = join(cacheDir, 'logs', 'automation', 'jobs', id + '.ndjson')
    for (let attempt = 1; attempt <= 3; attempt++) {
      let result
      try {
        const prompt = buildDocPrompt(job.outputLocale, { requirement: job.requirement, title: job.name, attempt })
        result = await runDocument(this.config, {
          ...docContext(this.store.db, job), prompt, outputDir: job.outputDir, fileName: job.name, logPath, signal,
        })
      } catch (error) {
        if (signal.aborted) return
        if (attempt < 3) continue
        this.store.finishJob(id, start, this.now(), null, failure(error))
        return
      }
      if (signal.aborted) return
      // 状态和用量一起提交，落库异常不能触发 CLI 重试。
      this.store.db.transaction(() => {
        this.store.finishJob(id, start, this.now(), result.outputPath)
        if (result.usage) this.store.addUsage(job.agentId, result.usage)
      })()
      return
    }
  }
}

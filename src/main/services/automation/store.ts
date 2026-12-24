import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type {
  ScheduledJobDto, ScheduledJobInput, JobRunDto, JobRunTrigger, FlowTemplateDto, FlowStepRunDto,
  FlowTemplateInput, FlowRunDto, FlowRunInput, OutputLocale,
} from '../../../shared/types'
import { AutomationError } from './docRunner'
import type { CliResult } from '../agentAdapters/demandCli'
import { insertUsage } from '../usageService'

const identity = `x.id, x.project_id projectId, COALESCE(p.name,x.project_id) projectName,
  x.agent_id agentId, COALESCE(a.name,x.agent_id) agentName, x.output_dir outputDir, x.output_locale outputLocale`
const joins = `LEFT JOIN projects p ON p.id=x.project_id AND p.deleted_at IS NULL LEFT JOIN agents a ON a.id=x.agent_id`
const result = `started_at startedAt, ended_at endedAt, duration_ms durationMs, output_path outputPath,
  error_code errorCode, error_detail errorDetail, status`
const recent = 'ORDER BY started_at DESC, rowid DESC'

function required<T>(row: T | undefined) {
  if (!row) throw new AutomationError('automation.notFound')
  return row
}

export class AutomationStore {
  constructor(readonly db: Database.Database) {}

  addUsage(agentId: string, usage: CliResult['usage']) {
    insertUsage(this.db, agentId, usage)
  }

  jobs(id?: string, dueAt?: Date) {
    const filter = id ? 'WHERE x.id=?' : dueAt ? 'WHERE x.enabled=1 AND x.next_run_at<=?' : ''
    const rows = this.db.prepare(`SELECT ${identity}, x.name, x.requirement, x.rule_json rule, x.cron_expr cronExpr,
      x.enabled, x.next_run_at nextRunAt, x.created_at createdAt, x.updated_at updatedAt,
      EXISTS(SELECT 1 FROM job_runs WHERE job_id=x.id AND status='RUNNING') running
      FROM scheduled_jobs x ${joins} ${filter} ORDER BY x.created_at DESC, x.rowid DESC`)
      .all(...(id ? [id] : dueAt ? [dueAt.toISOString()] : [])) as (Omit<ScheduledJobDto, 'rule'> & { rule: string })[]
    return rows.map(row => ({ ...row, rule: JSON.parse(row.rule) as ScheduledJobDto['rule'],
      enabled: Boolean(row.enabled), running: Boolean(row.running) }))
  }

  job(id: string) { return required(this.jobs(id)[0]) }

  due(now: Date) { return this.jobs(undefined, now) }

  saveJob(input: ScheduledJobInput, cron: string, next: string | null, locale: OutputLocale, now: string) {
    const old = input.id ? this.job(input.id) : undefined
    const id = old?.id ?? randomUUID()
    this.db.prepare(`INSERT INTO scheduled_jobs
      (id,name,project_id,agent_id,requirement,rule_json,cron_expr,output_dir,output_locale,enabled,next_run_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,project_id=excluded.project_id,agent_id=excluded.agent_id,
        requirement=excluded.requirement,rule_json=excluded.rule_json,cron_expr=excluded.cron_expr,
        output_dir=excluded.output_dir,output_locale=excluded.output_locale,enabled=excluded.enabled,
        next_run_at=excluded.next_run_at,updated_at=excluded.updated_at`)
      .run(id, input.name, input.projectId, input.agentId, input.requirement, JSON.stringify(input.rule), cron,
        input.outputDir, input.outputLocale ?? old?.outputLocale ?? locale, Number(input.enabled ?? old?.enabled ?? true), next, now, now)
    return this.job(id)
  }

  setNext(id: string, next: string | null) {
    this.db.prepare('UPDATE scheduled_jobs SET next_run_at=? WHERE id=?').run(next, id)
  }

  removeJob(id: string) {
    if (!this.db.prepare('DELETE FROM scheduled_jobs WHERE id=?').run(id).changes) throw new AutomationError('automation.notFound')
    return { id }
  }

  jobRuns(id: string) {
    this.job(id)
    return this.db.prepare<[string], JobRunDto>(`SELECT id,job_id jobId,job_name jobName,trigger,${result}
      FROM job_runs WHERE job_id=? ${recent} LIMIT 30`).all(id)
  }

  insertJobRun(job: ScheduledJobDto, trigger: JobRunTrigger, now: string, skip?: 'busy' | 'declined') {
    const id = randomUUID()
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO job_runs
        (id,job_id,job_name,trigger,status,started_at,ended_at,duration_ms,error_code,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(id, job.id, job.name, trigger, skip ? 'SKIPPED' : 'RUNNING', now, skip ? now : null, skip ? 0 : null,
          skip === 'busy' ? 'automation.skipped' : null, now)
      this.db.prepare(`DELETE FROM job_runs WHERE id IN
        (SELECT id FROM job_runs WHERE job_id=? ${recent} LIMIT -1 OFFSET 30)`).run(job.id)
    })()
    return id
  }

  finishJob(id: string, start: Date, end: Date, path: string | null, error?: AutomationError) {
    this.db.prepare(`UPDATE job_runs SET status=?,ended_at=?,duration_ms=?,output_path=?,error_code=?,error_detail=? WHERE id=?`)
      .run(error ? 'FAILED' : 'SUCCESS', end.toISOString(), Math.max(0, +end - +start), path, error?.code ?? null, error?.detail ?? null, id)
  }

  recoverJobs(now: Date) {
    this.db.prepare(`UPDATE job_runs SET status='FAILED',error_code='automation.appCrash',ended_at=?,
      duration_ms=MAX(0,ROUND((julianday(?) - julianday(started_at))*86400000)) WHERE status='RUNNING'`)
      .run(now.toISOString(), now.toISOString())
  }

  templates(id?: string) {
    const rows = this.db.prepare(`SELECT ${identity}, x.name,x.description,x.steps_json steps,x.created_at createdAt,x.updated_at updatedAt
      FROM flow_templates x ${joins} ${id ? 'WHERE x.id=?' : ''} ORDER BY x.created_at DESC, x.rowid DESC`)
      .all(...(id ? [id] : [])) as (Omit<FlowTemplateDto,'steps'> & { steps: string })[]
    return rows.map(row => ({ ...row, steps: JSON.parse(row.steps) as FlowTemplateDto['steps'] }))
  }

  template(id: string) { return required(this.templates(id)[0]) }

  saveTemplate(input: FlowTemplateInput, locale: OutputLocale, now: string) {
    const old = input.id ? this.template(input.id) : undefined
    const id = old?.id ?? randomUUID()
    const remaining = new Set(old?.steps.map(step => step.id))
    const steps = input.steps.map(step => ({
      ...step, id: step.id && remaining.delete(step.id) ? step.id : randomUUID(), needConfirm: step.needConfirm ?? false,
    }))
    this.db.prepare(`INSERT INTO flow_templates
      (id,name,description,project_id,agent_id,output_dir,output_locale,steps_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,
      project_id=excluded.project_id,agent_id=excluded.agent_id,output_dir=excluded.output_dir,
      output_locale=excluded.output_locale,steps_json=excluded.steps_json,updated_at=excluded.updated_at`)
      .run(id, input.name, input.description ?? '', input.projectId, input.agentId, input.outputDir ?? '',
        input.outputLocale ?? old?.outputLocale ?? locale, JSON.stringify(steps), now, now)
    return this.template(id)
  }

  removeTemplate(id: string) {
    if (this.db.prepare("SELECT 1 FROM flow_runs WHERE template_id=? AND status IN ('RUNNING','WAITING_CONFIRM')").get(id))
      throw new AutomationError('automation.invalidState')
    if (!this.db.prepare('DELETE FROM flow_templates WHERE id=?').run(id).changes) throw new AutomationError('automation.notFound')
    return { id }
  }

  createFlow(template: FlowTemplateDto, input: FlowRunInput, now: string) {
    const id = randomUUID()
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO flow_runs
        (id,template_id,template_name,project_id,agent_id,instruction,output_dir,output_locale,status,started_at,created_at)
        VALUES (?,?,?,?,?,?,?,?,'RUNNING',?,?)`).run(id, template.id, template.name, template.projectId, template.agentId,
          input.instruction, input.outputDir, template.outputLocale, now, now)
      const insert = this.db.prepare(`INSERT INTO flow_step_runs
        (id,run_id,step_index,step_id,title,instruction,need_confirm,status,created_at) VALUES (?,?,?,?,?,?,?,'PENDING',?)`)
      template.steps.forEach((s, i) => insert.run(randomUUID(), id, i, s.id, s.title, s.instruction, Number(s.needConfirm), now))
    })()
    return this.flow(id)
  }

  flows(id?: string) {
    const rows = this.db.prepare(`SELECT ${identity},x.template_id templateId,x.template_name templateName,
      x.instruction,x.current_step_index currentStepIndex,${result} FROM flow_runs x ${joins}
      ${id ? 'WHERE x.id=?' : ''} ORDER BY x.started_at DESC, x.rowid DESC LIMIT 20`)
      .all(...(id ? [id] : [])) as Omit<FlowRunDto,'steps'>[]
    const steps = this.db.prepare<[string], FlowStepRunDto>(`SELECT id,run_id runId,step_index stepIndex,step_id stepId,
      title,instruction,need_confirm needConfirm,confirmed,attempt,output_text outputText,${result}
      FROM flow_step_runs WHERE run_id=? ORDER BY step_index`)
    return rows.map(row => ({ ...row, steps: steps.all(row.id).map(s =>
      ({ ...s, needConfirm: Boolean(s.needConfirm), confirmed: Boolean(s.confirmed) })) }))
  }

  flow(id: string) { return required(this.flows(id)[0]) }

  saveFlow(run: FlowRunDto, changed: FlowStepRunDto[], usage?: CliResult['usage']) {
    this.db.transaction(() => {
      this.db.prepare(`UPDATE flow_runs SET status=?,current_step_index=?,output_path=?,error_code=?,error_detail=?,
        ended_at=?,duration_ms=? WHERE id=?`).run(run.status, run.currentStepIndex, run.outputPath, run.errorCode,
          run.errorDetail, run.endedAt, run.durationMs, run.id)
      const update = this.db.prepare(`UPDATE flow_step_runs SET status=?,confirmed=?,attempt=?,output_text=?,
        error_code=?,error_detail=?,started_at=?,ended_at=?,duration_ms=? WHERE id=?`)
      for (const s of changed) update.run(s.status, Number(s.confirmed), s.attempt, s.outputText, s.errorCode,
        s.errorDetail, s.startedAt, s.endedAt, s.durationMs, s.id)
      if (usage) this.addUsage(run.agentId, usage)
    })()
  }
}

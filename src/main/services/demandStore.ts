import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type Database from 'better-sqlite3'
import type { AcceptanceReportDto, AttemptDto, DemandDto, DemandDetail, DemandImageDto, DiffDto, FileChangeDto, OutputLocale, PlanDto } from '../../shared/types'
import { queueAhead } from './queue'
import { DemandError, transition, type DemandEvent } from './demandMachine'
import type { parsePlan } from './planParser'
import type { parseReport } from './reportParser'
import type { CliResult } from './agentAdapters/demandCli'
import { insertUsage } from './usageService'

const columns = `id,project_id projectId,project_name projectName,project_path projectPath,COALESCE(NULLIF(output_dir,''),project_path) outputDir,
  agent_id agentId,agent_name agentName,title,requirement,difficulty,estimated_tokens estimatedTokens,status,stage,plan_reject_count planRejectCount,
  exec_retry_count execRetryCount,failure_code failureCode,failure_detail failureDetail,
  failure_step failureStep,failed_at failedAt,current_plan_id currentPlanId,rolled_back_at rolledBackAt,
  ui_locale uiLocale,title_locale titleLocale,created_at createdAt,updated_at updatedAt,finished_at finishedAt`

export type Event = Exclude<DemandEvent, 'cancelQueued'>
export class DemandStore {
  constructor(readonly db: Database.Database) {}

  /** 批量加载附件元信息，避免列表每个需求单独发起一次查询。 */
  private withImages(rows: DemandDto[]): DemandDto[] {
    if (!rows.length) return []
    const placeholders = rows.map(() => '?').join(',')
    const attachments = this.db.prepare(`SELECT id,demand_id demandId,name,mime,size,created_at createdAt
      FROM demand_attachments WHERE demand_id IN (${placeholders}) ORDER BY created_at,rowid`)
      .all(...rows.map(row => row.id)) as (DemandImageDto & { demandId: string })[]
    const byDemand = new Map<string, DemandImageDto[]>()
    for (const attachment of attachments) {
      const { demandId, ...image } = attachment
      const images = byDemand.get(demandId) ?? []
      images.push(image)
      byDemand.set(demandId, images)
    }
    return rows.map(row => ({ ...row, images: byDemand.get(row.id) ?? [] }))
  }

  list() {
    const rows = this.db.prepare('SELECT ' + columns + ' FROM demands ORDER BY created_at,rowid').all() as DemandDto[]
    const withImages = this.withImages(rows)
    const positions = queueAhead(withImages)
    return withImages.map(d => ({ ...d, queueAhead: positions.get(d.id) ?? null })).reverse()
  }

  demand(id: string) {
    const found = this.db.prepare('SELECT ' + columns + ' FROM demands WHERE id=?').get(id) as DemandDto | undefined
    if (!found) throw new DemandError('demand.notFound')
    const row = this.withImages([found])[0]
    row.queueAhead = row.stage === 'QUEUED' ? this.list().find(d => d.id === id)!.queueAhead : null
    return row
  }

  /** 和关联的方案、尝试、报告写入共用调用方事务。 */
  move(id: string, event: Event, detail: string | null = null) {
    const d = this.demand(id)
    const s = transition(d, event)
    const now = new Date().toISOString()
    const failed = s.status === 'FAILED'
    const regenerating = s.stage === 'PLANNING' && event !== 'startPlan'
    this.db.prepare(`UPDATE demands SET status=?,stage=?,plan_reject_count=?,exec_retry_count=?,
      failure_code=?,failure_kind=?,failure_detail=?,failure_step=?,failed_at=?,finished_at=?,updated_at=?,
      current_plan_id=?,rolled_back_at=? WHERE id=?`).run(s.status, s.stage, s.planRejectCount, s.execRetryCount,
      s.failureCode, s.failureCode, failed ? detail : null, failed ? d.stage ?? d.status : null,
      failed ? now : null, s.stage === 'DONE' ? now : null, now, regenerating ? null : d.currentPlanId,
      event === 'start' ? null : d.rolledBackAt, id)
  }

  latestPlan(id: string): PlanDto | null {
    const row = this.db.prepare(`SELECT id,demand_id demandId,agent_id agentId,version,locale,reject_reason rejectReason,summary,
      content_md contentMd,steps_json steps,acceptance_json acceptance,risks_json risks,created_at createdAt
      FROM plans WHERE demand_id=? ORDER BY version DESC LIMIT 1`).get(id) as
      (Omit<PlanDto, 'steps' | 'acceptance' | 'risks'> & { steps: string; acceptance: string; risks: string }) | undefined
    return row ? { ...row, steps: JSON.parse(row.steps), acceptance: JSON.parse(row.acceptance), risks: JSON.parse(row.risks) } : null
  }

  savePlan(d: DemandDto, agentId: string, locale: OutputLocale, plan: ReturnType<typeof parsePlan>) {
    const id = randomUUID()
    const version = (this.latestPlan(d.id)?.version ?? 0) + 1
    this.db.prepare(`INSERT INTO plans(id,demand_id,agent_id,version,locale,summary,content_md,steps_json,acceptance_json,risks_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(id, d.id, agentId, version, locale, plan.summary, plan.contentMd,
      JSON.stringify(plan.steps), JSON.stringify(plan.acceptance), JSON.stringify(plan.risks), new Date().toISOString())
    this.db.prepare('UPDATE demands SET title=?,title_locale=?,current_plan_id=? WHERE id=?')
      .run(plan.title?.trim() || d.title, locale, id, d.id)
    this.move(d.id, 'planReady')
  }

  saveReport(plan: PlanDto, attempt: string, report: ReturnType<typeof parseReport>) {
    this.db.prepare(`INSERT INTO acceptance_reports(id,demand_id,attempt_id,plan_id,overall,items_json,raw_text,locale,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(), plan.demandId, attempt, plan.id, report.overall,
      JSON.stringify(report.items), report.rawText, plan.locale, new Date().toISOString())
    this.move(plan.demandId, 'verifyReady')
  }

  attempts(id: string) {
    return this.db.prepare(`SELECT id,demand_id demandId,agent_id agentId,plan_id planId,kind,attempt_no attemptNo,status,exit_code exitCode,
      error_code errorCode,error_detail errorDetail,started_at startedAt,ended_at endedAt,duration_ms durationMs,
      log_path logPath,diff_path diffPath,locale FROM attempts WHERE demand_id=? ORDER BY attempt_no`).all(id) as AttemptDto[]
  }

  startAttempt(plan: PlanDto, agentId: string, kind: AttemptDto['kind'], id: string, path: string) {
    this.db.prepare(`INSERT INTO attempts(id,demand_id,agent_id,plan_id,kind,attempt_no,status,started_at,log_path,locale)
      VALUES(?,?,?,?,?,(SELECT COALESCE(MAX(attempt_no),0)+1 FROM attempts WHERE demand_id=?),'RUNNING',?,?,?)`)
      .run(id, plan.demandId, agentId, plan.id, kind, plan.demandId, new Date().toISOString(), path, plan.locale)
  }

  finishAttempt(id: string, result: CliResult | undefined, code: string | null, detail: string | null) {
    const ended = new Date().toISOString()
    const status = code === 'ABORTED' ? 'ABORTED' : code ? 'FAILED' : 'SUCCEEDED'
    this.db.prepare(`UPDATE attempts SET status=?,exit_code=?,error_code=?,error_detail=?,ended_at=?,
      duration_ms=MAX(0,ROUND((julianday(?) - julianday(started_at))*86400000)) WHERE id=?`)
      .run(status, result?.exitCode ?? null, code, detail, ended, ended, id)
  }

  usage(demandId: string, agentId: string, id: string | null, usage: CliResult['usage']) {
    insertUsage(this.db, agentId, usage, demandId, id)
    if (!usage || !id) return
    const { input, output, cached, model } = usage
    this.db.prepare(`UPDATE attempts SET token_input=COALESCE(token_input,0)+?,token_output=COALESCE(token_output,0)+?,
      token_cached=COALESCE(token_cached,0)+?,model=? WHERE id=?`).run(input, output, cached, model, id)
  }

  lastExecution(id: string) {
    return this.db.prepare(`SELECT id,baseline_ref ref,diff_path patch,git_head_before head FROM attempts
      WHERE demand_id=? AND kind='EXECUTE' ORDER BY attempt_no DESC LIMIT 1`).get(id) as
      { id: string; ref: string | null; patch: string | null; head: string | null } | undefined
  }

  saveFiles(id: string, attempt: string, files: FileChangeDto[]) {
    const insert = this.db.prepare(`INSERT INTO file_changes(id,demand_id,attempt_id,path,change_type,old_path,additions,deletions,is_binary)
      VALUES(?,?,?,?,?,?,?,?,?)`)
    for (const f of files) insert.run(randomUUID(), id, attempt, f.path, f.changeType, f.oldPath, f.additions, f.deletions, Number(f.isBinary))
  }

  diff(id: string): DiffDto | null {
    const exec = this.lastExecution(id)
    if (!exec) return null
    const rows = this.db.prepare(`SELECT path,change_type changeType,old_path oldPath,additions,deletions,is_binary isBinary
      FROM file_changes WHERE attempt_id=? ORDER BY path`).all(exec.id) as FileChangeDto[]
    let patch = ''
    if (exec.patch) {
      try { patch = readFileSync(exec.patch, 'utf8') } catch { /* 文件缺失时仍可查看变更清单 */ }
    }
    return { isGit: Boolean(exec.ref), files: rows.map(f => ({ ...f, isBinary: Boolean(f.isBinary) })), patch }
  }

  detail(id: string): DemandDetail {
    const demand = this.demand(id)
    const plan = this.latestPlan(id)
    const row = this.db.prepare(`SELECT id,attempt_id attemptId,plan_id planId,overall,items_json items,
      raw_text rawText,locale,created_at createdAt FROM acceptance_reports WHERE demand_id=? AND plan_id=?
      ORDER BY rowid DESC LIMIT 1`).get(id, plan?.id ?? null) as (Omit<AcceptanceReportDto, 'items'> & { items: string }) | undefined
    return { demand, plan, report: row ? { ...row, items: JSON.parse(row.items) } : null,
      attempts: this.attempts(id), diff: this.diff(id) }
  }
}

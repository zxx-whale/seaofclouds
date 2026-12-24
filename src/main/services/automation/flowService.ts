import { join } from 'node:path'
import type Database from 'better-sqlite3'
import type { FlowRunDto, FlowRunInput, FlowStepRunDto, FlowTemplateInput } from '../../../shared/types'
import { flowRunInputSchema, flowTemplateInputSchema } from '../../../shared/schemas'
import { buildDocPrompt } from '../prompts'
import type { CliResult } from '../agentAdapters/demandCli'
import { AutomationError, checkOutputDir, docContext, failure, runDocument, writeDocument, type AutomationConfig } from './docRunner'
import { AutomationStore } from './store'

function finish(item: FlowRunDto | FlowStepRunDto, now: Date, error?: AutomationError) {
  item.endedAt = now.toISOString()
  item.durationMs = item.startedAt ? Math.max(0, +now - Date.parse(item.startedAt)) : 0
  if (error) {
    item.status = 'FAILED'
    item.errorCode = error.code
    item.errorDetail = error.detail ?? null
  }
}

export class FlowService {
  private store: AutomationStore
  private controller = new AbortController()
  private active = new Set<Promise<void>>()

  constructor(db: Database.Database, private config: AutomationConfig & { notify: (name: string) => void }) {
    this.store = new AutomationStore(db)
  }

  private now() { return this.config.now?.() ?? new Date() }

  listTemplates() { return this.store.templates() }
  listFlowRuns() { return this.store.flows() }

  saveTemplate(input: FlowTemplateInput) {
    const data = flowTemplateInputSchema.parse(input)
    docContext(this.store.db, data)
    if (data.outputDir) checkOutputDir(data.outputDir)
    const template = this.store.saveTemplate(data, this.config.locale(), this.now().toISOString())
    this.config.emit({ scope: 'templates' })
    return template
  }

  removeTemplate(id: string) {
    const result = this.store.removeTemplate(id)
    this.config.emit({ scope: 'templates' })
    this.config.emit({ scope: 'flows' })
    return result
  }

  runFlow(input: FlowRunInput) {
    const data = flowRunInputSchema.parse(input)
    const template = this.store.template(data.templateId)
    docContext(this.store.db, template)
    checkOutputDir(data.outputDir)
    const run = this.store.createFlow(template, data, this.now().toISOString())
    this.launch(run.id)
    return run
  }

  private save(run: FlowRunDto, steps: FlowStepRunDto[], usage?: CliResult['usage']) {
    this.store.saveFlow(run, steps, usage)
    this.config.emit({ scope: 'flows', runId: run.id })
  }

  private launch(id: string) {
    this.config.emit({ scope: 'flows', runId: id })
    const task = Promise.resolve().then(() => this.execute(id)).catch(() => {
      console.error('[automation] Failed to persist flow progress')
    }).finally(() => this.active.delete(task))
    this.active.add(task)
  }

  async stop() {
    this.controller.abort()
    await Promise.allSettled(this.active)
  }

  recover() {
    const rows = this.store.db.prepare<[], { id: string }>("SELECT id FROM flow_runs WHERE status='RUNNING'").all()
    for (const { id } of rows) {
      const run = this.store.flow(id)
      const step = run.steps[run.currentStepIndex]
      const error = new AutomationError('automation.appCrash')
      const now = this.now()
      // 进程也可能在创建运行后、首步启动前退出，当前步骤仍需可续跑。
      finish(step, now, error)
      finish(run, now, error)
      this.save(run, [step])
    }
  }

  private async execute(id: string) {
    const { signal } = this.controller
    if (signal.aborted) return
    const run = this.store.flow(id)
    const requirement = run.instruction || this.store.template(run.templateId).description || run.templateName
    for (const step of run.steps.slice(run.currentStepIndex)) {
      if (step.status === 'SUCCESS') continue
      run.currentStepIndex = step.stepIndex
      if (step.needConfirm && !step.confirmed) {
        run.status = step.status = 'WAITING_CONFIRM'
        this.save(run, [step])
        this.config.notify(run.templateName)
        return
      }
      step.status = 'RUNNING'
      step.startedAt = this.now().toISOString()
      this.save(run, [step])
      let result
      try {
        const prompt = buildDocPrompt(run.outputLocale, {
          requirement, title: run.templateName, stepTitle: step.title, instruction: step.instruction,
          priorOutputs: run.steps.slice(0, step.stepIndex).filter(s => s.status === 'SUCCESS')
            .map(s => ({ title: s.title, output: s.outputText.slice(0, 2000) })),
          attempt: step.attempt,
        })
        const cacheDir = typeof this.config.cacheDir === 'function' ? this.config.cacheDir() : this.config.cacheDir ?? join(this.config.dataDir, 'cache')
        const logPath = join(cacheDir, 'logs', 'automation', 'flows', id, step.id + '.ndjson')
        result = await runDocument(this.config, { ...docContext(this.store.db, run), prompt, logPath, signal })
        if (signal.aborted) return
        step.outputText = result.text.slice(0, 50000)
        // 最后一步与合并文档一起完成，写入失败时仍可从该步续跑。
        if (step.stepIndex === run.steps.length - 1) {
          const sections = run.steps.map((s, i) => '## ' + (i + 1) + '. ' + s.title + '\n\n' + s.outputText)
          const text = ['# ' + run.templateName, '> ' + run.instruction, ...sections].join('\n\n') + '\n'
          run.outputPath = writeDocument(run.outputDir, run.templateName, text, 'flow-')
          run.status = 'SUCCESS'
          finish(run, this.now())
        }
        finish(step, this.now())
        step.status = 'SUCCESS'
        run.currentStepIndex++
      } catch (error) {
        if (signal.aborted) return
        const reason = failure(error)
        const now = this.now()
        finish(step, now, reason)
        finish(run, now, reason)
        this.save(run, [step])
        return
      }
      this.save(run, [step], result.usage)
    }
  }

  confirmFlow(id: string, allow: boolean) {
    const run = this.store.flow(id)
    const step = run.steps[run.currentStepIndex]
    if (run.status !== 'WAITING_CONFIRM' || step?.status !== 'WAITING_CONFIRM') throw new AutomationError('automation.invalidState')
    if (allow) {
      step.confirmed = true
      step.status = 'PENDING'
      run.status = 'RUNNING'
      this.store.saveFlow(run, [step])
      this.launch(id)
    } else {
      run.status = step.status = 'REJECTED'
      const now = this.now()
      finish(step, now)
      finish(run, now)
      const rest = run.steps.slice(step.stepIndex + 1).filter(s => s.status === 'PENDING')
      for (const s of rest) s.status = 'SKIPPED'
      this.save(run, [step, ...rest])
    }
    return run
  }

  resumeFlow(id: string) {
    const run = this.store.flow(id)
    const step = run.steps.find(s => s.status === 'FAILED')
    if (run.status !== 'FAILED' || !step) throw new AutomationError('automation.invalidState')
    const cleared = { endedAt: null, durationMs: null, errorCode: null, errorDetail: null }
    Object.assign(step, cleared, { startedAt: null, status: 'PENDING', attempt: step.attempt + 1, outputText: '' })
    Object.assign(run, cleared, { status: 'RUNNING', currentStepIndex: step.stepIndex })
    this.store.saveFlow(run, [step])
    this.launch(id)
    return run
  }
}

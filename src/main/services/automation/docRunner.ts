import { accessSync, constants, statSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import type Database from 'better-sqlite3'
import type { AgentDto, AppErrorCode, AutomationEvent, LogLevel, OutputLocale } from '../../../shared/types'
import { isFake, runCli, type CliResult } from '../agentAdapters/demandCli'
import { AgentRegistry, isExecutable } from '../agentRegistry'
import { AttemptLog, redact } from '../demandLog'
import { isReadableDirectory } from '../projectService'

export class AutomationError extends Error {
  constructor(readonly code: AutomationCode, readonly detail?: string) {
    super(code)
  }
}
type AutomationCode = Extract<AppErrorCode, `automation.${string}`>

export function failure(error: unknown) {
  if (error instanceof AutomationError) return error
  return new AutomationError('automation.cliFailed', error instanceof Error ? redact(error.message).slice(0, 200) : undefined)
}

type Project = { path: string }
function validate(project?: Project, agent?: AgentDto) {
  if (!project || !isReadableDirectory(project.path)) throw new AutomationError('automation.projectNotFound')
  if (!agent?.enabled || !isExecutable(agent.executablePath)) throw new AutomationError('automation.agentUnavailable')
  if (!isFake(agent) && agent.kind !== 'claude-code') throw new AutomationError('automation.agentUnsupported')
  return { project, agent }
}

export function docContext(db: Database.Database, input: { projectId: string; agentId: string }) {
  const project = db.prepare<[string], Project>('SELECT path FROM projects WHERE id=? AND deleted_at IS NULL').get(input.projectId)
  return validate(project, new AgentRegistry(db).list().find(a => a.id === input.agentId))
}

export function checkOutputDir(dir: string) {
  try {
    if (!isAbsolute(dir) || !statSync(dir).isDirectory()) throw new Error()
    accessSync(dir, constants.W_OK)
  } catch { throw new AutomationError('automation.outputDirInvalid') }
}

export function sanitize(name: string) {
  const safe = name.replace(/[\\/:*?"<>|\s\x00-\x1f]+/g, '-').replace(/^-+/, '')
  return Array.from(safe).slice(0, 80).join('').replace(/-+$/, '') || 'output'
}

export function writeDocument(dir: string, name: string, text: string, prefix: '' | 'flow-' = '') {
  checkOutputDir(dir)
  const date = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-'
    + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds())
  const base = prefix + sanitize(name)
  for (let i = 0; ; i++) {
    const path = join(dir, base + (i ? '-' + i : '') + '-' + stamp + '.md')
    try {
      // 独占创建，避免同秒同名任务互相覆盖或写入已有链接。
      writeFileSync(path, text, { flag: 'wx', mode: 0o600 })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new AutomationError('automation.outputDirInvalid')
    }
  }
}

export interface DocInput {
  agent: AgentDto; project: Project; prompt: string; outputDir?: string; fileName?: string
  logPath: string; signal: AbortSignal
}
export interface AutomationConfig {
  dataDir: string; hook: string; fake: string
  locale: () => OutputLocale
  runtime: () => { timeouts: { verifyMs?: number }; logLevel?: LogLevel }
  emit: (event: AutomationEvent) => void
  now?: () => Date
  docRunner?: (input: DocInput) => Promise<{ text: string; outputPath: string | null; usage?: CliResult['usage'] }>
}

export async function runDocument(config: AutomationConfig, input: DocInput) {
  const { project, agent, prompt, outputDir, logPath } = input
  validate(project, agent)
  if (outputDir !== undefined) checkOutputDir(outputDir)
  input.signal.throwIfAborted()
  if (config.docRunner) return config.docRunner(input)
  const log = new AttemptLog(logPath, basename(logPath, '.ndjson'), () => {}, () => config.runtime().logLevel ?? 'info')
  const timeout = new AbortController()
  // shortcut: 文档复用只读验收超时，独立文档设置上线后再拆分。
  const timer = setTimeout(() => timeout.abort(), config.runtime().timeouts.verifyMs ?? 900000)
  const signal = AbortSignal.any([input.signal, timeout.signal])
  try {
    const { dataDir, hook, fake } = config
    const result = await runCli({ agent, phase: 'doc', cwd: project.path, dataDir, hook, fake, prompt, log, signal })
    signal.throwIfAborted()
    if (result.failed || !result.text.trim()) {
      const detail = result.text.trim() || 'CLI_EXIT_' + (result.exitCode ?? 'SIGNAL')
      if (!result.text.trim()) log.cli(detail)
      throw new AutomationError('automation.cliFailed', redact(detail).slice(0, 200))
    }
    const outputPath = outputDir ? writeDocument(outputDir, input.fileName ?? '', result.text) : null
    return { text: result.text, outputPath, usage: result.usage }
  } catch (error) {
    if (timeout.signal.aborted) throw new AutomationError('automation.cliFailed', 'TIMEOUT')
    throw failure(error)
  } finally {
    clearTimeout(timer)
    log.flush()
  }
}

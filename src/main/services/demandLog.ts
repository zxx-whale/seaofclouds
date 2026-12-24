import { appendFileSync, existsSync, mkdirSync, openSync, closeSync, fstatSync, readSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { getCacheDir } from './cachePaths'
import type { DemandLog, LogLevel, LogLine, LogOptions } from '../../shared/types'

const levels = { debug: 0, info: 1, warn: 2, error: 3 }

const messages = {
  queued: 'demand.log.queued',
  planStarted: 'demand.log.planStarted', planReady: 'demand.log.planReady',
  executeStarted: 'demand.log.executeStarted', executeFinished: 'demand.log.executeFinished',
  executeFailed: 'demand.log.executeFailed', aborted: 'demand.log.aborted',
  verifyStarted: 'demand.log.verifyStarted', verifyReady: 'demand.log.verifyReady',
  permissionAllowed: 'demand.log.permissionAllowed', permissionDenied: 'demand.log.permissionDenied',
  permissionTimeout: 'demand.log.permissionTimeout', rollbackDone: 'demand.log.rollbackDone',
  rollbackUnsupported: 'demand.log.rollbackUnsupported',
} as const

/** CLI 文本、权限摘要和展示用 patch 均在落盘前脱敏。 */
export function redact(text: string, token?: string) {
  for (const [key, value] of Object.entries(process.env)) {
    if (value && value.length >= 6 && /api_?key|password|secret|token/i.test(key)) text = text.replaceAll(value, '****')
  }
  if (token) text = text.replaceAll(token, '****')
  return text.replace(/\bsk-[\w-]{6,}/gi, '****').replace(/bearer\s+[^\s"',}]+/gi, 'Bearer ****')
    .replace(/((?:api[-_]?key|token|authorization|password|secret)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1****')
}

export function logPath(dir: string, demandId: string, attemptId: string) {
  return join(dir === '' ? getCacheDir() : dir, 'logs', 'demands', demandId, attemptId + '.ndjson')
}

/** 从尾部按块读取，避免加载整份长日志。 */
export function readLogs(path: string, options: LogOptions = {}) {
  const lines: LogLine[] = []
  if (!existsSync(path)) return lines
  const fd = openSync(path, 'r')
  try {
    let end = fstatSync(fd).size
    let rest = Buffer.alloc(0)
    const limit = Math.min(2000, options.limit ?? 2000)
    while (end > 0 && lines.length < limit) {
      const size = Math.min(end, 65536)
      const chunk = Buffer.alloc(size)
      end -= size
      readSync(fd, chunk, 0, size, end)
      const data = Buffer.concat([chunk, rest])
      let stop = data.length
      for (let i = stop - 1; i >= (end ? 0 : -1) && lines.length < limit; i--) {
        if (i !== -1 && data[i] !== 10) continue
        if (stop > i + 1) {
          try {
            const line: LogLine = JSON.parse(data.toString('utf8', i + 1, stop))
            if (line.seq < (options.beforeSeq ?? Infinity)) lines.push(line)
          } catch { /* 忽略异常退出时的半行 */ }
        }
        stop = i
      }
      rest = data.subarray(0, Math.max(0, stop))
    }
    return lines.reverse()
  } finally { closeSync(fd) }
}

export class AttemptLog {
  private seq: number
  private lines: LogLine[] = []
  private timer?: NodeJS.Timeout

  constructor(readonly path: string, readonly attemptId: string, private readonly send: (payload: DemandLog) => void,
    private readonly threshold: () => LogLevel = () => 'info') {
    mkdirSync(dirname(path), { recursive: true })
    this.seq = readLogs(path, { limit: 1 })[0]?.seq ?? 0
  }

  private write(data: Omit<LogLine, 'seq' | 'ts'>) {
    if (levels[data.level] < levels[this.threshold()]) return
    const line = { seq: ++this.seq, ts: new Date().toISOString(), ...data }
    appendFileSync(this.path, JSON.stringify(line) + '\n', { mode: 0o600 })
    this.lines.push(line)
    this.timer ??= setTimeout(() => this.flush(), 75)
  }

  app(name: keyof typeof messages, level: LogLine['level'] = 'info') {
    this.write({ source: 'app', code: messages[name], level })
  }

  cli(text: string) {
    this.write({ source: 'cli', text: redact(text), level: 'info' })
  }

  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.lines.length) this.send({ attemptId: this.attemptId, lines: this.lines.splice(0) })
  }
}

import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { AutomationError } from '../automation/error'
import { redact } from '../demandLog'
import { invocation, terminate, type CliOptions, type CliResult } from './demandCli'

/** argv 和 stdin 二选一，Codex 的 stdout 可能包含执行过程，不能用作正文。 */
export function docCommand(kind: string, prompt: string, outputFile: string): { args: string[]; stdin?: string } {
  switch (kind) {
    case 'dsh': return { args: ['--profile', 'headless', prompt] }
    case 'hermes': return { args: ['-z', prompt] }
    case 'opencode': return { args: ['run', prompt] }
    case 'codex': return {
      args: ['exec', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '-o', outputFile, '-'],
      stdin: prompt,
    }
    case 'custom': return { args: [], stdin: prompt }
    default: throw new AutomationError('automation.agentUnsupported')
  }
}

export async function runDocCli(options: CliOptions): Promise<CliResult> {
  const { agent, dataDir, signal, log, prompt, cwd } = options
  signal.throwIfAborted()
  const cacheDir = typeof options.cacheDir === 'function' ? options.cacheDir() : options.cacheDir ?? resolve(dataDir, 'cache')
  const output = agent.kind === 'codex' ? resolve(cacheDir, 'sessions', randomUUID() + '.txt') : ''
  const { args, stdin } = docCommand(agent.kind, prompt, output)
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  let created = false
  try {
    if (output) {
      mkdirSync(dirname(output), { recursive: true })
      writeFileSync(output, '', { flag: 'wx', mode: 0o600 })
      created = true
    }
    const command = invocation(options, args, env)
    const child = spawn(command.file, command.args, {
      cwd, env, windowsHide: true, windowsVerbatimArguments: command.windowsVerbatimArguments,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
    })
    const abort = () => terminate(child)
    signal.addEventListener('abort', abort, { once: true })
    let stdout = ''
    let stderr = ''
    let truncated = false
    let failed = false
    const onError = () => { failed = true }
    child.on('error', onError)
    child.stdin.on('error', onError)
    child.stdout.on('error', onError).setEncoding('utf8').on('data', chunk => {
      if (!output) stdout += chunk
    })
    child.stderr.on('error', onError).setEncoding('utf8').on('data', chunk => {
      stderr += chunk
      if (stderr.length > 8192) {
        truncated = true
        stderr = stderr.slice(-8192)
      }
    })
    const closed = new Promise<number | null>(resolve => child.once('close', resolve))
    child.stdin.end(stdin)
    const exitCode = await closed
    signal.removeEventListener('abort', abort)
    if (output && exitCode === 0 && existsSync(output)) stdout = readFileSync(output, 'utf8')
    const text = redact(stripVTControlCharacters(stdout))
    failed ||= signal.aborted || exitCode !== 0 || !text.trim()
    if (failed) {
      // 丢弃截断的首行，避免密钥前缀已被截掉时把剩余部分写入日志。
      if (truncated) stderr = stderr.replace(/^[^\n]*\n?/, '')
      const lastLine = redact(stripVTControlCharacters(stderr)).trim().split(/\r?\n/).at(-1)
      const detail = lastLine?.slice(0, 200) || 'CLI_EXIT_' + (exitCode ?? 'SIGNAL')
      log.cli(detail)
      return { text: '', failed, exitCode, detail }
    }
    log.cli(text)
    return { text, failed, exitCode }
  } catch {
    // spawn 的参数校验异常可能包含原始提示词。
    const detail = 'CLI_EXIT_SIGNAL'
    log.cli(detail)
    return { text: '', failed: true, exitCode: null, detail }
  } finally {
    if (created && existsSync(output)) unlinkSync(output)
  }
}

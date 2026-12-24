import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'
import type { AgentDto } from '../../../shared/types'
import type { Phase } from '../prompts'
import { AttemptLog, redact } from '../demandLog'
import { DemandError } from '../demandMachine'

export function isFake(agent: AgentDto) {
  return process.env.SOF_FAKE_AGENT === '1' || /fake-agent/i.test(agent.name + ' ' + agent.executablePath)
}

export function checkAdapter(agent: AgentDto) {
  if (isFake(agent)) return
  if (agent.kind !== 'claude-code' || !agent.capabilities.permissionHook || !agent.capabilities.streamingJson) {
    throw new DemandError('demand.permissionUnsupported')
  }
}

/** --tools 限制可用工具，执行阶段也不预先放行写入或命令，需由 hook 决策。 */
export function cliArgs(phase: Phase, settings?: string) {
  const read = 'Read,Glob,Grep'
  // plan、verify、doc 仅允许读取，只有 execute 可以加载权限 hook。
  const tools = phase === 'execute' ? read + ',Write,Edit,MultiEdit,NotebookEdit,Bash' : read
  const args = ['--print', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--strict-mcp-config', '--disallowedTools', 'mcp__*', '--permission-mode', 'dontAsk',
    '--tools', tools,
    '--allowedTools', read]
  if (phase === 'execute') {
    if (!settings) throw new DemandError('demand.permissionUnsupported')
    args.push('--settings', settings)
  }
  return args
}

export type CliOptions = {
  agent: AgentDto; phase: Phase; cwd: string; dataDir: string; cacheDir?: string | (() => string); hook: string; fake: string
  prompt: string; signal: AbortSignal; log: AttemptLog; bridge?: Record<string, string>
}

/** 只接受 npm 启动脚本中位于 node_modules 下的相对入口。 */
export function npmShimEntry(cmdText: string) {
  const path = cmdText.match(/"%dp0%[\\/](node_modules[\\/][^"\r\n:%]+)"\s+%\*/i)?.[1]
  if (!path) return null
  const parts = path.split(/[\\/]/)
  if (parts.some(part => !part || part === '.' || part === '..' || part.endsWith(' '))) return null
  return join(...parts)
}

export function invocation(options: CliOptions, args: string[], env: NodeJS.ProcessEnv) {
  const { agent } = options
  // 测试夹具的 cmd 只是 node 转发器。直接持有 Node 进程，终止时没有遗留的 shim 子进程。
  const bundledShim = resolve(agent.executablePath).toLowerCase() === resolve(options.fake.replace(/\.mjs$/, '.cmd')).toLowerCase()
  const file = process.env.SOF_FAKE_AGENT === '1' || bundledShim ? options.fake : agent.executablePath
  if (isFake(agent) && /\.mjs$/i.test(file)) return { file: process.execPath, args: [file, ...args] }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
    if (options.phase === 'doc' && !isFake(agent) && agent.kind !== 'custom' && agent.kind !== 'claude-code') {
      // 文档包含多行 JSON，直接把完整 argv 交给 Node，避免 cmd 解释提示词。
      const entry = npmShimEntry(readFileSync(file, 'utf8'))
      if (entry) return { file: process.execPath, args: [resolve(dirname(file), entry), ...args] }
    }
    // shortcut: 非 npm 的批处理仍拒绝多行和引号，支持新启动器时按其实际入口适配。
    // shim 路径和参数由环境变量传递，命令模板仅包含固定变量名，需求只走 stdin。
    const refs = [file, ...args].map((value, i) => {
      if (/["\r\n]/.test(value)) throw new DemandError('demand.agentUnavailable')
      env['SOF_ARG_' + i] = value
      return '"%SOF_ARG_' + i + '%"'
    })
    return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/v:off', '/s', '/c', '"' + refs.join(' ') + '"'], windowsVerbatimArguments: true }
  }
  return { file, args }
}

/** Windows 先向整个进程树请求退出，保留父 PID 以便五秒后强制结束。 */
export function terminate(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  const pid = child.pid
  const stop = (force: boolean) => {
    if (process.platform === 'win32') {
      execFile('taskkill.exe', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])],
        { windowsHide: true, timeout: 5000 }, error => {
          if (force && error && child.exitCode === null && child.signalCode === null) child.kill()
        })
    } else {
      try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM') } catch { /* 已退出 */ }
    }
  }
  stop(false)
  const timer = setTimeout(() => stop(true), 5000)
  child.once('close', () => clearTimeout(timer))
}

export interface CliResult {
  text: string
  exitCode: number | null
  failed: boolean
  detail?: string
  usage?: { input: number; output: number; cached: number; model: string }
}

/** 消费完整 NDJSON 行，优先最终 result，缺失时取最后一段助手文本。 */
export async function runCli(options: CliOptions): Promise<CliResult> {
  const { signal, log, phase, hook, bridge } = options
  signal.throwIfAborted()
  const env: NodeJS.ProcessEnv = { ...process.env, ...bridge, ELECTRON_RUN_AS_NODE: '1' }
  let settings: string | undefined
  if (phase === 'execute') {
    if (!existsSync(hook) || !bridge) throw new DemandError('demand.permissionUnsupported')
    const cacheDir = typeof options.cacheDir === 'function' ? options.cacheDir() : options.cacheDir ?? join(options.dataDir, 'cache')
    const dir = join(cacheDir, 'sessions')
    mkdirSync(dir, { recursive: true })
    settings = join(dir, 'hook-' + randomUUID() + '.json')
    env.SOF_PERMISSION_HOOK = hook
    // 固定入口避免将项目路径、命令或 token 拼入 hook shell。
    const runtime = process.execPath.replaceAll('\\', '/')
    if (/["`$%\r\n]/.test(runtime)) throw new DemandError('demand.permissionUnsupported')
    const command = `"${runtime}" -e "import(require('node:url').pathToFileURL(process.env.SOF_PERMISSION_HOOK).href)"`
    writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [
      { matcher: '.*', hooks: [{ type: 'command', command, timeout: 320 }] },
    ] } }), { mode: 0o600 })
  }
  try {
    const command = invocation(options, cliArgs(phase, settings), env)
    const child = spawn(command.file, command.args, {
      cwd: options.cwd, env, windowsHide: true, windowsVerbatimArguments: command.windowsVerbatimArguments,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'ignore'],
    })
    const abort = () => {
      if (isFake(options.agent) && command.file === process.execPath) child.kill('SIGTERM')
      else terminate(child)
    }
    signal.addEventListener('abort', abort, { once: true })
    const result: CliResult = { text: '', exitCode: null, failed: false }
    const closed = new Promise<number | null>(resolve => {
      child.once('error', () => { result.failed = true })
      child.once('close', code => { signal.removeEventListener('abort', abort); resolve(code) })
    })
    child.stdin.on('error', () => { result.failed = true })
    child.stdin.end(options.prompt)
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    let last = ''
    let model = ''
    try {
      for await (const line of lines) {
        const clean = (s: string) => redact(stripVTControlCharacters(s), bridge?.SOF_PERMISSION_TOKEN)
        const raw = stripVTControlCharacters(line)
        if (!raw) continue
        let event
        try { event = JSON.parse(raw) } catch { log.cli(clean(raw)); continue }
        if (event?.type === 'assistant' && Array.isArray(event.message?.content)) {
          const parts: string[] = []
          model = clean(String(event.message.model ?? model))
          for (const part of event.message.content) {
            if (part.type === 'text' && typeof part.text === 'string') parts.push(clean(part.text))
            if (part.type === 'tool_use') log.cli(clean(String(part.name)))
          }
          if (parts.length) { last = parts.join('\n'); log.cli(last) }
        } else if (event?.type === 'result') {
          result.failed ||= Boolean(event.is_error) || String(event.subtype).startsWith('error')
          if (typeof event.result === 'string') result.text = clean(event.result)
          if (result.text && result.text !== last) log.cli(result.text)
          const usage = event.usage
          if (usage) result.usage = {
            input: Number(usage.input_tokens) || 0, output: Number(usage.output_tokens) || 0,
            cached: Number(usage.cache_read_input_tokens) || 0, model: clean(String(event.model ?? model)),
          }
        } else if (event?.type !== 'system') log.cli(clean(raw))
      }
    } catch { result.failed = true; abort() }
    result.exitCode = await closed
    result.failed ||= result.exitCode !== 0 || (!result.text && !last)
    result.text ||= last
    return result
  } finally {
    if (settings && existsSync(settings)) unlinkSync(settings)
  }
}

import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { AgentCapabilities, AgentDto, AgentTestResult } from '../../shared/types'
import { defaultRoles } from '../../shared/agentRoles'
import { agentPermissionsSchema, agentRolesSchema } from '../../shared/schemas'
import {
  claudeCodeAdapter, codexAdapter, openCodeAdapter, dshAdapter, workBuddyAdapter, hermesAdapter,
  emptyCapabilities, workBuddyPaths, type AgentAdapter,
} from './agentAdapters'

const execFileAsync = promisify(execFile)
type AgentRow = { id: string; name: string; kind: string; version: string | null; executable_path: string; capabilities_json: string; roles_json: string; enabled: number; is_default: number; last_test_status: 'UNKNOWN' | 'SUCCESS' | 'FAILED' | null; last_test_error: string | null; created_at: string; updated_at: string }
const adapters: AgentAdapter[] = [claudeCodeAdapter, codexAdapter, openCodeAdapter, dshAdapter, workBuddyAdapter, hermesAdapter]

export function parseAgentCapabilities(help: string): AgentCapabilities {
  return adapters[0].parseCapabilities(help)
}

export function isExecutable(path: string): boolean {
  try { return existsSync(path) && statSync(path).isFile() } catch { return false }
}

function normalizeExecutablePath(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function candidatePaths(command: string): string[] {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const suffixes = process.platform === 'win32' ? ['.cmd', '.exe', ''] : ['']
  if (process.platform === 'win32' && process.env.APPDATA) dirs.push(join(process.env.APPDATA, 'npm'))
  dirs.push(join(homedir(), '.local', 'bin'))
  const paths = dirs.flatMap((dir) => suffixes.map((suffix) => join(dir, command + suffix)))
  return command === 'workbuddy' ? workBuddyPaths(paths) : paths
}

async function resolveExecutable(command: string): Promise<string | null> {
  const candidate = candidatePaths(command).find(isExecutable)
  if (candidate) return normalizeExecutablePath(candidate)
  if (command === 'workbuddy') return null
  try {
    const resolver = process.platform === 'win32' ? 'where.exe' : 'which'
    const result = await execFileAsync(resolver, [command], { timeout: 3000, windowsHide: true })
    const path = String(result.stdout).split(/\r?\n/).map((value) => value.trim()).find(isExecutable)
    return path ? normalizeExecutablePath(path) : null
  } catch { return null }
}

/** 手动选择和旧的 custom 记录也必须识别桌面版，不能将其作为 CLI 执行。 */
function adapterForPath(path: string): AgentAdapter {
  if (/fake-agent/i.test(path)) return { ...claudeCodeAdapter, kind: 'custom', name: 'fake-agent' }
  const command = basename(path).toLowerCase().replace(/\.(cmd|exe|bat)$/, '')
  const override = process.env.SOF_WORKBUDDY_PATH
  if (override && normalizeExecutablePath(override) === normalizeExecutablePath(path)) return workBuddyAdapter
  return adapters.find((item) => item.commands.includes(command)) ?? {
    kind: 'custom', name: basename(path), commands: [],
    parseVersion: (value) => value.trim().split(/\s+/).pop() ?? null,
    parseCapabilities: emptyCapabilities,
  }
}

/** Windows 的 npm 脚本需要 cmd。路径通过变量传入，支持带空格的安装目录。 */
function execProbe(executablePath: string, flag: '--version' | '--help', maxBuffer: number, timeout = 5000) {
  const options = { timeout, windowsHide: true, maxBuffer }
  if (/fake-agent.*\.mjs$/i.test(executablePath)) {
    return execFileAsync(process.execPath, [executablePath, flag], { ...options, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(executablePath)) {
    return execFileAsync(process.env.ComSpec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', `""%SOF_PROBE_EXE%" ${flag}"`], {
      ...options, windowsVerbatimArguments: true, env: { ...process.env, SOF_PROBE_EXE: executablePath },
    })
  }
  return execFileAsync(executablePath, [flag], options)
}

class AgentProbeError extends Error {}

async function probeVersion(adapter: AgentAdapter, executablePath: string, timeout = 5000) {
  if (adapter.kind === 'workbuddy') {
    if (!isExecutable(executablePath)) throw new AgentProbeError('WorkBuddy executable not found')
    return null
  }
  try {
    const result = await execProbe(executablePath, '--version', 64 * 1024, timeout)
    return adapter.parseVersion(result.stdout || result.stderr.match(/\bv?\d+\.\d+(?:\.\d+)?\b/)?.[0] || '')
  } catch {
    throw new AgentProbeError('agent version probe failed')
  }
}

async function probe(adapter: AgentAdapter, executablePath: string): Promise<{ version: string | null; capabilities: AgentCapabilities }> {
  const version = await probeVersion(adapter, executablePath, adapter.probeTimeoutMs)
  if (adapter.kind === 'workbuddy') return { version, capabilities: emptyCapabilities() }
  let help = ''
  try {
    const result = await execProbe(executablePath, '--help', 256 * 1024, adapter.probeTimeoutMs)
    help = `${result.stdout}\n${result.stderr}`
  } catch (error) {
    if (error && typeof error === 'object' && 'stdout' in error) help = `${String(error.stdout)}\n${String((error as { stderr?: unknown }).stderr ?? '')}`
  }
  return { version, capabilities: adapter.parseCapabilities(help) }
}

export class AgentRegistry {
  constructor(private readonly db: Database.Database) {}

  private toDto(row: AgentRow): AgentDto {
    let capabilities = emptyCapabilities()
    try { capabilities = agentPermissionsSchema.parse(JSON.parse(row.capabilities_json)) } catch { /* 兼容旧空记录 */ }
    // 003 已回填历史记录。显式保存的空数组表示撤销全部角色。
    let roles = defaultRoles(row.kind)
    if (row.roles_json) {
      try { roles = agentRolesSchema.parse(JSON.parse(row.roles_json)) } catch { roles = [] }
    }
    return {
      id: row.id, roles, name: row.name, kind: row.kind, version: row.version, executablePath: row.executable_path,
      capabilities, enabled: Boolean(row.enabled), isDefault: Boolean(row.is_default),
      lastTestStatus: row.last_test_status, lastTestError: row.last_test_error, createdAt: row.created_at, updatedAt: row.updated_at,
    }
  }

  list(): AgentDto[] { return (this.db.prepare('SELECT * FROM agents ORDER BY is_default DESC, created_at ASC').all() as AgentRow[]).map((row) => this.toDto(row)) }

  private get(id: string): AgentRow {
    const row = this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow | undefined
    if (!row) throw Object.assign(new Error('agent not found'), { code: 'agent.notFound' })
    return row
  }

  /** 探测权限只在首次插入时使用。重复手选和重检都保留用户保存的权限。 */
  private async register(adapter: AgentAdapter, path: string): Promise<AgentDto> {
    const executable = normalizeExecutablePath(path)
    const result = await probe(adapter, executable)
    const existing = this.db.prepare('SELECT id FROM agents WHERE executable_path=?').get(executable) as { id: string } | undefined
    const now = new Date().toISOString()
    if (existing) {
      this.db.prepare('UPDATE agents SET version=?, executable_path=?, updated_at=? WHERE id=?')
        .run(result.version, executable, now, existing.id)
      return this.toDto(this.get(existing.id))
    }
    const anyDefault = this.db.prepare('SELECT id FROM agents WHERE is_default=1 LIMIT 1').get()
    const id = randomUUID()
    this.db.prepare(`INSERT INTO agents(id,name,kind,version,executable_path,capabilities_json,roles_json,enabled,is_default,last_test_status,last_test_error,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,1,?,'UNKNOWN',NULL,?,?)`)
      .run(id, adapter.name, adapter.kind, result.version, executable, JSON.stringify(result.capabilities), JSON.stringify(defaultRoles(adapter.kind)), anyDefault ? 0 : 1, now, now)
    return this.toDto(this.get(id))
  }

  async detect(): Promise<AgentDto[]> {
    for (const adapter of adapters) {
      const path = await resolveExecutable(adapter.commands[0])
      if (!path) continue
      try { await this.register(adapter, path) } catch (error) {
        if (error instanceof AgentProbeError) continue
        throw error
      }
    }
    return this.list()
  }

  async addManual(path: string): Promise<AgentDto> {
    if (!path || !isExecutable(path)) throw Object.assign(new Error('invalid executable'), { code: 'agent.pathInvalid' })
    try { return await this.register(adapterForPath(path), path) } catch (error) {
      if (error instanceof AgentProbeError) throw Object.assign(new Error('agent probe failed'), { code: 'agent.pathInvalid' })
      throw error
    }
  }

  /** 静默巡检统一限时五秒，只回写版本和状态，保留手动配置的权限。 */
  async checkAll(): Promise<AgentDto[]> {
    const update = this.db.prepare(`UPDATE agents SET version=COALESCE(?,version),
      last_test_status=?,last_test_error=?,updated_at=? WHERE id=? AND executable_path=?`)
    await Promise.all(this.list().map(async ({ id, kind, executablePath }) => {
      let version = null
      let detail = null
      try {
        const adapter = adapters.find(item => item.kind === kind) ?? adapterForPath(executablePath)
        version = await probeVersion(adapter, executablePath) || null
      } catch (error) {
        detail = error instanceof AgentProbeError ? error.message.slice(0, 300) : 'probe failed'
      }
      update.run(version, detail ? 'FAILED' : 'SUCCESS', detail, new Date().toISOString(), id, executablePath)
    }))
    return this.list()
  }

  async test(id: string): Promise<AgentTestResult> {
    const row = this.get(id)
    const adapter = row.kind === 'workbuddy' ? workBuddyAdapter : adapterForPath(row.executable_path)
    let result: Awaited<ReturnType<typeof probe>>
    try {
      result = await probe(adapter, row.executable_path)
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 300) : 'probe failed'
      this.db.prepare('UPDATE agents SET last_test_status=?,last_test_error=?,updated_at=? WHERE id=?').run('FAILED', detail, new Date().toISOString(), id)
      return { ok: false, error: { code: 'agent.testFailed', detail, suggestion: isExecutable(row.executable_path) ? 'env' : 'path' } }
    }
    this.db.prepare("UPDATE agents SET version=?,last_test_status='SUCCESS',last_test_error=NULL,updated_at=? WHERE id=?")
      .run(result.version, new Date().toISOString(), id)
    // 测试期间可能有权限开关变动，以完成时的记录为准。
    return { ok: true, version: result.version ?? undefined, capabilities: this.toDto(this.get(id)).capabilities }
  }

  setPermissions(id: string, permissions: AgentCapabilities): AgentDto {
    this.db.prepare('UPDATE agents SET capabilities_json=?,updated_at=? WHERE id=?')
      .run(JSON.stringify(permissions), new Date().toISOString(), id)
    return this.toDto(this.get(id))
  }

  setRoles(id: string, roles: unknown): AgentDto {
    const valid = agentRolesSchema.parse(roles)
    this.db.prepare('UPDATE agents SET roles_json=?,updated_at=? WHERE id=?')
      .run(JSON.stringify(valid), new Date().toISOString(), id)
    return this.toDto(this.get(id))
  }

  setEnabled(id: string, enabled: boolean): AgentDto {
    const row = this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow | undefined
    if (!row) throw Object.assign(new Error('agent not found'), { code: 'agent.notFound' })
    if (!enabled && row.is_default) {
      const replacement = this.db.prepare('SELECT * FROM agents WHERE id<>? AND enabled=1 ORDER BY created_at LIMIT 1').get(id) as AgentRow | undefined
      if (!replacement) throw Object.assign(new Error('default agent must stay enabled'), { code: 'agent.defaultCannotRemove' })
      const transaction = this.db.transaction(() => {
        this.db.prepare('UPDATE agents SET is_default=0 WHERE id=?').run(id)
        this.db.prepare('UPDATE agents SET is_default=1 WHERE id=?').run(replacement.id)
        this.db.prepare('UPDATE agents SET enabled=0,updated_at=? WHERE id=?').run(new Date().toISOString(), id)
      })
      transaction()
    } else this.db.prepare('UPDATE agents SET enabled=?,updated_at=? WHERE id=?').run(enabled ? 1 : 0, new Date().toISOString(), id)
    return this.toDto(this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow)
  }

  setDefault(id: string): AgentDto {
    const row = this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow | undefined
    if (!row) throw Object.assign(new Error('agent not found'), { code: 'agent.notFound' })
    const transaction = this.db.transaction(() => {
      this.db.prepare('UPDATE agents SET is_default=0').run()
      this.db.prepare('UPDATE agents SET is_default=1,enabled=1,updated_at=? WHERE id=?').run(new Date().toISOString(), id)
    })
    transaction()
    return this.toDto(this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow)
  }

  remove(id: string): { id: string } {
    const row = this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow | undefined
    if (!row) throw Object.assign(new Error('agent not found'), { code: 'agent.notFound' })
    if (row.is_default) throw Object.assign(new Error('default agent cannot be removed'), { code: 'agent.defaultCannotRemove' })
    this.db.prepare('DELETE FROM agents WHERE id=?').run(id)
    return { id }
  }
}

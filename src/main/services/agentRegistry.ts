import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { AgentCapabilities, AgentDto, AgentTestResult } from '../../shared/types'
import { claudeCodeAdapter, codexAdapter, openCodeAdapter, type AgentAdapter } from './agentAdapters'

const execFileAsync = promisify(execFile)
type AgentRow = { id: string; name: string; kind: string; version: string | null; executable_path: string; capabilities_json: string; enabled: number; is_default: number; last_test_status: 'UNKNOWN' | 'SUCCESS' | 'FAILED' | null; last_test_error: string | null; created_at: string; updated_at: string }
const adapters: AgentAdapter[] = [claudeCodeAdapter, codexAdapter, openCodeAdapter]

export function parseAgentCapabilities(help: string): AgentCapabilities {
  return adapters[0].parseCapabilities(help)
}

function isExecutable(path: string): boolean {
  try { return existsSync(path) && statSync(path).isFile() } catch { return false }
}

function normalizeExecutablePath(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function candidatePaths(command: string): string[] {
  const out: string[] = []
  const pathDirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of pathDirs) for (const suffix of process.platform === 'win32' ? ['.cmd', '.exe', ''] : ['']) out.push(join(dir, `${command}${suffix}`))
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA
    if (appData) for (const suffix of ['.cmd', '.exe', '']) out.push(join(appData, 'npm', `${command}${suffix}`))
  }
  out.push(join(homedir(), '.local', 'bin', command))
  return [...new Set(out)]
}

async function resolveExecutable(command: string): Promise<string | null> {
  for (const path of candidatePaths(command)) if (isExecutable(path)) return normalizeExecutablePath(path)
  try {
    const resolver = process.platform === 'win32' ? 'where.exe' : 'which'
    const result = await execFileAsync(resolver, [command], { timeout: 3000, windowsHide: true })
    const path = String(result.stdout).split(/\r?\n/).map((value) => value.trim()).find(Boolean)
    return path && isExecutable(path) ? normalizeExecutablePath(path) : path ?? null
  } catch { return null }
}

function execProbe(executablePath: string, args: string[], timeout: number, maxBuffer: number) {
  // Windows npm shims are .cmd/.bat; execFile needs a shell for those only.
  const shell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(executablePath)
  return execFileAsync(executablePath, args, { timeout, windowsHide: true, maxBuffer, shell })
}

async function probe(adapter: AgentAdapter, executablePath: string): Promise<{ version: string | null; capabilities: AgentCapabilities }> {
  let version = null
  let help = ''
  try {
    const result = await execProbe(executablePath, ['--version'], 5000, 64 * 1024)
    version = adapter.parseVersion(`${result.stdout}\n${result.stderr}`)
  } catch (error) {
    throw Object.assign(new Error('agent version probe failed'), { cause: error })
  }
  try {
    const result = await execProbe(executablePath, ['--help'], 5000, 256 * 1024)
    help = `${result.stdout}\n${result.stderr}`
  } catch (error) {
    if (error && typeof error === 'object' && 'stdout' in error) help = `${String(error.stdout)}\n${String((error as { stderr?: unknown }).stderr ?? '')}`
  }
  return { version, capabilities: adapter.parseCapabilities(help) }
}

export class AgentRegistry {
  constructor(private readonly db: Database.Database) {}

  private toDto(row: AgentRow): AgentDto {
    let capabilities: AgentCapabilities = { streamingJson: false, structuredOutput: false, readonlyPlan: false, permissionHook: false }
    try { capabilities = JSON.parse(row.capabilities_json) as AgentCapabilities } catch { /* keep fallback */ }
    return { id: row.id, name: row.name, kind: row.kind, version: row.version, executablePath: row.executable_path, capabilities, enabled: Boolean(row.enabled), isDefault: Boolean(row.is_default), lastTestStatus: row.last_test_status, lastTestError: row.last_test_error, createdAt: row.created_at, updatedAt: row.updated_at }
  }

  list(): AgentDto[] { return (this.db.prepare('SELECT * FROM agents ORDER BY is_default DESC, created_at ASC').all() as AgentRow[]).map((row) => this.toDto(row)) }

  async detect(): Promise<AgentDto[]> {
    for (const adapter of adapters) {
      const executablePath = await resolveExecutable(adapter.commands[0])
      if (!executablePath) continue
      let probeResult: Awaited<ReturnType<typeof probe>>
      try { probeResult = await probe(adapter, executablePath) } catch { continue }
      const normalizedExecutablePath = normalizeExecutablePath(executablePath)
      const existing = this.db.prepare('SELECT * FROM agents WHERE executable_path = ?').get(normalizedExecutablePath) as AgentRow | undefined
      const now = new Date().toISOString()
      if (existing) {
        this.db.prepare('UPDATE agents SET version=?, capabilities_json=?, updated_at=? WHERE id=?').run(probeResult.version, JSON.stringify(probeResult.capabilities), now, existing.id)
      } else {
        const anyDefault = this.db.prepare('SELECT id FROM agents WHERE is_default=1 LIMIT 1').get()
        this.db.prepare(`INSERT INTO agents(id,name,kind,version,executable_path,capabilities_json,enabled,is_default,last_test_status,last_test_error,created_at,updated_at)
          VALUES(?,?,?,?,?,?,1,?,?,?, ?,?)`).run(randomUUID(), adapter.name, adapter.kind, probeResult.version, normalizedExecutablePath, JSON.stringify(probeResult.capabilities), anyDefault ? 0 : 1, 'UNKNOWN', null, now, now)
      }
    }
    return this.list()
  }

  async addManual(path: string): Promise<AgentDto> {
    if (!path || !isExecutable(path)) throw Object.assign(new Error('invalid executable'), { code: 'agent.pathInvalid' })
    const adapter = adapters.find((item) => item.commands.some((command) => path.toLowerCase().endsWith(command.toLowerCase()) || path.toLowerCase().endsWith(`${command}.cmd`) || path.toLowerCase().endsWith(`${command}.exe`))) ?? {
      kind: 'custom', name: path.split(/[\\/]/).pop() ?? 'Agent', commands: [], parseVersion: (value: string) => value.trim().split(/\s+/).pop() ?? null, parseCapabilities: () => ({ streamingJson: false, structuredOutput: false, readonlyPlan: false, permissionHook: false }),
    }
    let probeResult: Awaited<ReturnType<typeof probe>>
    try { probeResult = await probe(adapter, path) } catch { throw Object.assign(new Error('agent probe failed'), { code: 'agent.pathInvalid' }) }
    const normalizedPath = normalizeExecutablePath(path)
    const existing = this.db.prepare('SELECT * FROM agents WHERE executable_path = ?').get(normalizedPath) as AgentRow | undefined
    const now = new Date().toISOString()
    if (existing) {
      this.db.prepare('UPDATE agents SET version=?, capabilities_json=?, updated_at=? WHERE id=?').run(probeResult.version, JSON.stringify(probeResult.capabilities), now, existing.id)
      return this.toDto({ ...existing, version: probeResult.version, capabilities_json: JSON.stringify(probeResult.capabilities), updated_at: now })
    }
    const anyDefault = this.db.prepare('SELECT id FROM agents WHERE is_default=1 LIMIT 1').get()
    const id = randomUUID()
    this.db.prepare(`INSERT INTO agents(id,name,kind,version,executable_path,capabilities_json,enabled,is_default,last_test_status,last_test_error,created_at,updated_at)
      VALUES(?,?,?,?,?,?,1,?,?,?, ?,?)`).run(id, adapter.name, adapter.kind, probeResult.version, normalizedPath, JSON.stringify(probeResult.capabilities), anyDefault ? 0 : 1, 'UNKNOWN', null, now, now)
    return this.toDto(this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow)
  }

  async test(id: string): Promise<AgentTestResult> {
    const row = this.db.prepare('SELECT * FROM agents WHERE id=?').get(id) as AgentRow | undefined
    if (!row) throw Object.assign(new Error('agent not found'), { code: 'agent.notFound' })
    const adapter = adapters.find((item) => item.kind === row.kind) ?? adapters[0]
    try {
      const result = await probe(adapter, row.executable_path)
      const now = new Date().toISOString()
      this.db.prepare('UPDATE agents SET version=?,capabilities_json=?,last_test_status=?,last_test_error=?,updated_at=? WHERE id=?').run(result.version, JSON.stringify(result.capabilities), 'SUCCESS', null, now, id)
      return { ok: true, version: result.version ?? undefined, capabilities: result.capabilities }
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 300) : 'probe failed'
      this.db.prepare('UPDATE agents SET last_test_status=?,last_test_error=?,updated_at=? WHERE id=?').run('FAILED', detail, new Date().toISOString(), id)
      return { ok: false, error: { code: 'agent.testFailed', detail, suggestion: 'env' } }
    }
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

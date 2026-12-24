import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { providerPresets } from '../../shared/providerPresets'
import type { ProviderDto, ProviderInput, ProviderTestInput, ProviderTestResult } from '../../shared/types'
import { SecretService, maskKey } from './secretService'

type ProviderRow = { id: string; name: string; kind: string; protocol: string; base_url: string; model: string; enabled: number; env_map_json: string; created_at: string; updated_at: string }

export function normalizeModelsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  return trimmed.endsWith('/models') ? trimmed : `${trimmed}/models`
}

function safeDetail(value: string): string { return value.replace(/bearer\s+[^\s]+/ig, 'Bearer ****').slice(0, 500) }

async function requestModels(baseUrl: string, apiKey: string): Promise<{ status: number; body: unknown; detail?: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(normalizeModelsUrl(baseUrl), { method: 'GET', headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }, signal: controller.signal })
    const text = await response.text()
    let body: unknown = null
    try { body = text ? JSON.parse(text) : null } catch { body = text }
    const detail = typeof body === 'object' && body && 'error' in body ? JSON.stringify((body as { error: unknown }).error) : typeof body === 'string' ? body : undefined
    return { status: response.status, body, detail: detail ? safeDetail(detail) : undefined }
  } finally { clearTimeout(timer) }
}

export class ProviderService {
  private readonly secrets: SecretService
  constructor(private readonly db: Database.Database) { this.secrets = new SecretService(db) }

  private toDto(row: ProviderRow): ProviderDto {
    const key = this.secrets.read(row.id)
    return { id: row.id, name: row.name, kind: row.kind, protocol: row.protocol, baseUrl: row.base_url, model: row.model, enabled: Boolean(row.enabled), hasKey: this.secrets.has(row.id), maskedKey: maskKey(key), createdAt: row.created_at, updatedAt: row.updated_at }
  }

  list(): ProviderDto[] { return (this.db.prepare('SELECT * FROM providers ORDER BY created_at DESC').all() as ProviderRow[]).map((row) => this.toDto(row)) }

  save(input: ProviderInput): ProviderDto {
    if (input.apiKey && !this.secrets.isAvailable()) throw Object.assign(new Error('secure storage unavailable'), { code: 'secret.unavailable' })
    const now = new Date().toISOString()
    const id = input.id ?? randomUUID()
    const existing = this.db.prepare('SELECT * FROM providers WHERE id=?').get(id) as ProviderRow | undefined
    const row = { id, name: input.name.trim(), kind: input.kind, protocol: input.protocol, base_url: input.baseUrl.trim().replace(/\/+$/, ''), model: input.model?.trim() ?? '', enabled: input.enabled === false ? 0 : 1, env_map_json: JSON.stringify(input.envMap ?? {}), created_at: existing?.created_at ?? now, updated_at: now }
    if (existing) this.db.prepare(`UPDATE providers SET name=?,kind=?,protocol=?,base_url=?,model=?,enabled=?,env_map_json=?,updated_at=? WHERE id=?`).run(row.name, row.kind, row.protocol, row.base_url, row.model, row.enabled, row.env_map_json, now, id)
    else this.db.prepare(`INSERT INTO providers(id,name,kind,protocol,base_url,model,enabled,env_map_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(row.id, row.name, row.kind, row.protocol, row.base_url, row.model, row.enabled, row.env_map_json, row.created_at, row.updated_at)
    if (input.apiKey) this.secrets.save(id, input.apiKey)
    return this.toDto(row)
  }

  remove(id: string): { id: string } {
    if (!this.db.prepare('SELECT id FROM providers WHERE id=?').get(id)) throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    this.db.prepare('DELETE FROM providers WHERE id=?').run(id)
    this.secrets.remove(id)
    return { id }
  }

  private resolveInput(input: ProviderTestInput): { baseUrl: string; apiKey: string; model: string } {
    if (input.providerId && !this.db.prepare('SELECT id FROM providers WHERE id=?').get(input.providerId)) throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    const apiKey = input.apiKey || (input.providerId ? this.secrets.read(input.providerId) : null) || ''
    const model = input.model ?? ''
    if (!input.baseUrl || !/^https?:\/\//i.test(input.baseUrl)) throw Object.assign(new Error('invalid provider URL'), { code: 'provider.testFailed' })
    return { baseUrl: input.baseUrl, apiKey, model }
  }

  async test(input: ProviderTestInput): Promise<ProviderTestResult> {
    try {
      const resolved = this.resolveInput(input)
      const result = await requestModels(resolved.baseUrl, resolved.apiKey)
      if (result.status < 200 || result.status >= 300) return { ok: false, error: { code: 'provider.testFailed', detail: result.detail ?? `HTTP ${result.status}` } }
      if (resolved.model) {
        const models = extractModels(result.body)
        if (models.length > 0 && !models.includes(resolved.model)) return { ok: false, error: { code: 'provider.testFailed', detail: `Model ${resolved.model} is unavailable` } }
      }
      return { ok: true }
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'provider.notFound') throw error
      const detail = error instanceof Error ? safeDetail(error.message) : 'request failed'
      return { ok: false, error: { code: 'provider.testFailed', detail } }
    }
  }

  async fetchModels(input: ProviderTestInput): Promise<string[]> {
    try {
      const resolved = this.resolveInput(input)
      const result = await requestModels(resolved.baseUrl, resolved.apiKey)
      if (result.status < 200 || result.status >= 300) throw Object.assign(new Error(result.detail ?? `HTTP ${result.status}`), { code: 'provider.fetchModelsFailed' })
      return extractModels(result.body)
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'provider.notFound') throw error
      if (error && typeof error === 'object' && 'code' in error && error.code === 'provider.fetchModelsFailed') throw error
      throw Object.assign(new Error(error instanceof Error ? safeDetail(error.message) : 'request failed'), { code: 'provider.fetchModelsFailed' })
    }
  }
}

export function extractModels(body: unknown): string[] {
  if (!body || typeof body !== 'object') return []
  const data = 'data' in body ? (body as { data: unknown }).data : body
  if (!Array.isArray(data)) return []
  return data.map((item) => typeof item === 'string' ? item : item && typeof item === 'object' && 'id' in item ? String((item as { id: unknown }).id) : '').filter(Boolean)
}

export { providerPresets }

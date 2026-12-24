import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { providerInputSchema, providerSlugSchema, providerTestInputSchema } from '../../shared/schemas'
import { providerPresets } from '../../shared/providerPresets'
import type { ProviderDto, ProviderTestInput, ProviderTestResult } from '../../shared/types'
import { SecretService, maskKey } from './secretService'
import { ModelRequestError, readModels, requestModels, selectedModels } from './providerModels'

export { extractModels, normalizeModelsUrl } from './providerModels'
export { providerPresets }

type ProviderRow = { id: string; name: string; kind: string; protocol: string; base_url: string; model: string; enabled: number; env_map_json: string; created_at: string; updated_at: string }

/** 仅向预设的 HTTPS 服务发送环境凭据，自定义网关须显式提供自己的密钥。 */
function environmentKey(input: ProviderTestInput): string {
  const url = new URL(input.baseUrl)
  if (url.protocol !== 'https:' || url.port) return ''
  const protocol = input.protocol === 'openai-responses' ? 'openai-compatible' : input.protocol
  const preset = providerPresets.find((item) => {
    if (item.protocol !== protocol || (input.presetId && item.id !== input.presetId)) return false
    return item.defaultBaseUrl && new URL(item.defaultBaseUrl).origin === url.origin
  })
  return preset?.envKey ? process.env[preset.envKey]?.trim() ?? '' : ''
}

export class ProviderService {
  private readonly secrets: SecretService
  constructor(private readonly db: Database.Database) { this.secrets = new SecretService(db) }

  private toDto(row: ProviderRow): ProviderDto {
    const key = this.secrets.read(row.id)
    const models = readModels(row.model)
    return {
      id: row.id, name: row.name, kind: row.kind, protocol: row.protocol, baseUrl: row.base_url,
      model: models[0] ?? '', models, enabled: Boolean(row.enabled),
      hasKey: this.secrets.has(row.id), maskedKey: maskKey(key), createdAt: row.created_at, updatedAt: row.updated_at,
    }
  }

  list(): ProviderDto[] {
    return (this.db.prepare('SELECT * FROM providers ORDER BY created_at DESC').all() as ProviderRow[]).map((row) => this.toDto(row))
  }

  envAvailable(keys: string[]): Record<string, boolean> {
    return Object.fromEntries(keys.map((key) => [key, Boolean(process.env[key]?.trim())]))
  }

  save(value: unknown): ProviderDto {
    const input = providerInputSchema.parse(value)
    const apiKey = input.apiKey?.trim()
    if (apiKey && !this.secrets.isAvailable()) throw Object.assign(new Error('secure storage unavailable'), { code: 'secret.unavailable' })
    const now = new Date().toISOString()
    const id = input.id ?? randomUUID()
    const existing = this.db.prepare('SELECT * FROM providers WHERE id=?').get(id) as ProviderRow | undefined
    // 旧 UUID 可继续编辑，新指定的 ID 必须符合 slug 规则。
    if (input.id !== undefined && !existing) providerSlugSchema.parse(id)
    const row = {
      id, name: input.name.trim(), kind: input.kind, protocol: input.protocol,
      base_url: input.baseUrl.trim().replace(/\/+$/, ''), model: JSON.stringify(selectedModels(input)),
      enabled: input.enabled === false ? 0 : 1, env_map_json: JSON.stringify(input.envMap ?? {}),
      created_at: existing?.created_at ?? now, updated_at: now,
    }
    // 配置与密文原子更新，避免安全存储写入失败却留下半条配置。
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO providers(id,name,kind,protocol,base_url,model,enabled,env_map_json,created_at,updated_at)
        VALUES(@id,@name,@kind,@protocol,@base_url,@model,@enabled,@env_map_json,@created_at,@updated_at)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,protocol=excluded.protocol,
          base_url=excluded.base_url,model=excluded.model,enabled=excluded.enabled,
          env_map_json=excluded.env_map_json,updated_at=excluded.updated_at`).run(row)
      if (apiKey) this.secrets.save(id, apiKey)
    })()
    return this.toDto(row)
  }

  remove(id: string): { id: string } {
    if (!this.db.prepare('SELECT id FROM providers WHERE id=?').get(id)) throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    this.db.prepare('DELETE FROM providers WHERE id=?').run(id)
    this.secrets.remove(id)
    return { id }
  }

  /** 更新提供商启用状态并返回最新 DTO，未知 ID 按契约返回 provider.notFound。 */
  setEnabled(id: string, enabled: boolean): ProviderDto {
    const result = this.db.prepare('UPDATE providers SET enabled=?,updated_at=? WHERE id=?')
      .run(Number(enabled), new Date().toISOString(), id)
    if (!result.changes) throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    const row = this.db.prepare('SELECT * FROM providers WHERE id=?').get(id) as ProviderRow | undefined
    if (!row) throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    return this.toDto(row)
  }

  private async models(input: ProviderTestInput): Promise<string[]> {
    if (input.providerId && !this.db.prepare('SELECT id FROM providers WHERE id=?').get(input.providerId)) {
      throw Object.assign(new Error('provider not found'), { code: 'provider.notFound' })
    }
    const { baseUrl, protocol } = providerTestInputSchema.parse(input)
    const key = input.apiKey?.trim() || (input.providerId && this.secrets.read(input.providerId)) || environmentKey(input)
    return requestModels(baseUrl, protocol, key)
  }

  async test(input: ProviderTestInput): Promise<ProviderTestResult> {
    try {
      const available = await this.models(input)
      if (available.length && selectedModels(input).some((model) => !available.includes(model))) {
        return { ok: false, error: { code: 'provider.testFailed', detail: 'Selected model is unavailable' } }
      }
      return { ok: true }
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'provider.notFound') throw error
      return { ok: false, error: { code: 'provider.testFailed', detail: error instanceof ModelRequestError ? error.message : 'Request failed' } }
    }
  }

  async fetchModels(input: ProviderTestInput): Promise<string[]> {
    try {
      return await this.models(input)
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'provider.notFound') throw error
      throw Object.assign(new Error(error instanceof ModelRequestError ? error.message : 'Request failed'), { code: 'provider.fetchModelsFailed' })
    }
  }
}

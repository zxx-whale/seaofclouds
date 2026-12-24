import { app } from 'electron'
import type Database from 'better-sqlite3'
import type { ProviderDto } from '../../shared/types'
import { AgentRegistry } from './agentRegistry'
import { redact } from './demandLog'
import { settingsService } from './settingsService'

// 历史 URL 可能含凭据、查询参数或网关令牌。仅保留来源与已知 API 路由。
function safeBaseUrl(value: string) {
  const url = URL.parse(value)
  if (!url || !['http:', 'https:'].includes(url.protocol)) return ''
  const path = /^\/(?:api\/|compatible-mode\/|api\/paas\/)?v\d+(?:beta)?(?:\/models)?\/?$/.test(url.pathname)
    ? url.pathname : ''
  return redact(url.origin + path)
}

type ProviderSummary = Pick<ProviderDto, 'name' | 'kind' | 'protocol' | 'baseUrl'> & { enabled: number; hasKey: number }

export function buildDiagnostics(db: Database.Database) {
  // 只查密钥记录是否存在，不读取密文，也不经过会解密密钥的 ProviderService.list()。
  const providers = db.prepare(`SELECT name, kind, protocol, base_url baseUrl, enabled,
    EXISTS(SELECT 1 FROM provider_secrets WHERE provider_id = providers.id) hasKey FROM providers`).all() as ProviderSummary[]
  const agents = new AgentRegistry(db).list()
  return {
    generatedAt: new Date().toISOString(),
    app: {
      name: app.getName(), version: app.getVersion(), electron: process.versions.electron,
      node: process.versions.node, platform: process.platform, arch: process.arch,
    },
    settings: settingsService.snapshot(),
    agents: agents.map(({ name, kind, version, enabled, roles, capabilities, lastTestStatus }) => ({
      name: redact(name), kind: redact(kind), version: version && redact(version), enabled, roles, capabilities, lastTestStatus,
    })),
    providers: providers.map(({ name, kind, protocol, baseUrl, enabled, hasKey }) => ({
      name: redact(name), kind: redact(kind), protocol: redact(protocol), baseUrl: safeBaseUrl(baseUrl),
      enabled: Boolean(enabled), hasKey: Boolean(hasKey),
    })),
    counts: db.prepare(`SELECT (SELECT COUNT(*) FROM projects) projects, (SELECT COUNT(*) FROM demands) demands,
      (SELECT COUNT(*) FROM plans) plans, (SELECT COUNT(*) FROM attempts) attempts`).get(),
  }
}

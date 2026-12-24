import { readFileSync, writeFileSync, mkdirSync, lstatSync, renameSync, chmodSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import type Database from 'better-sqlite3'
import { dialog } from 'electron'
import { appConfigSchema, modelPricesSchema } from '../../shared/schemas'
import type { BackupSummary } from '../../shared/types'
import { getDataDir } from '../db'
import { settingsService } from './settingsService'

const tables = ['projects', 'demands', 'plans', 'attempts', 'acceptance_reports', 'file_changes', 'usage_records', 'scheduled_jobs', 'flow_templates'] as const
const order = ['projects', 'demands', 'plans', 'attempts', 'acceptance_reports', 'file_changes', 'usage_records', 'scheduled_jobs', 'flow_templates'] as const
const maxCompressed = 20 * 1024 * 1024, maxExpanded = 100 * 1024 * 1024
type Envelope = { format: 'seaofclouds-backup'; version: 1; exportedAt: string; config: unknown; modelPrices: unknown; providers: unknown; tables: Record<string, unknown> }
function fail(code: string): never { throw Object.assign(new Error(code), { code }) }

export class BackupService {
  constructor(private db: Database.Database, private config: { dataDir?: string; onSettings?: () => void } = {}) {}
  private dataDir() { return this.config.dataDir ?? getDataDir() }
  private path(defaultName: string) { return join(this.dataDir(), 'config', defaultName) }

  async exportBackup(filePath?: string): Promise<BackupSummary> {
    const target = filePath ?? (await dialog.showSaveDialog({ defaultPath: join(this.dataDir(), `seaofclouds-backup-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 15)}.json.gz`), filters: [{ name: 'gzip', extensions: ['gz'] }] })).filePath
    if (!target) return { path: null, counts: {}, includesConfig: false }
    try {
      const providers = this.db.prepare('SELECT id,name,kind,protocol,base_url,model,enabled,env_map_json,created_at,updated_at FROM providers').all()
      const rows = Object.fromEntries(tables.map(table => [table, this.db.prepare(`SELECT * FROM ${table}`).all()]))
      const modelPath = this.path('models.json')
      const modelPrices = lstatSync(modelPath, { throwIfNoEntry: false })?.isFile() ? JSON.parse(readFileSync(modelPath, 'utf8')) : []
      const envelope: Envelope = { format: 'seaofclouds-backup', version: 1, exportedAt: new Date().toISOString(), config: this.currentConfig(), modelPrices, providers, tables: rows }
      const json = JSON.stringify(envelope)
      if (/"(?:ciphertext|apiKey)"\s*:|\bsk-[\w-]{6,}/i.test(json)) fail('backup.invalidFile')
      mkdirSync(join(this.dataDir(), 'config'), { recursive: true })
      const targetInfo = lstatSync(target, { throwIfNoEntry: false })
      if (targetInfo?.isSymbolicLink() || targetInfo?.isDirectory()) fail('backup.invalidFile')
      writeFileSync(target, gzipSync(Buffer.from(json), { level: 9 }), { mode: 0o600 })
      chmodSync(target, 0o600)
      return { path: target, counts: { ...Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, (value as unknown[]).length])), providers: (providers as unknown[]).length }, includesConfig: true }
    } catch (error) { if ((error as { code?: string }).code === 'backup.invalidFile') throw error; fail('backup.importFailed') }
  }

  private currentConfig() {
    const snapshot = settingsService.snapshot()
    return appConfigSchema.parse({ ...settingsService.getConfig(), schemaVersion: 1, appearance: snapshot.settings })
  }

  async importBackup(filePath?: string): Promise<BackupSummary> {
    const target = filePath ?? (await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'gzip', extensions: ['json.gz', 'gz'] }] })).filePaths[0]
    if (!target) return { path: null, counts: {}, includesConfig: false }
    try {
      const info = lstatSync(target)
      if (!info.isFile() || info.isSymbolicLink() || info.size > maxCompressed) fail('backup.invalidFile')
      let envelope: Envelope
      try {
        const raw = gunzipSync(readFileSync(target), { maxOutputLength: maxExpanded })
        if (raw.length > maxExpanded) fail('backup.invalidFile')
        envelope = JSON.parse(raw.toString('utf8')) as Envelope
      } catch { fail('backup.invalidFile') }
      if (envelope.format !== 'seaofclouds-backup' || envelope.version !== 1 || !envelope.tables || typeof envelope.tables !== 'object'
        || Object.keys(envelope.tables).some(key => !(tables as readonly string[]).includes(key)) || !Array.isArray(envelope.providers)) fail('backup.invalidFile')
      for (const [key, rows] of Object.entries(envelope.tables)) {
        if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) fail('backup.invalidFile')
        if (!(tables as readonly string[]).includes(key)) fail('backup.invalidFile')
      }
      if (envelope.providers.some(row => !row || typeof row !== 'object' || Array.isArray(row))) fail('backup.invalidFile')
      const config = appConfigSchema.safeParse(envelope.config), prices = modelPricesSchema.safeParse(envelope.modelPrices)
      if (!config.success || !prices.success) fail('backup.invalidFile')
      const counts: Record<string, number> = {}
      const transaction = this.db.transaction(() => {
        for (const table of order) {
          const rows = envelope.tables[table] ?? []
          if (!Array.isArray(rows)) fail('backup.invalidFile')
          const allowed = (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(column => column.name)
          for (const value of rows) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) fail('backup.invalidFile')
            const row = value as Record<string, unknown>, keys = Object.keys(row).filter(key => allowed.includes(key))
            if (!keys.includes('id')) fail('backup.invalidFile')
            if (!keys.length || keys.some(key => /ciphertext|apikey/i.test(key))) fail('backup.invalidFile')
            const columns = keys.map(key => `"${key}"`).join(',')
            const updates = keys.filter(key => key !== 'id').map(key => `"${key}"=excluded."${key}"`).join(',')
            this.db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${keys.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${updates || 'id=excluded.id'}`).run(...keys.map(key => row[key]) as never[])
          }
          counts[table] = rows.length
        }
        const providers = envelope.providers as Record<string, unknown>[]
        for (const row of providers) {
          const fields = ['id','name','kind','protocol','base_url','model','enabled','env_map_json','created_at','updated_at']
          if (!row || fields.some(key => !(key in row)) || Object.keys(row).some(key => /secret|ciphertext|apikey/i.test(key))) fail('backup.invalidFile')
          this.db.prepare(`INSERT INTO providers(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${fields.slice(1).map(key => `${key}=excluded.${key}`).join(',')}`).run(...fields.map(key => row[key]) as never[])
        }
        counts.providers = providers.length
      })
      transaction()
      let importedCacheDir = config.data.cache.dir
      if (importedCacheDir) {
        const info = lstatSync(importedCacheDir, { throwIfNoEntry: false })
        if (info && (!info.isDirectory() || info.isSymbolicLink())) importedCacheDir = ''
      }
      settingsService.update({ ...config.data.appearance, balance: config.data.balance, shortcuts: config.data.shortcuts,
        notifications: config.data.notifications, runtime: config.data.runtime, timeouts: config.data.timeouts,
        onboardingDone: config.data.onboardingDone, cache: { ...config.data.cache, dir: importedCacheDir } })
      this.config.onSettings?.()
      const modelPath = this.path('models.json')
      mkdirSync(join(this.dataDir(), 'config'), { recursive: true })
      const oldModelInfo = lstatSync(modelPath, { throwIfNoEntry: false })
      if (oldModelInfo?.isSymbolicLink() || oldModelInfo?.isDirectory()) fail('backup.importFailed')
      const tempPath = modelPath + '.m7a-' + randomUUID()
      writeFileSync(tempPath, `${JSON.stringify(prices.data, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
      renameSync(tempPath, modelPath)
      chmodSync(modelPath, 0o600)
      return { path: target, counts, includesConfig: true }
    } catch (error) { if ((error as { code?: string }).code === 'backup.invalidFile') throw error; fail('backup.importFailed') }
  }
}

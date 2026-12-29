import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { migrateDatabase } from '../../src/main/db'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql, m5MigrationSql, m6MigrationSql, m7DemandOutputSql } from '../../src/main/db/migrationSql'
import { describe, expect, it, vi } from 'vitest'
import { appConfigSchema, defaultAppConfig, demandInputSchema, editActionSchema, settingsPatchSchema } from '../../src/shared/schemas'
import { DEFAULT_SETTINGS, EDIT_ACTIONS } from '../../src/shared/constants'
import { PALETTE_VALUES } from '../../src/shared/palette'

vi.mock('electron', () => ({ app: { isReady: () => false } }))

describe('M9 设置契约', () => {
  it('迁移 006 与内嵌 SQL 一致，升级前备份且保留旧需求，重启幂等', () => {
    expect(readFileSync('src/main/db/migrations/006_demand_output.sql', 'utf8').trim()).toBe(m7DemandOutputSql.trim())
    const dir = mkdtempSync(join(tmpdir(), 'sof-m9-migrate-'))
    const path = join(dir, 'legacy.db')
    const sqlite = new DatabaseSync(path)
    const db = Object.assign(sqlite, { name: path, memory: false, transaction: (work: () => unknown) => () => {
      sqlite.exec('BEGIN')
      try { const result = work(); sqlite.exec('COMMIT'); return result }
      catch (error) { sqlite.exec('ROLLBACK'); throw error }
    } }) as unknown as Database.Database
    try {
      sqlite.exec(initialMigrationSql + m3MigrationSql + m4MigrationSql + m5MigrationSql + m6MigrationSql)
      sqlite.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL); INSERT INTO schema_migrations VALUES(1,''),(2,''),(3,''),(4,''),(5,'')")
      sqlite.exec("INSERT INTO demands(id,project_name,project_path,agent_name,title,requirement,status,created_at,updated_at) VALUES('old','name','project','','title','text','PENDING','','')")
      migrateDatabase(db)
      expect(sqlite.prepare("SELECT requirement,output_dir FROM demands WHERE id='old'").get()).toMatchObject({ requirement: 'text', output_dir: '' })
      expect(sqlite.prepare('SELECT MAX(version) version FROM schema_migrations').get()).toMatchObject({ version: 9 })
      const backups = readdirSync(dir).filter(name => name.startsWith('legacy.db.bak.'))
      expect(backups).toHaveLength(1)
      const backup = new DatabaseSync(join(dir, backups[0]))
      try {
        expect(backup.prepare('SELECT MAX(version) version FROM schema_migrations').get()).toMatchObject({ version: 5 })
        expect(backup.prepare('SELECT requirement FROM demands').get()).toMatchObject({ requirement: 'text' })
        expect(backup.prepare('PRAGMA table_info(demands)').all().some(row => row.name === 'output_dir')).toBe(false)
      } finally { backup.close() }
      migrateDatabase(db)
      expect(readdirSync(dir).filter(name => name.startsWith('legacy.db.bak.'))).toEqual(backups)
    } finally { sqlite.close() }
  })
  it('默认配色、侧栏、通知与币种完整', () => {
    expect(defaultAppConfig.appearance).toEqual(DEFAULT_SETTINGS)
    expect(defaultAppConfig.appearance).toMatchObject({ palette: 'mist-teal', sidebarCollapsed: false, sidebarWidth: 240 })
    expect(defaultAppConfig.appearance).not.toHaveProperty('accent')
    expect(defaultAppConfig.notifications).toEqual({ enabled: true })
    expect(defaultAppConfig.balance).toEqual({ warnThreshold: 20, currency: 'cny' })
    expect(defaultAppConfig.shortcuts.submitDemand).toBe('Ctrl+Enter')
  })
  it('读取旧配置忽略强调色和通知细项，保留其它组', () => {
    const appearance = { theme: 'light', language: 'en-US', fontSize: 18, accent: ['neon', 'blue'].join('-') }
    for (const palette of [undefined, 'invalid']) {
      const parsed = appConfigSchema.parse({ schemaVersion: 1, appearance: { ...appearance, palette },
        notifications: { onSuccess: false, onFailure: false, onAwaitingAcceptance: false },
        balance: { warnThreshold: 7 }, runtime: { agentConcurrency: 3 }, cache: { keepDays: 19 },
        network: { mode: 'custom', host: 'localhost', port: 3128 }, timeouts: { executeMs: 180000 },
      })
      expect(parsed.appearance).toEqual({ theme: 'light', language: 'en-US', fontSize: 18,
        palette: 'mist-teal', sidebarCollapsed: false, sidebarWidth: 240 })
      expect(parsed.notifications).toEqual({ enabled: true })
      expect(parsed.balance).toEqual({ warnThreshold: 7, currency: 'cny' })
      expect(parsed).toMatchObject({ runtime: { agentConcurrency: 3 }, cache: { keepDays: 19 },
        network: { host: 'localhost', port: 3128 }, timeouts: { executeMs: 180000 } })
    }
  })
  it('更新严格校验配色、侧栏、字体、币种与通知', () => {
    for (const palette of PALETTE_VALUES) expect(settingsPatchSchema.parse({ palette })).toEqual({ palette })
    for (const sidebarWidth of [200, 240, 320]) expect(settingsPatchSchema.safeParse({ sidebarWidth }).success).toBe(true)
    for (const fontSize of [10, 24]) expect(settingsPatchSchema.safeParse({ fontSize }).success).toBe(true)
    for (const currency of ['cny', 'usd']) expect(settingsPatchSchema.safeParse({ balance: { currency } }).success).toBe(true)
    for (const patch of [
      { palette: 'invalid' }, { sidebarWidth: 199 }, { sidebarWidth: 321 }, { sidebarWidth: 240.5 },
      { sidebarWidth: '240' }, { sidebarWidth: NaN }, { sidebarCollapsed: 1 }, { sidebarCollapsed: 'false' },
      { fontSize: 9 }, { fontSize: 25 }, { fontSize: 12.5 }, { balance: { currency: 'both' } },
      { notifications: { enabled: 'false' } },
    ]) expect(settingsPatchSchema.safeParse(patch).success, JSON.stringify(patch)).toBe(false)
    expect(settingsPatchSchema.parse({ notifications: { onSuccess: false } })).toEqual({ notifications: {} })
    expect(settingsPatchSchema.parse({})).toEqual({})
  })
  it('产物目录可省略，限制长度，编辑动作只有七项', () => {
    expect(demandInputSchema.parse({ outputDir: '  F:/output  ' }).outputDir).toBe('F:/output')
    expect(demandInputSchema.parse({}).outputDir).toBeUndefined()
    expect(demandInputSchema.safeParse({ outputDir: 'x'.repeat(1025) }).success).toBe(false)
    expect(EDIT_ACTIONS).toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll'])
    for (const action of EDIT_ACTIONS) expect(editActionSchema.parse(action)).toBe(action)
    for (const action of ['reload', '__proto__', null, {}, '']) expect(editActionSchema.safeParse(action).success).toBe(false)
  })
})

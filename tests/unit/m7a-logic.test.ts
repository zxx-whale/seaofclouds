import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../src/main/db'
import { BackupService } from '../../src/main/services/backupService'
import { CacheService } from '../../src/main/services/cacheService'
import { cacheSettingsSchema, defaultAppConfig, settingsPatchSchema } from '../../src/shared/schemas'
import type { CacheSettings } from '../../src/shared/types'

vi.mock('electron', () => ({ app: { isReady: () => false, getVersion: () => '1' }, nativeTheme: { shouldUseDarkColors: false }, dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() } }))
const renameMock = vi.hoisted(() => vi.fn())
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  renameMock.mockImplementation((...args: Parameters<typeof actual.rename>) => actual.rename(...args))
  return { ...actual, rename: renameMock }
})

const dirs: string[] = []
function dir() { const value = mkdtempSync(join(tmpdir(), 'm7a-')); dirs.push(value); return value }
function memoryDb() {
  const sqlite = new DatabaseSync(':memory:')
  const db = Object.assign(sqlite, { memory: true, transaction: (work: () => void) => () => {
    sqlite.exec('BEGIN'); try { work(); sqlite.exec('COMMIT') } catch (error) { sqlite.exec('ROLLBACK'); throw error }
  } }) as unknown as Database.Database
  migrateDatabase(db)
  return db
}
afterEach(() => { for (const value of dirs.splice(0)) rmSync(value, { recursive: true, force: true }); vi.clearAllMocks(); vi.unstubAllEnvs() })
const settings = (cacheDir: string): CacheSettings => ({ auto: false, keepDays: 7, maxBytes: 100, dir: cacheDir })

describe('M7a cache', () => {
  it('scan counts only ordinary files and clean is category-scoped', async () => {
    const root = dir(), getSettings = () => settings(root), service = new CacheService({ dataDir: dir(), getSettings })
    mkdirSync(join(root, 'logs', 'nested'), { recursive: true }); mkdirSync(join(root, 'sessions'), { recursive: true })
    writeFileSync(join(root, 'logs', 'nested', 'one'), '1234'); writeFileSync(join(root, 'sessions', 'two'), '12')
    const found = await service.scan()
    expect(found.categories.map(item => [item.key, item.bytes, item.files])).toEqual([['logs', 4, 1], ['sessions', 2, 1], ['responses', 0, 0], ['artifacts', 0, 0]])
    expect(await service.clean(['logs'])).toEqual({ freedBytes: 4, freedFiles: 1 })
    expect(existsSync(join(root, 'logs'))).toBe(true); expect(existsSync(join(root, 'sessions', 'two'))).toBe(true)
  })

  it('rejects equal or nested roots, migrates content, and can clean legacy logs', async () => {
    const dataDir = dir(), old = join(dataDir, 'cache'), next = join(dataDir, 'separate-cache')
    mkdirSync(join(old, 'logs'), { recursive: true }); writeFileSync(join(old, 'logs', 'a'), 'abc')
    let current = settings(''), service = new CacheService({ dataDir, getSettings: () => current })
    await expect(service.setDir({ dir: old, migrate: false, cleanOld: false })).rejects.toMatchObject({ code: 'cache.invalidDir' })
    await expect(service.setDir({ dir: join(old, 'inside'), migrate: false, cleanOld: false })).rejects.toMatchObject({ code: 'cache.invalidDir' })
    const moved = await service.setDir({ dir: next, migrate: true, cleanOld: false })
    expect(moved.migratedBytes).toBe(3); expect(readFileSync(join(next, 'logs', 'a'), 'utf8')).toBe('abc')
    mkdirSync(join(dataDir, 'logs'), { recursive: true }); writeFileSync(join(dataDir, 'logs', 'legacy'), 'x')
    // Legacy migration applies only to the default cache root.
    current = settings(''); service = new CacheService({ dataDir, getSettings: () => current })
    await service.prepare()
    expect(readFileSync(join(dataDir, 'cache', 'logs', 'legacy'), 'utf8')).toBe('x')
  })

  it('falls back to copy and unlink when a migration rename crosses volumes', async () => {
    const dataDir = dir(), old = join(dataDir, 'cache'), next = join(dataDir, 'next')
    mkdirSync(join(old, 'sessions'), { recursive: true }); writeFileSync(join(old, 'sessions', 'source'), 'cross-volume')
    const current = settings(''), service = new CacheService({ dataDir, getSettings: () => current })
    renameMock.mockRejectedValueOnce(Object.assign(new Error('cross-device'), { code: 'EXDEV' }))
    const result = await service.setDir({ dir: next, migrate: true, cleanOld: false })
    expect(result.migratedBytes).toBe(12)
    expect(readFileSync(join(next, 'sessions', 'source'), 'utf8')).toBe('cross-volume')
    expect(existsSync(join(old, 'sessions', 'source'))).toBe(false)
  })

  it('does not follow category symlinks and auto-cleans by age and size', async () => {
    const root = dir(), outside = dir(); let current: CacheSettings = { auto: true, keepDays: 2, maxBytes: 3, dir: root }
    const service = new CacheService({ dataDir: dir(), getSettings: () => current, now: () => new Date('2026-12-25T00:00:00Z') })
    mkdirSync(join(root, 'logs'), { recursive: true }); mkdirSync(join(root, 'sessions'), { recursive: true }); mkdirSync(join(outside, 'safe'))
    writeFileSync(join(outside, 'safe', 'stay'), 'secret'); symlinkSync(outside, join(root, 'logs', 'link'), 'dir')
    writeFileSync(join(root, 'logs', 'old'), '12345'); utimesSync(join(root, 'logs', 'old'), new Date('2026-12-01'), new Date('2026-12-01'))
    writeFileSync(join(root, 'sessions', 'new'), '1234')
    const result = await service.autoClean()
    expect(result.freedBytes).toBe(9); expect(existsSync(join(outside, 'safe', 'stay'))).toBe(true)
  })
})

describe('M7a backup and settings schemas', () => {
  it('round-trips whitelisted database records without provider secrets', async () => {
    const dataDir = dir(), db = memoryDb()
    db.prepare("INSERT INTO providers(id,name,kind,protocol,created_at,updated_at) VALUES('p','Provider','custom','openai','now','now')").run()
    db.prepare("INSERT INTO provider_secrets(provider_id,ciphertext,updated_at) VALUES('p','ciphertext-secret','now')").run()
    db.prepare("INSERT INTO projects(id,name,path,created_at,updated_at) VALUES('project','Project','/tmp/project','now','now')").run()
    const service = new BackupService(db as unknown as Database.Database, { dataDir })
    const backup = join(dataDir, 'backup.json.gz'), summary = await service.exportBackup(backup)
    expect(summary.includesConfig).toBe(true)
    const { gunzipSync } = await import('node:zlib'), json = gunzipSync(readFileSync(backup)).toString('utf8')
    expect(json).not.toContain('ciphertext-secret'); expect(json).not.toContain('"provider_secrets"')
    expect(json).not.toContain('modelPrices')
    db.prepare("DELETE FROM projects WHERE id='project'").run()
    await service.importBackup(backup)
    expect(db.prepare("SELECT id FROM projects WHERE id='project'").get()).toBeTruthy()
    expect(db.prepare("SELECT ciphertext FROM provider_secrets WHERE provider_id='p'").get()).toEqual({ ciphertext: 'ciphertext-secret' })
    db.close()
  })

  it('rejects malformed gzip and invalid cache settings', async () => {
    const dataDir = dir(), db = memoryDb()
    const service = new BackupService(db, { dataDir }), bad = join(dataDir, 'bad.gz')
    writeFileSync(bad, 'not gzip')
    await expect(service.importBackup(bad)).rejects.toMatchObject({ code: 'backup.invalidFile' })
    const { gzipSync } = await import('node:zlib'), invalid = join(dataDir, 'schema.json.gz')
    writeFileSync(invalid, gzipSync(Buffer.from(JSON.stringify({ format: 'seaofclouds-backup', version: 1, tables: {}, providers: [], config: {}, modelPrices: [] }))))
    await expect(service.importBackup(invalid)).rejects.toMatchObject({ code: 'backup.invalidFile' })
    const tooLarge = join(dataDir, 'large.gz'); writeFileSync(tooLarge, Buffer.alloc(20 * 1024 * 1024 + 1))
    await expect(service.importBackup(tooLarge)).rejects.toMatchObject({ code: 'backup.invalidFile' })
    expect(cacheSettingsSchema.safeParse({ auto: false, keepDays: 0, maxBytes: 5, dir: '' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ cache: { dir: 'relative/path' } }).success).toBe(false)
    db.close()
  })

  it('ignores a legacy modelPrices field when importing an old backup', async () => {
    const dataDir = dir(), db = memoryDb(), service = new BackupService(db, { dataDir })
    const { gzipSync } = await import('node:zlib'), input = join(dataDir, 'legacy.json.gz')
    const envelope = { format: 'seaofclouds-backup', version: 1, exportedAt: new Date().toISOString(), config: defaultAppConfig,
      modelPrices: [{ model: 'alpha', input: 2, output: 4, cached: 0.5 }], providers: [],
      tables: { projects: [{ id: 'legacy', name: 'Legacy', path: '/tmp/legacy', created_at: 'now', updated_at: 'now' }] } }
    writeFileSync(input, gzipSync(Buffer.from(JSON.stringify(envelope))))
    const summary = await service.importBackup(input)
    expect(summary.includesConfig).toBe(true)
    expect(db.prepare("SELECT id FROM projects WHERE id='legacy'").get()).toBeTruthy()
    // 程序不再读写 models.json：旧备份里的单价字段被忽略且不落盘。
    expect(existsSync(join(dataDir, 'config', 'models.json'))).toBe(false)
    db.close()
  })

  it('rolls back all database rows when a later table violates a foreign key', async () => {
    const dataDir = dir(), db = memoryDb(), service = new BackupService(db, { dataDir })
    const { gzipSync } = await import('node:zlib'), input = join(dataDir, 'rollback.json.gz')
    const envelope = { format: 'seaofclouds-backup', version: 1, exportedAt: new Date().toISOString(), config: defaultAppConfig,
      modelPrices: [], providers: [], tables: { projects: [{ id: 'temporary', name: 'Temporary', path: '/tmp', created_at: 'now', updated_at: 'now' }],
        plans: [{ id: 'broken', demand_id: 'missing-demand', version: 1, created_at: 'now' }] } }
    writeFileSync(input, gzipSync(Buffer.from(JSON.stringify(envelope))))
    await expect(service.importBackup(input)).rejects.toMatchObject({ code: 'backup.importFailed' })
    expect(db.prepare("SELECT id FROM projects WHERE id='temporary'").get()).toBeUndefined()
    db.close()
  })
})

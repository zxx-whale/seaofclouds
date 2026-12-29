import Database from 'better-sqlite3'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql, m5MigrationSql, m6MigrationSql, m7DemandOutputSql, m10KnowledgeSql, m10KbV2Sql, m10MarksSql } from './migrationSql'

export function getDataDir(): string {
  if (process.env.SOF_DATA_DIR) return process.env.SOF_DATA_DIR
  return app.isReady() ? join(app.getPath('userData'), 'data') : join(process.cwd(), '.data')
}

export function getDatabasePath(): string {
  return join(getDataDir(), 'seaofclouds.db')
}

/** 只从应用自身目录加载脚本，打包时回退到内嵌 SQL。 */
function migrations() {
  const scripts = new Map([
    [1, initialMigrationSql], [2, m3MigrationSql], [3, m4MigrationSql], [4, m5MigrationSql],
    [5, m6MigrationSql], [6, m7DemandOutputSql], [7, m10KnowledgeSql], [8, m10KbV2Sql],
    [9, m10MarksSql],
  ])
  const dir = join(__dirname, 'migrations')
  if (existsSync(dir)) {
    for (const file of readdirSync(dir)) {
      const match = /^(\d+)_.*\.sql$/.exec(file)
      if (match) scripts.set(Number(match[1]), readFileSync(join(dir, file), 'utf8'))
    }
  }
  return Array.from(scripts).sort(([a], [b]) => a - b)
}

export function openDatabase(): Database.Database {
  const dataDir = getDataDir()
  mkdirSync(dataDir, { recursive: true })
  const db = new Database(getDatabasePath())
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrateDatabase(db)
  return db
}

export function migrateDatabase(db: Database.Database): void {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
  const applied = tables.some(t => t.name === 'schema_migrations')
    ? db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[] : []
  const pending = migrations().filter(([v]) => !applied.some(row => row.version === v))
  if (!pending.length) return
  // VACUUM INTO 包含尚未从 WAL 写回主库的已提交数据。
  if (tables.length && db.name && !db.memory) {
    db.prepare('VACUUM INTO ?').run(`${db.name}.bak.${Date.now()}`)
  }
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  for (const [version, sql] of pending) {
    db.transaction(() => {
      db.exec(sql)
      db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)').run(version, new Date().toISOString())
    })()
  }
}

export function closeDatabase(db: Database.Database): void {
  if (db.open) db.close()
}

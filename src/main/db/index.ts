import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { initialMigrationSql } from './migrationSql'

export function getDataDir(): string {
  if (process.env.SOF_DATA_DIR) return process.env.SOF_DATA_DIR
  return app.isReady() ? join(app.getPath('userData'), 'data') : join(process.cwd(), '.data')
}

export function getDatabasePath(): string {
  return join(getDataDir(), 'seaofclouds.db')
}

function getMigrationSql(): string {
  const candidates = [
    join(__dirname, 'migrations', '001_initial.sql'),
    join(process.cwd(), 'src', 'main', 'db', 'migrations', '001_initial.sql'),
  ]
  const file = candidates.find(existsSync)
  return file ? readFileSync(file, 'utf8') : initialMigrationSql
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
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>
  if (applied.some((row) => row.version === 1)) return
  if (existsSync(getDatabasePath()) && statSync(getDatabasePath()).size > 0) {
    copyFileSync(getDatabasePath(), `${getDatabasePath()}.bak.${Date.now()}`)
  }
  const apply = db.transaction(() => {
    db.exec(getMigrationSql())
    db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)').run(1, new Date().toISOString())
  })
  apply()
}

export function closeDatabase(db: Database.Database): void {
  if (db.open) db.close()
}

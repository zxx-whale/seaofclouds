import { safeStorage } from 'electron'
import type Database from 'better-sqlite3'
export { maskKey } from './secretUtils'
import { maskKey } from './secretUtils'

export class SecretService {
  constructor(private readonly db: Database.Database) {}

  save(providerId: string, value: string): void {
    if (!safeStorage.isEncryptionAvailable()) throw Object.assign(new Error('secure storage unavailable'), { code: 'secret.unavailable' })
    const ciphertext = safeStorage.encryptString(value).toString('base64')
    this.db.prepare(`INSERT INTO provider_secrets(provider_id,ciphertext,updated_at) VALUES(?,?,?)
      ON CONFLICT(provider_id) DO UPDATE SET ciphertext=excluded.ciphertext,updated_at=excluded.updated_at`).run(providerId, ciphertext, new Date().toISOString())
  }

  isAvailable(): boolean { return safeStorage.isEncryptionAvailable() }

  read(providerId: string): string | null {
    const row = this.db.prepare('SELECT ciphertext FROM provider_secrets WHERE provider_id=?').get(providerId) as { ciphertext: string } | undefined
    if (!row || !safeStorage.isEncryptionAvailable()) return null
    try { return safeStorage.decryptString(Buffer.from(row.ciphertext, 'base64')) } catch { return null }
  }

  has(providerId: string): boolean { return Boolean(this.db.prepare('SELECT provider_id FROM provider_secrets WHERE provider_id=?').get(providerId)) }

  remove(providerId: string): void { this.db.prepare('DELETE FROM provider_secrets WHERE provider_id=?').run(providerId) }
}

import { ipcMain, nativeTheme, webContents } from 'electron'
import { z } from 'zod'
import type Database from 'better-sqlite3'
import { M7_CHANNELS } from '../../shared/constants'
import type { CacheCategory } from '../../shared/types'
import { getDataDir } from '../db'
import { fail, ok } from '../services/apiResult'
import { BackupService } from '../services/backupService'
import { CacheService } from '../services/cacheService'
import { settingsService } from '../services/settingsService'
import { applyWindowTheme, updateWindowTitle } from '../window'

function broadcastSettings() {
  nativeTheme.themeSource = settingsService.get().theme
  const snapshot = settingsService.snapshot()
  applyWindowTheme(snapshot.resolvedTheme)
  updateWindowTitle()
  for (const contents of webContents.getAllWebContents()) if (!contents.isDestroyed()) contents.send('settings.updated', snapshot)
}

export function registerM7Ipc(db: Database.Database) {
  const cache = new CacheService({ dataDir: getDataDir(), getSettings: () => settingsService.getCacheSettings() })
  const backup = new BackupService(db, { dataDir: getDataDir(), onSettings: broadcastSettings })
  const handle = (work: () => unknown | Promise<unknown>) => Promise.resolve().then(work).then(ok).catch(error => {
    const code = (error as { code?: string })?.code
    if (code === 'cache.invalidDir' || code === 'cache.cleanFailed' || code === 'backup.invalidFile' || code === 'backup.importFailed') return fail(code)
    return fail('unknown')
  })
  ipcMain.handle(M7_CHANNELS.cacheScan, () => handle(() => cache.scan()))
  ipcMain.handle(M7_CHANNELS.cacheClean, (_event, input: unknown) => handle(async () => {
    const parsed = z.union([z.literal('all'), z.array(z.enum(['logs', 'sessions', 'responses', 'artifacts'])).min(1).transform(items => [...new Set(items)])]).parse(input)
    return cache.clean(parsed as CacheCategory[] | 'all')
  }))
  ipcMain.handle(M7_CHANNELS.cacheSetDir, (_event, input: unknown) => handle(async () => {
    const parsedInput = z.object({ dir: z.string().trim().min(1).max(1000), migrate: z.boolean(), cleanOld: z.boolean() }).safeParse(input)
    if (!parsedInput.success) throw Object.assign(new Error('invalid cache directory'), { code: 'cache.invalidDir' })
    const result = await cache.setDir(parsedInput.data)
    settingsService.update({ cache: { dir: result.dir } })
    broadcastSettings()
    return result
  }))
  ipcMain.handle(M7_CHANNELS.backupExport, (_event, path?: string) => handle(() => backup.exportBackup(path)))
  ipcMain.handle(M7_CHANNELS.backupImport, (_event, path?: string) => handle(() => backup.importBackup(path)))
  return cache
}

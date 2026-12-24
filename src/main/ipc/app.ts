import { dialog, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { translate, type MessageKey } from '../../shared/i18n'
import { formatDateTime } from '../../shared/i18n/format'
import { fail, ok } from '../services/apiResult'
import { buildDiagnostics } from '../services/diagnostics'
import { i18nService } from '../services/i18nService'

export function registerAppIpc(db: Database.Database): void {
  ipcMain.handle(M2_IPC_CHANNELS.appExportDiagnostics, async () => {
    try {
      const stamp = formatDateTime('zh-CN', new Date()).replace(/[-:]/g, '').replace(' ', '-')
      const { canceled, filePath } = await dialog.showSaveDialog({
        defaultPath: `seaofclouds-diagnostics-${stamp}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (canceled || !filePath) return ok(null)
      await writeFile(filePath, JSON.stringify(buildDiagnostics(db), null, 2), { mode: 0o600 })
      return ok({ path: filePath })
    } catch { return fail('unknown') }
  })
  ipcMain.handle(M2_IPC_CHANNELS.appPickFolder, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'], title: translate(i18nService.getLocale(), 'dialog.pickFolder.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle(M2_IPC_CHANNELS.appPickFile, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], title: translate(i18nService.getLocale(), 'dialog.pickFile.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
}

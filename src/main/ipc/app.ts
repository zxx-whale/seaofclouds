import { z } from 'zod'
import { app, dialog, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { editActionSchema } from '../../shared/schemas'
import { translate, type MessageKey } from '../../shared/i18n'
import { formatDateTime } from '../../shared/i18n/format'
import { fail, ok } from '../services/apiResult'
import { buildDiagnostics } from '../services/diagnostics'
import { i18nService } from '../services/i18nService'

export function registerAppIpc(db: Database.Database): void {
  ipcMain.handle(M2_IPC_CHANNELS.appEdit, (event, input: unknown) => {
    const action = editActionSchema.safeParse(input)
    if (!action.success) return fail('unknown')
    // 只调用白名单内的编辑方法，禁止渲染层执行任意 webContents 方法。
    try { event.sender[action.data](); return ok(undefined) } catch { return fail('unknown') }
  })
  ipcMain.handle(M2_IPC_CHANNELS.appQuit, () => { app.quit(); return ok(undefined) })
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
  ipcMain.handle(M2_IPC_CHANNELS.appPickFolder, async (_event, input: unknown) => {
    const options = z.object({ title: z.string().trim().min(1).max(200).optional() }).optional().safeParse(input)
    const title = options.success ? options.data?.title : undefined
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'], title: title ?? translate(i18nService.getLocale(), 'dialog.pickFolder.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle(M2_IPC_CHANNELS.appPickFile, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], title: translate(i18nService.getLocale(), 'dialog.pickFile.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
}

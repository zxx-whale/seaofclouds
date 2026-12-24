import { dialog, ipcMain } from 'electron'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { translate, type MessageKey } from '../../shared/i18n'
import { i18nService } from '../services/i18nService'

export function registerAppIpc(): void {
  ipcMain.handle(M2_IPC_CHANNELS.appPickFolder, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'], title: translate(i18nService.getLocale(), 'dialog.pickFolder.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle(M2_IPC_CHANNELS.appPickFile, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], title: translate(i18nService.getLocale(), 'dialog.pickFile.title' as MessageKey) })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
}

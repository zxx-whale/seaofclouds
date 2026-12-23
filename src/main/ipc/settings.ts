import { ipcMain, webContents, type IpcMainInvokeEvent } from 'electron'
import { SETTINGS_GET_CHANNEL, SETTINGS_UPDATED_EVENT, SETTINGS_UPDATE_CHANNEL } from '../../shared/constants'
import { settingsPatchSchema } from '../../shared/schemas'
import type { AppSettings } from '../../shared/types'
import { i18nService } from '../services/i18nService'
import { settingsService } from '../services/settingsService'

export type SettingsChangedHandler = (snapshot: ReturnType<typeof settingsService.snapshot>) => void

export function registerSettingsIpc(onChanged: SettingsChangedHandler): void {
  ipcMain.handle(SETTINGS_GET_CHANNEL, () => settingsService.snapshot())
  ipcMain.handle(SETTINGS_UPDATE_CHANNEL, (_event: IpcMainInvokeEvent, patch: Partial<AppSettings>) => {
    const safePatch = settingsPatchSchema.parse(patch)
    const settings = settingsService.update(safePatch)
    i18nService.setLocale(settings.language)
    const snapshot = settingsService.snapshot()
    onChanged(snapshot)
    for (const contents of webContents.getAllWebContents()) {
      contents.send(SETTINGS_UPDATED_EVENT, snapshot)
    }
    return snapshot
  })
}

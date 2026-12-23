import { contextBridge, ipcRenderer } from 'electron'
import { SETTINGS_GET_CHANNEL, SETTINGS_UPDATED_EVENT, SETTINGS_UPDATE_CHANNEL } from '../shared/constants'
import type { AppSettings, SettingsSnapshot } from '../shared/types'
import type { SeaOfCloudsApi } from './api'

const api: SeaOfCloudsApi = {
  settings: {
    get: () => ipcRenderer.invoke(SETTINGS_GET_CHANNEL) as Promise<SettingsSnapshot>,
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(SETTINGS_UPDATE_CHANNEL, patch) as Promise<SettingsSnapshot>,
  },
  onSettingsUpdated: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: SettingsSnapshot) => callback(snapshot)
    ipcRenderer.on(SETTINGS_UPDATED_EVENT, listener)
    return () => ipcRenderer.removeListener(SETTINGS_UPDATED_EVENT, listener)
  },
}

contextBridge.exposeInMainWorld('api', api)

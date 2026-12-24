import { contextBridge, ipcRenderer } from 'electron'
import { M2_IPC_CHANNELS, SETTINGS_GET_CHANNEL, SETTINGS_UPDATED_EVENT, SETTINGS_UPDATE_CHANNEL } from '../shared/constants'
import type { AgentDto, AgentTestResult, ApiResult, AppSettings, ProjectDto, ProjectPatch, ProviderDto, ProviderInput, ProviderTestInput, ProviderTestResult, SettingsSnapshot } from '../shared/types'
import type { SeaOfCloudsApi } from './api'

const api: SeaOfCloudsApi = {
  settings: {
    get: () => ipcRenderer.invoke(SETTINGS_GET_CHANNEL) as Promise<SettingsSnapshot>,
    update: (patch: Partial<AppSettings>) => ipcRenderer.invoke(SETTINGS_UPDATE_CHANNEL, patch) as Promise<SettingsSnapshot>,
  },
  app: {
    pickFolder: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appPickFolder) as Promise<string | null>,
    pickFile: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appPickFile) as Promise<string | null>,
  },
  projects: {
    list: () => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsList) as Promise<ApiResult<ProjectDto[]>>,
    add: (path: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsAdd, path) as Promise<ApiResult<ProjectDto>>,
    update: (id: string, patch: ProjectPatch) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsUpdate, id, patch) as Promise<ApiResult<ProjectDto>>,
    remove: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsRemove, id) as Promise<ApiResult<{ id: string }>>,
    checkPaths: () => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsCheckPaths) as Promise<ApiResult<ProjectDto[]>>,
    detectGit: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsDetectGit, id) as Promise<ApiResult<{ branch: string | null }>>,
  },
  agents: {
    list: () => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsList) as Promise<ApiResult<AgentDto[]>>,
    detect: () => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsDetect) as Promise<ApiResult<AgentDto[]>>,
    addManual: (path: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsAddManual, path) as Promise<ApiResult<AgentDto>>,
    test: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsTest, id) as Promise<ApiResult<AgentTestResult>>,
    setEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsSetEnabled, id, enabled) as Promise<ApiResult<AgentDto>>,
    setPermissions: (id, permissions) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsSetPermissions, id, permissions) as Promise<ApiResult<AgentDto>>,
    setDefault: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsSetDefault, id) as Promise<ApiResult<AgentDto>>,
    remove: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsRemove, id) as Promise<ApiResult<{ id: string }>>,
  },
  providers: {
    list: () => ipcRenderer.invoke(M2_IPC_CHANNELS.providersList) as Promise<ApiResult<ProviderDto[]>>,
    save: (input: ProviderInput) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersSave, input) as Promise<ApiResult<ProviderDto>>,
    remove: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersRemove, id) as Promise<ApiResult<{ id: string }>>,
    test: (input: ProviderTestInput) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersTest, input) as Promise<ApiResult<ProviderTestResult>>,
    fetchModels: (input: ProviderTestInput) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersFetchModels, input) as Promise<ApiResult<string[]>>,
    envAvailable: (keys) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersEnvAvailable, keys) as Promise<ApiResult<Record<string, boolean>>>,
  },
  onSettingsUpdated: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: SettingsSnapshot) => callback(snapshot)
    ipcRenderer.on(SETTINGS_UPDATED_EVENT, listener)
    return () => ipcRenderer.removeListener(SETTINGS_UPDATED_EVENT, listener)
  },
}

contextBridge.exposeInMainWorld('api', api)

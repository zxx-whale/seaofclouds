import { contextBridge, ipcRenderer } from 'electron'
import { M3_CHANNELS as channels, M3_EVENTS } from '../shared/constants'
import { M2_IPC_CHANNELS, SETTINGS_GET_CHANNEL, SETTINGS_UPDATED_EVENT, SETTINGS_UPDATE_CHANNEL } from '../shared/constants'
import type { AgentDto, AgentTestResult, ApiResult, SettingsPatch, ProjectDto, ProjectPatch, ProviderDto, ProviderInput, ProviderTestInput, ProviderTestResult, SettingsSnapshot } from '../shared/types'
import type { SeaOfCloudsApi } from './api'

function subscribe<T>(channel: string, callback: (payload: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => { ipcRenderer.removeListener(channel, listener) }
}

const api: SeaOfCloudsApi = {
  demands: {
    create: input => ipcRenderer.invoke(channels.create, input),
    list: () => ipcRenderer.invoke(channels.list),
    get: id => ipcRenderer.invoke(channels.get, id),
    approvePlan: id => ipcRenderer.invoke(channels.approvePlan, id),
    rejectPlan: (id, reason) => ipcRenderer.invoke(channels.rejectPlan, id, reason),
    abort: id => ipcRenderer.invoke(channels.abort, id),
    retry: id => ipcRenderer.invoke(channels.retry, id),
    cancelQueued: id => ipcRenderer.invoke(channels.cancelQueued, id),
    accept: id => ipcRenderer.invoke(channels.accept, id),
    rejectAcceptance: (id, reason) => ipcRenderer.invoke(channels.rejectAcceptance, id, reason),
    getLogs: (id, options) => ipcRenderer.invoke(channels.getLogs, id, options),
    getDiff: id => ipcRenderer.invoke(channels.getDiff, id),
    rollback: id => ipcRenderer.invoke(channels.rollback, id),
  },
  permissions: { respond: (id, allowed) => ipcRenderer.invoke(channels.respond, id, allowed) },
  onDemandUpdated: cb => subscribe(M3_EVENTS.updated, cb),
  onDemandLog: cb => subscribe(M3_EVENTS.log, cb),
  onPermissionRequested: cb => subscribe(M3_EVENTS.permission, cb),
  settings: {
    get: () => ipcRenderer.invoke(SETTINGS_GET_CHANNEL) as Promise<SettingsSnapshot>,
    update: (patch: SettingsPatch) => ipcRenderer.invoke(SETTINGS_UPDATE_CHANNEL, patch) as Promise<SettingsSnapshot>,
  },
  app: {
    exportDiagnostics: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appExportDiagnostics),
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
    setRoles: (id, roles) => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsSetRoles, id, roles),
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

import { contextBridge, ipcRenderer } from 'electron'
import { KB_EVENT, KB_FIND_EVENT, M10_CHANNELS as knowledge } from '../shared/constants'
import { M6_CHANNELS, M7_CHANNELS, M7B_CHANNELS, UPDATE_STATE_EVENT } from '../shared/constants'
import { M5_CHANNELS as automation, M5_EVENT } from '../shared/constants'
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
  knowledge: {
    sources: {
      list: () => ipcRenderer.invoke(knowledge.sourcesList),
      add: input => ipcRenderer.invoke(knowledge.sourceAdd, input),
      update: (id, patch) => ipcRenderer.invoke(knowledge.sourceUpdate, id, patch),
      remove: id => ipcRenderer.invoke(knowledge.sourceRemove, id),
      scan: id => ipcRenderer.invoke(knowledge.sourceScan, id),
    },
    docs: { list: (query = {}) => ipcRenderer.invoke(knowledge.docsList, query) },
    marks: {
      list: docId => ipcRenderer.invoke(knowledge.marksList, docId),
      save: input => ipcRenderer.invoke(knowledge.marksSave, input),
      remove: id => ipcRenderer.invoke(knowledge.marksRemove, id),
      export: input => ipcRenderer.invoke(knowledge.marksExport, input),
    },
    search: query => ipcRenderer.invoke(knowledge.search, query),
    getDoc: docId => ipcRenderer.invoke(knowledge.docGet, { docId }),
    openReader: (docId, sectionId) => ipcRenderer.invoke(knowledge.openReader, { docId, sectionId }),
    openDir: id => ipcRenderer.invoke(knowledge.openDir, id),
    openLink: href => ipcRenderer.invoke(knowledge.openLink, { href }),
    find: input => ipcRenderer.invoke(knowledge.find, input),
    findStop: () => ipcRenderer.invoke(knowledge.findStop),
    onUpdated: cb => subscribe(KB_EVENT, cb),
    onFind: cb => subscribe(KB_FIND_EVENT, cb),
  },
  balance: { usage: (providerId, days) => ipcRenderer.invoke(M6_CHANNELS.balanceUsage, { providerId, days }) },
  cache: {
    scan: () => ipcRenderer.invoke(M7_CHANNELS.cacheScan),
    clean: categories => ipcRenderer.invoke(M7_CHANNELS.cacheClean, categories),
    setDir: input => ipcRenderer.invoke(M7_CHANNELS.cacheSetDir, input),
  },
  backup: {
    export: () => ipcRenderer.invoke(M7_CHANNELS.backupExport),
    import: () => ipcRenderer.invoke(M7_CHANNELS.backupImport),
  },
  usage: {
    summary: days => ipcRenderer.invoke(M6_CHANNELS.usageSummary, days),
    balanceQuery: () => ipcRenderer.invoke(M6_CHANNELS.balanceQuery),
  },
  automation: {
    listJobs: () => ipcRenderer.invoke(automation.jobsList),
    saveJob: input => ipcRenderer.invoke(automation.jobSave, input),
    removeJob: id => ipcRenderer.invoke(automation.jobRemove, id),
    setJobEnabled: (id, enabled) => ipcRenderer.invoke(automation.jobSetEnabled, id, enabled),
    getJobRuns: id => ipcRenderer.invoke(automation.jobRuns, id),
    getMissed: () => ipcRenderer.invoke(automation.missedGet),
    resolveMissed: run => ipcRenderer.invoke(automation.missedResolve, run),
    listTemplates: () => ipcRenderer.invoke(automation.templatesList),
    saveTemplate: input => ipcRenderer.invoke(automation.templateSave, input),
    removeTemplate: id => ipcRenderer.invoke(automation.templateRemove, id),
    runFlow: input => ipcRenderer.invoke(automation.flowRun, input),
    listFlowRuns: () => ipcRenderer.invoke(automation.flowList),
    confirmFlow: (id, allow) => ipcRenderer.invoke(automation.flowConfirm, id, allow),
    resumeFlow: id => ipcRenderer.invoke(automation.flowResume, id),
    getStatus: () => ipcRenderer.invoke(automation.status),
    pauseAll: paused => ipcRenderer.invoke(automation.pauseAll, paused),
  },
  onAutomationUpdated: cb => subscribe(M5_EVENT, cb),
  demands: {
    create: input => ipcRenderer.invoke(channels.create, input),
    list: () => ipcRenderer.invoke(channels.list),
    get: id => ipcRenderer.invoke(channels.get, id),
    getAttachment: id => ipcRenderer.invoke(channels.getAttachment, id),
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
    edit: action => ipcRenderer.invoke(M2_IPC_CHANNELS.appEdit, action),
    quit: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appQuit),
    exportDiagnostics: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appExportDiagnostics),
    pickFolder: options => ipcRenderer.invoke(M2_IPC_CHANNELS.appPickFolder, options) as Promise<string | null>,
    pickFile: () => ipcRenderer.invoke(M2_IPC_CHANNELS.appPickFile) as Promise<string | null>,
  },
  projects: {
    readReadme: id => ipcRenderer.invoke(M2_IPC_CHANNELS.readme, id),
    list: () => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsList) as Promise<ApiResult<ProjectDto[]>>,
    add: (path: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsAdd, path) as Promise<ApiResult<ProjectDto>>,
    update: (id: string, patch: ProjectPatch) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsUpdate, id, patch) as Promise<ApiResult<ProjectDto>>,
    remove: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsRemove, id) as Promise<ApiResult<{ id: string }>>,
    checkPaths: () => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsCheckPaths) as Promise<ApiResult<ProjectDto[]>>,
    detectGit: (id: string) => ipcRenderer.invoke(M2_IPC_CHANNELS.projectsDetectGit, id) as Promise<ApiResult<{ branch: string | null }>>,
  },
  agents: {
    list: () => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsList) as Promise<ApiResult<AgentDto[]>>,
    check: () => ipcRenderer.invoke(M2_IPC_CHANNELS.agentsCheck) as Promise<ApiResult<AgentDto[]>>,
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
    setEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke(M2_IPC_CHANNELS.providersSetEnabled, id, enabled) as Promise<ApiResult<ProviderDto>>,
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
  updates: {
    getState: () => ipcRenderer.invoke(M7B_CHANNELS.updateGetState),
    check: () => ipcRenderer.invoke(M7B_CHANNELS.updateCheck),
    download: () => ipcRenderer.invoke(M7B_CHANNELS.updateDownload),
    install: () => ipcRenderer.invoke(M7B_CHANNELS.updateInstall),
  },
  onUpdateState: callback => subscribe(UPDATE_STATE_EVENT, callback),
  network: {
    resolveProxy: url => ipcRenderer.invoke(M7B_CHANNELS.networkResolveProxy, url),
  },
}

contextBridge.exposeInMainWorld('api', api)

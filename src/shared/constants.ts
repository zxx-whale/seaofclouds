import { DEFAULT_PALETTE } from './palette'

export const SIDEBAR_DEFAULT = 240
export const SIDEBAR_MIN = 200
export const SIDEBAR_MAX = 320
export const SIDEBAR_STEP = 8
export const SIDEBAR_COLLAPSED_WIDTH = 56
export const EDIT_ACTIONS = ['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll'] as const

export const APP_NAME = 'seaofclouds'
export const SCHEMA_VERSION = 3
export const SETTINGS_UPDATED_EVENT = 'settings.updated'
export const SETTINGS_GET_CHANNEL = 'settings:get'
export const SETTINGS_UPDATE_CHANNEL = 'settings:update'

export const M2_IPC_CHANNELS = {
  appEdit: 'app:edit',
  appQuit: 'app:quit',
  readme: 'projects:readme',
  appPickFolder: 'app:pickFolder',
  appPickFile: 'app:pickFile',
  appExportDiagnostics: 'app:exportDiagnostics',
  projectsList: 'projects:list',
  projectsAdd: 'projects:add',
  projectsUpdate: 'projects:update',
  projectsRemove: 'projects:remove',
  projectsCheckPaths: 'projects:checkPaths',
  projectsDetectGit: 'projects:detectGit',
  agentsList: 'agents:list',
  agentsCheck: 'agents:check',
  agentsDetect: 'agents:detect',
  agentsAddManual: 'agents:addManual',
  agentsTest: 'agents:test',
  agentsSetEnabled: 'agents:setEnabled',
  agentsSetPermissions: 'agents:setPermissions',
  agentsSetRoles: 'agents:setRoles',
  agentsSetDefault: 'agents:setDefault',
  agentsRemove: 'agents:remove',
  providersList: 'providers:list',
  providersSave: 'providers:save',
  providersSetEnabled: 'providers:setEnabled',
  providersRemove: 'providers:remove',
  providersTest: 'providers:test',
  providersFetchModels: 'providers:fetchModels',
  providersEnvAvailable: 'providers:envAvailable',
} as const

export const AGENT_KINDS = ['claude-code', 'codex', 'opencode', 'dsh', 'workbuddy', 'hermes', 'custom'] as const
export type AgentKind = (typeof AGENT_KINDS)[number]

export const DEFAULT_SETTINGS = {
  theme: 'dark',
  palette: DEFAULT_PALETTE,
  sidebarCollapsed: false,
  sidebarWidth: SIDEBAR_DEFAULT,
  fontSize: 14,
  language: 'system',
} as const

export type Theme = keyof typeof THEME_VALUES
export const THEME_VALUES = { light: true, dark: true, system: true } as const
export type FontSize = number
export type AppLanguage = 'system' | 'zh-CN' | 'en-US'

export const STATUS_VALUES = ['PENDING', 'PLAN_REVIEW', 'RUNNING', 'AWAITING_ACCEPTANCE', 'SUCCESS', 'FAILED', 'ABORTED'] as const
export type DemandStatus = (typeof STATUS_VALUES)[number]

export const M3_EVENTS = { updated: 'demand.updated', log: 'demand.log', permission: 'permission.requested' } as const
export const M3_CHANNELS = {
  create: 'demands:create', list: 'demands:list', get: 'demands:get', getAttachment: 'demands:getAttachment',
  approvePlan: 'demands:approvePlan', rejectPlan: 'demands:rejectPlan',
  abort: 'demands:abort', retry: 'demands:retry', cancelQueued: 'demands:cancelQueued',
  accept: 'demands:accept', rejectAcceptance: 'demands:rejectAcceptance',
  getLogs: 'demands:getLogs', getDiff: 'demands:getDiff', rollback: 'demands:rollback',
  respond: 'permissions:respond',
} as const

export const M5_CHANNELS = {
  jobsList: 'automation:jobs:list', jobSave: 'automation:jobs:save', jobRemove: 'automation:jobs:remove',
  jobSetEnabled: 'automation:jobs:setEnabled', jobRuns: 'automation:jobs:runs',
  missedGet: 'automation:missed:get', missedResolve: 'automation:missed:resolve',
  templatesList: 'automation:templates:list', templateSave: 'automation:templates:save', templateRemove: 'automation:templates:remove',
  flowRun: 'automation:flows:run', flowList: 'automation:flows:list', flowConfirm: 'automation:flows:confirm', flowResume: 'automation:flows:resume',
  status: 'automation:status', pauseAll: 'automation:pauseAll',
} as const
export const M5_EVENT = 'automation.updated' as const

export const M6_CHANNELS = {
  usageSummary: 'usage:summary',
  balanceQuery: 'balance:query', balanceUsage: 'balance:usage',
} as const

export const M7_CHANNELS = {
  cacheScan: 'cache:scan', cacheClean: 'cache:clean', cacheSetDir: 'cache:setDir',
  backupExport: 'backup:export', backupImport: 'backup:import',
} as const

export const M7B_CHANNELS = {
  updateGetState: 'update:getState',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  networkResolveProxy: 'network:resolveProxy',
} as const
export const UPDATE_STATE_EVENT = 'update.state' as const

export const M10_CHANNELS = {
  sourcesList: 'kb:sources:list', sourceAdd: 'kb:sources:add', sourceUpdate: 'kb:sources:update',
  sourceRemove: 'kb:sources:remove', sourceScan: 'kb:sources:scan', openDir: 'kb:knowledge:openDir',
  docsList: 'kb:docs:list', search: 'kb:search', docGet: 'kb:doc:get', openReader: 'kb:doc:openReader',
  openLink: 'kb:link:open', find: 'kb:find', findStop: 'kb:find:stop',
  marksList: 'kb:marks:list', marksSave: 'kb:marks:save', marksRemove: 'kb:marks:remove', marksExport: 'kb:marks:export',
} as const
export const KB_EVENT = 'kb.updated' as const
export const KB_FIND_EVENT = 'kb.find' as const

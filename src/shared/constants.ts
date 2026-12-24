export const APP_NAME = 'seaofclouds'
export const SCHEMA_VERSION = 1
export const SETTINGS_UPDATED_EVENT = 'settings.updated'
export const SETTINGS_GET_CHANNEL = 'settings:get'
export const SETTINGS_UPDATE_CHANNEL = 'settings:update'

export const M2_IPC_CHANNELS = {
  appPickFolder: 'app:pickFolder',
  appPickFile: 'app:pickFile',
  projectsList: 'projects:list',
  projectsAdd: 'projects:add',
  projectsUpdate: 'projects:update',
  projectsRemove: 'projects:remove',
  projectsCheckPaths: 'projects:checkPaths',
  projectsDetectGit: 'projects:detectGit',
  agentsList: 'agents:list',
  agentsDetect: 'agents:detect',
  agentsAddManual: 'agents:addManual',
  agentsTest: 'agents:test',
  agentsSetEnabled: 'agents:setEnabled',
  agentsSetPermissions: 'agents:setPermissions',
  agentsSetDefault: 'agents:setDefault',
  agentsRemove: 'agents:remove',
  providersList: 'providers:list',
  providersSave: 'providers:save',
  providersRemove: 'providers:remove',
  providersTest: 'providers:test',
  providersFetchModels: 'providers:fetchModels',
  providersEnvAvailable: 'providers:envAvailable',
} as const

export const AGENT_KINDS = ['claude-code', 'codex', 'opencode', 'dsh', 'workbuddy', 'hermes', 'custom'] as const
export type AgentKind = (typeof AGENT_KINDS)[number]

export const DEFAULT_SETTINGS = {
  theme: 'dark',
  fontSize: 'standard',
  language: 'system',
} as const

export type Theme = keyof typeof THEME_VALUES
export const THEME_VALUES = { light: true, dark: true, system: true } as const
export type FontSize = keyof typeof FONT_SIZE_VALUES
export const FONT_SIZE_VALUES = { small: true, standard: true, large: true } as const
export type AppLanguage = 'system' | 'zh-CN' | 'en-US'

export const STATUS_VALUES = ['PENDING', 'PLAN_REVIEW', 'RUNNING', 'AWAITING_ACCEPTANCE', 'SUCCESS', 'FAILED', 'ABORTED'] as const
export type DemandStatus = (typeof STATUS_VALUES)[number]

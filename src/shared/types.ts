import type { AgentKind, AppLanguage, FontSize, Theme } from './constants'
import type { ProviderProtocol } from './providerPresets'

export interface AppSettings {
  theme: Theme
  fontSize: FontSize
  language: AppLanguage
}

export interface SettingsSnapshot {
  settings: AppSettings
  resolvedLocale: 'zh-CN' | 'en-US'
  resolvedTheme: 'light' | 'dark'
}

export interface AppConfig {
  schemaVersion: 1
  appearance: AppSettings
}

export interface ProviderPreset {
  id: string
  name: string
  kind: string
  protocol: ProviderProtocol | ''
  defaultBaseUrl?: string
  envKey?: string
  baseUrl?: string
  model?: string
}

export type AppErrorCode =
  | 'project.duplicatePath'
  | 'project.pathInvalid'
  | 'project.pathNotFound'
  | 'project.notFound'
  | 'agent.pathInvalid'
  | 'agent.notFound'
  | 'agent.defaultCannotRemove'
  | 'provider.notFound'
  | 'provider.testFailed'
  | 'provider.fetchModelsFailed'
  | 'secret.unavailable'
  | 'unknown'

export interface AppError {
  code: AppErrorCode
  params?: Record<string, string | number>
  detail?: string
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AppError }

export interface ProjectDto {
  id: string
  name: string
  path: string
  description: string
  techStack: string
  defaultAgentId: string | null
  ignoreDirs: string[]
  pathExists: boolean
  gitBranch: string | null
  demandCount: number
  createdAt: string
  updatedAt: string
}

export interface ProjectPatch {
  name?: string
  description?: string
  techStack?: string
  defaultAgentId?: string | null
  ignoreDirs?: string[]
}

export interface AgentCapabilities {
  streamingJson: boolean
  structuredOutput: boolean
  readonlyPlan: boolean
  permissionHook: boolean
}

export interface AgentDto {
  id: string
  name: string
  kind: AgentKind | string
  version: string | null
  executablePath: string
  capabilities: AgentCapabilities
  enabled: boolean
  isDefault: boolean
  lastTestStatus: 'UNKNOWN' | 'SUCCESS' | 'FAILED' | null
  lastTestError: string | null
  createdAt: string
  updatedAt: string
}

export interface AgentTestResult {
  ok: boolean
  version?: string
  capabilities?: AgentCapabilities
  error?: { code: string; detail?: string; suggestion?: 'path' | 'env' | 'auth' }
}

export interface ProviderDto {
  id: string
  name: string
  kind: 'cloud' | 'custom' | string
  protocol: string
  baseUrl: string
  model: string
  models: string[]
  enabled: boolean
  hasKey: boolean
  maskedKey: string
  createdAt: string
  updatedAt: string
}

export interface ProviderInput {
  id?: string
  presetId?: string
  name: string
  kind: string
  protocol: string
  baseUrl: string
  apiKey?: string
  model?: string
  models?: string[]
  enabled?: boolean
  envMap?: Record<string, string>
}

export interface ProviderTestInput {
  providerId?: string
  presetId?: string
  name?: string
  protocol: string
  baseUrl: string
  apiKey?: string
  model?: string
  models?: string[]
}

export interface ProviderTestResult {
  ok: boolean
  error?: { code: string; detail?: string }
}

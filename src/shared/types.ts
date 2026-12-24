import type { AgentKind, AppLanguage, DemandStatus, FontSize, Theme } from './constants'
export type { DemandStatus } from './constants'
import type { ProviderProtocol } from './providerPresets'
import type { AgentRole } from './agentRoles'
import type { DemandDifficulty } from './tokens'
export type { AgentRole, DemandDifficulty }

export interface AppSettings {
  theme: Theme
  fontSize: FontSize
  language: AppLanguage
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export interface NotificationSettings { onSuccess: boolean; onFailure: boolean; onAwaitingAcceptance: boolean }
export interface RuntimeSettings { agentConcurrency: number; closeToTray: boolean; autoStart: boolean; logLevel: LogLevel }
export interface TimeoutSettings { planMs: number; executeMs: number; verifyMs: number; permissionConfirmMs: number }

export interface SettingsPatch extends Partial<AppSettings> {
  notifications?: Partial<NotificationSettings>
  runtime?: Partial<RuntimeSettings>
  timeouts?: Partial<TimeoutSettings>
  onboardingDone?: boolean
}

export interface SettingsSnapshot {
  settings: AppSettings
  resolvedLocale: 'zh-CN' | 'en-US'
  resolvedTheme: 'light' | 'dark'
  notifications: NotificationSettings
  runtime: RuntimeSettings
  timeouts: TimeoutSettings
  onboardingDone: boolean
  appVersion: string
}

export interface AppConfig {
  schemaVersion: 1
  appearance: AppSettings
  notifications?: Partial<NotificationSettings>
  runtime?: Partial<RuntimeSettings>
  timeouts?: Partial<TimeoutSettings>
  onboardingDone?: boolean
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
  | 'demand.projectRequired' | 'demand.requirementRequired'
  | 'demand.rejectReasonRequired' | 'demand.denyReasonRequired'
  | 'demand.notFound' | 'demand.invalidState' | 'demand.pathMissing'
  | 'demand.agentUnavailable' | 'demand.permissionUnsupported' | 'demand.roleMissing'
  | 'demand.planRejectLimit' | 'demand.retryLimit' | 'demand.planGenFailed'
  | 'demand.rollbackUnsupported' | 'demand.rollbackFailed' | 'permission.notFound'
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
  roles: AgentRole[]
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

export type OutputLocale = SettingsSnapshot['resolvedLocale']
export interface DemandInput { projectId: string; agentId?: string; requirement: string; difficulty?: DemandDifficulty }
export interface DemandDto {
  id: string
  projectId: string
  projectName: string
  projectPath: string
  agentId: string
  agentName: string
  title: string
  requirement: string
  difficulty: DemandDifficulty
  estimatedTokens: number
  status: DemandStatus
  stage: string | null
  planRejectCount: number
  execRetryCount: number
  failureCode: string | null
  failureDetail: string | null
  failureStep: string | null
  failedAt: string | null
  currentPlanId: string | null
  rolledBackAt: string | null
  uiLocale: OutputLocale
  titleLocale: OutputLocale | null
  queueAhead: number | null
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}
export interface PlanStep { title: string; detail?: string }
export interface PlanAcceptanceItem { id: string; text: string }
export interface PlanDto {
  id: string
  agentId: string | null
  demandId: string
  version: number
  locale: OutputLocale
  rejectReason: string | null
  summary: string
  contentMd: string
  steps: PlanStep[]
  acceptance: PlanAcceptanceItem[]
  risks: string[]
  createdAt: string
}
export interface AcceptanceItemResult { criterionId: string; result: 'PASS' | 'FAIL'; evidence: string }
export interface AcceptanceReportDto {
  id: string
  attemptId: string
  planId: string
  overall: 'PASS' | 'FAIL'
  items: AcceptanceItemResult[]
  rawText: string
  locale: OutputLocale
  createdAt: string
}
export interface AttemptDto {
  id: string
  agentId: string | null
  demandId: string
  planId: string | null
  kind: 'EXECUTE' | 'VERIFY'
  attemptNo: number
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'ABORTED'
  exitCode: number | null
  errorCode: string | null
  errorDetail: string | null
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  logPath: string | null
  diffPath: string | null
  locale: OutputLocale
}
export interface FileChangeDto {
  path: string
  changeType: 'ADDED' | 'MODIFIED' | 'DELETED' | 'RENAMED'
  oldPath: string | null
  additions: number
  deletions: number
  isBinary: boolean
}
export interface DiffDto { isGit: boolean; files: FileChangeDto[]; patch: string }
export interface DemandDetail {
  demand: DemandDto
  plan: PlanDto | null
  report: AcceptanceReportDto | null
  attempts: AttemptDto[]
  diff: DiffDto | null
}
export interface LogOptions { beforeSeq?: number; limit?: number }
export interface LogLine {
  seq: number
  ts: string
  source: 'app' | 'cli'
  level: LogLevel
  text?: string
  code?: string
  args?: Record<string, string | number>
}
export interface DemandLog { attemptId: string; lines: LogLine[] }
export interface PermissionDto {
  id: string
  demandId: string
  attemptId: string
  riskType: 'delete' | 'overwrite' | 'systemCommand' | 'outsideProject' | 'unknown'
  operation: string
  command: string
  targetPaths: string[]
  agentName: string
  status: 'PENDING' | 'ALLOWED' | 'DENIED' | 'TIMEOUT'
  requestedAt: string
  expiresAt: string
}
export interface PermissionResult { id: string; status: Exclude<PermissionDto['status'], 'PENDING'> }

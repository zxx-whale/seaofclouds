import type { AgentKind, AppLanguage, DemandStatus, FontSize, Theme } from './constants'
import type { z } from 'zod'
import type { kbSourceAddSchema, kbSourcePatchSchema, kbDocListSchema, kbSearchSchema, kbFindSchema, kbMarkSaveSchema } from './schemas'
import type { Palette } from './palette'
import type { EDIT_ACTIONS } from './constants'
export type EditAction = (typeof EDIT_ACTIONS)[number]
export type { Palette } from './palette'
export type { DemandStatus } from './constants'
import type { ProviderProtocol } from './providerPresets'
import type { AgentRole } from './agentRoles'
import type { DemandDifficulty } from './tokens'
export type { AgentRole, DemandDifficulty }

export interface AppSettings {
  theme: Theme
  palette: Palette
  sidebarCollapsed: boolean
  sidebarWidth: number
  fontSize: FontSize
  language: AppLanguage
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export interface NotificationSettings { enabled: boolean }
export interface RuntimeSettings { agentConcurrency: number; closeToTray: boolean; autoStart: boolean; logLevel: LogLevel }
export interface TimeoutSettings { planMs: number; executeMs: number; verifyMs: number; permissionConfirmMs: number }
export type BalanceCurrency = 'cny' | 'usd'
export interface BalanceSettings { warnThreshold: number; currency: BalanceCurrency } // 0 关闭提醒
export interface ShortcutSettings { submitDemand: string }
export type ProxyMode = 'system' | 'custom'
export interface NetworkSettings { mode: ProxyMode; host: string; port: number }
export interface UpdateSettings { autoCheck: boolean; feedUrl: string }
export type UpdateStatus = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'disabled'
export interface UpdateStateDto {
  status: UpdateStatus
  currentVersion: string
  version?: string
  releaseNotes?: string
  percent?: number
  error?: string
  reason?: 'dev' | 'invalid-feed'
}
export type CacheCategory = 'logs' | 'sessions' | 'responses' | 'artifacts'
export interface CacheCategoryDto { key: CacheCategory; bytes: number; files: number }
export interface CacheStatsDto { dir: string; totalBytes: number; totalFiles: number; categories: CacheCategoryDto[]; scannedAt: string }
export interface CacheCleanResult { freedBytes: number; freedFiles: number }
export interface CacheDirResult { dir: string; oldDir: string; migratedBytes: number; cleanedOld: boolean }
export interface CacheSettings { auto: boolean; keepDays: number; maxBytes: number; dir: string }
export interface BackupSummary { path: string | null; counts: Record<string, number>; includesConfig: boolean }

export interface SettingsPatch extends Partial<AppSettings> {
  cache?: Partial<CacheSettings>
  balance?: Partial<BalanceSettings>
  shortcuts?: Partial<ShortcutSettings>
  notifications?: Partial<NotificationSettings>
  runtime?: Partial<RuntimeSettings>
  timeouts?: Partial<TimeoutSettings>
  network?: Partial<NetworkSettings>
  updates?: Partial<UpdateSettings>
  onboardingDone?: boolean
}

export interface SettingsSnapshot {
  cache: CacheSettings
  balance: BalanceSettings
  shortcuts: ShortcutSettings
  settings: AppSettings
  resolvedLocale: 'zh-CN' | 'en-US'
  resolvedTheme: 'light' | 'dark'
  notifications: NotificationSettings
  runtime: RuntimeSettings
  timeouts: TimeoutSettings
  network: NetworkSettings
  updates: UpdateSettings
  onboardingDone: boolean
  appVersion: string
}

export interface AppConfig {
  cache?: Partial<CacheSettings>
  balance?: Partial<BalanceSettings>
  shortcuts?: Partial<ShortcutSettings>
  schemaVersion: 1
  appearance: AppSettings
  notifications?: Partial<NotificationSettings>
  runtime?: Partial<RuntimeSettings>
  timeouts?: Partial<TimeoutSettings>
  network?: Partial<NetworkSettings>
  updates?: Partial<UpdateSettings>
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
  | 'kb.sourceNotFound' | 'kb.pathInvalid' | 'kb.pathNotFound' | 'kb.duplicateSource'
  | 'kb.docNotFound' | 'kb.unsupportedLink'
  | 'kb.markNotFound' | 'kb.markQuoteEmpty' | 'kb.markTooLong'
  | 'kb.scanFailed' | 'kb.fileTooLarge'
  | 'usage.invalidInput' | 'balance.queryFailed'
  | 'automation.invalidInput'
  | 'automation.invalidRule'
  | 'automation.notFound'
  | 'automation.invalidState'
  | 'automation.projectNotFound'
  | 'automation.agentUnavailable'
  | 'automation.agentUnsupported'
  | 'automation.outputDirInvalid'
  | 'automation.cliFailed'
  | 'automation.appCrash'
  | 'automation.skipped'
  | 'demand.projectRequired' | 'demand.requirementRequired'
  | 'demand.rejectReasonRequired' | 'demand.denyReasonRequired'
  | 'demand.notFound' | 'demand.invalidState' | 'demand.pathMissing'
  | 'demand.invalidOutputDir'
  | 'demand.invalidImage' | 'demand.attachmentNotFound'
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
  | 'network.invalidProxy' | 'update.checkFailed' | 'update.downloadFailed' | 'update.installFailed'
  | 'cache.invalidDir' | 'cache.cleanFailed' | 'backup.invalidFile' | 'backup.importFailed'
  | 'unknown'

export interface AppError {
  code: AppErrorCode
  params?: Record<string, string | number>
  detail?: string
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AppError }

export type KbSourceInput = z.input<typeof kbSourceAddSchema>
export type KbSourcePatch = z.input<typeof kbSourcePatchSchema>
export type KbDocListQuery = z.input<typeof kbDocListSchema>
export type KbSearchQuery = z.input<typeof kbSearchSchema>
export type KbFindInput = z.input<typeof kbFindSchema>
export type KbMarkInput = z.input<typeof kbMarkSaveSchema>
export type KbMarkPatch = Partial<Pick<KbMarkDto, 'note' | 'color' | 'style'>>
export interface KbMarkDto {
  id: string
  docId: string
  sectionId: string | null
  line: number
  quote: string
  prefix: string
  style: KbMarkInput['style']
  color: NonNullable<KbMarkInput['color']>
  note: string
  stale: boolean
  createdAt: string
  updatedAt: string
}
export interface KbMarksExport { markdown: string; count: number }

export interface KbSourceDto {
  id: string
  name: string
  path: string
  kind: 'dir' | 'bundled'
  enabled: boolean
  docCount: number
  sectionCount: number
  lastScanAt: string | null
  lastStatus: 'unknown' | 'ok' | 'error'
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface KbDocDto {
  id: string
  sourceId: string
  path: string
  title: string
  size: number
  mtime: string | null
  sectionCount: number
  missing: boolean
  updatedAt: string
}
export interface KbSectionHit {
  sectionId: string
  docId: string
  heading: string
  docTitle: string
  docPath: string
  startLine: number
  snippet: string
}
export interface KbDocDetail {
  id: string
  title: string
  path: string
  size: number
  mtime: string | null
  body: string
  sections: { id: string; heading: string; level: number; line: number }[]
  marks: KbMarkDto[]
}
export interface KbScanResult { added: number; updated: number; removed: number; unchanged: number; sections: number }
export interface KbDocListResult { items: KbDocDto[]; total: number }
export interface KbSearchResult { items: KbSectionHit[]; total: number }
export interface KbEvent { scope: 'sources' | 'docs'; sourceId?: string }
export interface KbFindEvent { matches: number; activeMatchOrdinal: number }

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

export interface ProjectReadmeDto { status: 'ok' | 'missing' | 'tooLarge' | 'failed'; description: string; techStack: string }
export interface RelayUsageDto { providerId: string; status: 'ok' | 'unsupported' | 'failed'; days: { date: string; used: number }[]; currency: string; fetchedAt: string; error?: string }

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
export interface DemandImageDto { id: string; name: string; mime: string; size: number; createdAt: string }
export interface DemandImageInput { name?: string; mime: string; dataBase64: string }
export interface DemandAttachmentData { dataUrl: string; name: string; mime: string }
export interface DemandInput { projectId: string; agentId?: string; requirement: string; outputDir?: string; difficulty?: DemandDifficulty; images?: DemandImageInput[] }
export interface DemandDto {
  id: string
  projectId: string
  projectName: string
  projectPath: string
  outputDir: string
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
  images: DemandImageDto[]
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

export type ScheduleKind = 'daily' | 'weekly' | 'monthly' | 'cron'
export interface ScheduleRule {
  kind: ScheduleKind
  time?: string          // 'HH:mm' 24h，daily/weekly/monthly 必填
  weekdays?: number[]    // 0=周日..6=周六，weekly 必填非空去重
  dayOfMonth?: number    // 1..31，monthly 必填
  cron?: string          // 5 段 minute hour day month weekday，cron 必填
}
export interface ScheduledJobDto {
  id: string; name: string; projectId: string; projectName: string; agentId: string; agentName: string
  requirement: string; rule: ScheduleRule; cronExpr: string; outputDir: string
  outputLocale: OutputLocale; enabled: boolean; nextRunAt: string | null; running: boolean
  createdAt: string; updatedAt: string
}
export interface ScheduledJobInput {
  id?: string; name: string; projectId: string; agentId: string; requirement: string
  rule: ScheduleRule; outputDir: string; outputLocale?: OutputLocale; enabled?: boolean
}
export type JobRunTrigger = 'SCHEDULE' | 'MISSED'
export type JobRunStatus = 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED'
export interface JobRunDto {
  id: string; jobId: string; jobName: string; trigger: JobRunTrigger; status: JobRunStatus
  startedAt: string; endedAt: string | null; durationMs: number | null
  outputPath: string | null; errorCode: string | null; errorDetail: string | null
}
export interface MissedInfo { count: number; jobs: { id: string; name: string }[] }
export interface FlowStepDto { id: string; title: string; instruction: string; needConfirm: boolean }
export interface FlowTemplateDto {
  id: string; name: string; description: string; projectId: string; projectName: string
  agentId: string; agentName: string; outputDir: string; outputLocale: OutputLocale
  steps: FlowStepDto[]; createdAt: string; updatedAt: string
}
export interface FlowTemplateInput {
  id?: string; name: string; description?: string; projectId: string; agentId: string
  outputDir?: string; outputLocale?: OutputLocale
  steps: { id?: string; title: string; instruction: string; needConfirm?: boolean }[]
}
export type FlowRunStatus = 'RUNNING' | 'WAITING_CONFIRM' | 'SUCCESS' | 'FAILED' | 'REJECTED' | 'ABORTED'
export type FlowStepStatus = 'PENDING' | 'WAITING_CONFIRM' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'REJECTED' | 'SKIPPED'
export interface FlowStepRunDto {
  id: string; runId: string; stepIndex: number; stepId: string; title: string; instruction: string
  needConfirm: boolean; confirmed: boolean; attempt: number; status: FlowStepStatus
  outputText: string; outputPath: string | null
  errorCode: string | null; errorDetail: string | null
  startedAt: string | null; endedAt: string | null; durationMs: number | null
}
export interface FlowRunDto {
  id: string; templateId: string; templateName: string; projectId: string; projectName: string
  agentId: string; agentName: string; instruction: string; outputDir: string; outputLocale: OutputLocale
  status: FlowRunStatus; currentStepIndex: number; outputPath: string | null
  errorCode: string | null; errorDetail: string | null
  startedAt: string; endedAt: string | null; durationMs: number | null
  steps: FlowStepRunDto[]
}
export interface FlowRunInput { templateId: string; instruction: string; outputDir: string }
export interface AutomationStatus { pausedAll: boolean; activeJobIds: string[] }
export interface AutomationEvent { scope: 'jobs' | 'jobRuns' | 'templates' | 'flows' | 'missed' | 'status'; jobId?: string; runId?: string }

export type UsageRangeDays = 1 | 3 | 7 | 30
export interface UsagePointDto { date: string; input: number; output: number; cached: number; total: number }
export interface UsageSeriesDto {
  model: string; points: UsagePointDto[]
  input: number; output: number; cached: number; total: number
}
export interface UsageSummaryDto {
  days: UsageRangeDays; from: string; to: string; dates: string[]
  series: UsageSeriesDto[]
  input: number; output: number; cached: number; total: number
  hasData: boolean
}
export type BalanceStatus = 'ok' | 'unsupported' | 'failed'
export interface BalanceItemDto {
  providerId: string; providerName: string; status: BalanceStatus
  balance?: number; used?: number; currency?: string; error?: string
}
export interface BalanceQueryResult { items: BalanceItemDto[]; fetchedAt: string }

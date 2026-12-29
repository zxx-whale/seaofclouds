import type {
  AppSettings,
  ProjectReadmeDto,
  RelayUsageDto,
  NetworkSettings,
  ProxyMode,
  SettingsPatch,
  SettingsSnapshot,
  UpdateSettings,
  UpdateStateDto,
  UpdateStatus,
} from '../../../shared/types';
import type { AppLanguage, DemandStatus, FontSize, Theme } from '../../../shared/constants';
import { applyDocumentAppearance } from './appearance';
export type { Palette, BalanceCurrency, EditAction, ProjectReadmeDto, RelayUsageDto } from '../../../shared/types';
import type { AgentRole } from '../../../shared/agentRoles';
import type { DemandDifficulty } from '../../../shared/tokens';
import type { Locale, MessageKey, MessageParams } from '../../../shared/i18n';
import type {
  AgentCapabilities,
  AgentDto,
  AgentTestResult,
  ApiResult,
  AppError,
  AutomationEvent,
  AutomationStatus,
  BalanceItemDto,
  BalanceQueryResult,
  UsageRangeDays,
  UsageSummaryDto,
  FlowRunDto,
  FlowRunInput,
  FlowRunStatus,
  FlowStepDto,
  FlowStepRunDto,
  FlowStepStatus,
  FlowTemplateDto,
  FlowTemplateInput,
  JobRunDto,
  JobRunStatus,
  JobRunTrigger,
  MissedInfo,
  OutputLocale,
  ProjectDto,
  ProjectPatch,
  ProviderDto,
  ProviderInput,
  ProviderTestInput,
  ProviderTestResult,
  ScheduleKind,
  ScheduleRule,
  ScheduledJobDto,
  ScheduledJobInput,
} from '../../../shared/types';

export type {
  AppSettings,
  NetworkSettings,
  ProxyMode,
  SettingsPatch,
  SettingsSnapshot,
  UpdateSettings,
  UpdateStateDto,
  UpdateStatus,
};
export type { AgentRole, DemandDifficulty };
export type { AppLanguage, FontSize, Theme };
export type {
  AgentCapabilities,
  AgentDto,
  AgentTestResult,
  ApiResult,
  AppError,
  AutomationEvent,
  AutomationStatus,
  BalanceItemDto,
  BalanceQueryResult,
  UsageRangeDays,
  UsageSummaryDto,
  FlowRunDto,
  FlowRunInput,
  FlowRunStatus,
  FlowStepDto,
  FlowStepRunDto,
  FlowStepStatus,
  FlowTemplateDto,
  FlowTemplateInput,
  JobRunDto,
  JobRunStatus,
  JobRunTrigger,
  MissedInfo,
  OutputLocale,
  ProjectDto,
  ProjectPatch,
  ProviderDto,
  ProviderInput,
  ProviderTestInput,
  ProviderTestResult,
  ScheduleKind,
  ScheduleRule,
  ScheduledJobDto,
  ScheduledJobInput,
};
export type ProviderTestInputWithModels = ProviderTestInput & { models?: string[] };
export type ProviderInputWithModels = ProviderInput & { models?: string[] };
export type ProviderDtoWithModels = ProviderDto & { models?: string[] };

export function providerModelsOf(provider: ProviderDto): string[] {
  const extended = provider as ProviderDtoWithModels;
  if (Array.isArray(extended.models)) {
    return extended.models.filter((item): item is string => typeof item === 'string');
  }
  return provider.model ? [provider.model] : [];
}

export type ResolvedLocale = SettingsSnapshot['resolvedLocale'];
export type ResolvedTheme = SettingsSnapshot['resolvedTheme'];

// M7b network / update defaults and snapshot readers (契约 §1.2).
export const DEFAULT_NETWORK_SETTINGS: NetworkSettings = {
  mode: 'system',
  host: '',
  port: 7890,
};

export const DEFAULT_UPDATES_SETTINGS: UpdateSettings = {
  autoCheck: true,
  feedUrl: '',
};

export function networkSettingsOf(
  snapshot: SettingsSnapshot | null | undefined,
): NetworkSettings {
  const raw = (snapshot as unknown as { network?: Partial<NetworkSettings> } | null | undefined)
    ?.network;
  return { ...DEFAULT_NETWORK_SETTINGS, ...(raw ?? {}) };
}

export function updatesSettingsOf(
  snapshot: SettingsSnapshot | null | undefined,
): UpdateSettings {
  const raw = (snapshot as unknown as { updates?: Partial<UpdateSettings> } | null | undefined)
    ?.updates;
  return { ...DEFAULT_UPDATES_SETTINGS, ...(raw ?? {}) };
}

// M7a cache / backup DTO shapes mirror M7a 契约 §1.2. Kept locally so the
// renderer compiles while shared/main/preload changes land in parallel.
export type CacheCategory = 'logs' | 'sessions' | 'responses' | 'artifacts';
export interface CacheCategoryDto {
  key: CacheCategory;
  bytes: number;
  files: number;
}
export interface CacheStatsDto {
  dir: string;
  totalBytes: number;
  totalFiles: number;
  categories: CacheCategoryDto[];
  scannedAt: string;
}
export interface CacheCleanResult {
  freedBytes: number;
  freedFiles: number;
}
export interface CacheDirResult {
  dir: string;
  oldDir: string;
  migratedBytes: number;
  cleanedOld: boolean;
}
export interface CacheSettings {
  auto: boolean;
  keepDays: number;
  maxBytes: number;
  dir: string;
}
export interface CacheSetDirInput {
  dir: string;
  migrate: boolean;
  cleanOld: boolean;
}
export interface BackupSummary {
  path: string | null;
  counts: Record<string, number>;
  includesConfig: boolean;
}

export const CACHE_CATEGORIES: readonly CacheCategory[] = [
  'logs',
  'sessions',
  'responses',
  'artifacts',
];

export const DEFAULT_CACHE_SETTINGS: CacheSettings = {
  auto: false,
  keepDays: 7,
  maxBytes: 5368709120,
  dir: '',
};

export const BYTES_PER_GB = 1024 * 1024 * 1024;

export function cacheSettingsOf(snapshot: SettingsSnapshot | null | undefined): CacheSettings {
  const raw = (snapshot as unknown as { cache?: Partial<CacheSettings> } | null | undefined)?.cache;
  return { ...DEFAULT_CACHE_SETTINGS, ...(raw ?? {}) };
}

export interface DemandImageDto {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
}

export interface DemandImageInput {
  name?: string;
  mime: string;
  dataBase64: string;
}

export interface DemandAttachmentDto {
  dataUrl: string;
  name: string;
  mime: string;
}

// M3 DTO shapes mirror docs/.m3-contract.md §4. Kept locally so the renderer
// compiles while the main/preload changes land in parallel.
export interface DemandDto {
  id: string;
  projectId: string;
  projectName: string;
  projectPath: string;
  outputDir: string;
  agentId: string | null;
  agentName: string | null;
  title: string;
  requirement: string;
  images?: DemandImageDto[];
  status: DemandStatus;
  stage: string | null;
  planRejectCount: number;
  execRetryCount: number;
  failureCode: string | null;
  failureDetail: string | null;
  failureStep: string | null;
  failedAt: string | null;
  currentPlanId: string | null;
  rolledBackAt: string | null;
  uiLocale: Locale;
  titleLocale: Locale | null;
  difficulty: DemandDifficulty;
  estimatedTokens: number;
  queueAhead: number | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface PlanStep {
  title: string;
  detail?: string;
}

export interface PlanAcceptanceItem {
  id: string;
  text: string;
}

export interface PlanDto {
  id: string;
  demandId: string;
  version: number;
  locale: Locale;
  rejectReason: string | null;
  summary: string;
  contentMd: string;
  steps: PlanStep[];
  acceptance: PlanAcceptanceItem[];
  risks: string[];
  createdAt: string;
}

export interface AcceptanceItemResult {
  criterionId: string;
  result: 'PASS' | 'FAIL';
  evidence: string;
}

export interface AcceptanceReportDto {
  id: string;
  attemptId: string;
  planId: string;
  overall: 'PASS' | 'FAIL';
  items: AcceptanceItemResult[];
  rawText: string;
  locale: Locale;
  createdAt: string;
}

export interface AttemptDto {
  id: string;
  demandId: string;
  planId: string | null;
  kind: 'EXECUTE' | 'VERIFY';
  attemptNo: number;
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'ABORTED';
  exitCode: number | null;
  errorCode: string | null;
  errorDetail: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  logPath: string | null;
  diffPath: string | null;
  locale: Locale;
}

export interface FileChangeDto {
  path: string;
  changeType: 'ADDED' | 'MODIFIED' | 'DELETED' | 'RENAMED';
  oldPath: string | null;
  additions: number;
  deletions: number;
  isBinary: boolean;
}

export interface DiffDto {
  isGit: boolean;
  files: FileChangeDto[];
  patch: string;
}

export interface DemandDetail {
  demand: DemandDto;
  plan: PlanDto | null;
  report: AcceptanceReportDto | null;
  attempts: AttemptDto[];
  diff: DiffDto | null;
}

export interface LogLine {
  seq: number;
  ts: string;
  source: 'app' | 'cli';
  level: 'info' | 'warn' | 'error';
  text?: string;
  code?: string;
  args?: Record<string, string | number>;
}

export interface PermissionDto {
  id: string;
  demandId: string;
  attemptId: string;
  riskType: 'delete' | 'overwrite' | 'systemCommand' | 'outsideProject' | 'unknown';
  operation: string;
  command: string;
  targetPaths: string[];
  agentName: string;
  status: 'PENDING' | 'ALLOWED' | 'DENIED' | 'TIMEOUT';
  requestedAt: string;
  expiresAt: string;
}

export interface CreateDemandInput {
  projectId: string;
  outputDir?: string;
  agentId?: string;
  requirement: string;
  difficulty?: DemandDifficulty;
  images?: DemandImageInput[];
}

export type DemandLogOptions = { beforeSeq?: number; limit?: number };
export type PermissionRespondResult = {
  id: string;
  status: 'ALLOWED' | 'DENIED' | 'TIMEOUT';
};

type DemandsSection = {
  create(input: CreateDemandInput): Promise<ApiResult<DemandDto>>;
  list(): Promise<ApiResult<DemandDto[]>>;
  get(id: string): Promise<ApiResult<DemandDetail>>;
  approvePlan(id: string): Promise<ApiResult<DemandDto>>;
  rejectPlan(id: string, reason: string): Promise<ApiResult<DemandDto>>;
  abort(id: string): Promise<ApiResult<DemandDto>>;
  retry(id: string): Promise<ApiResult<DemandDto>>;
  cancelQueued(id: string): Promise<ApiResult<{ id: string }>>;
  accept(id: string): Promise<ApiResult<DemandDto>>;
  rejectAcceptance(id: string, reason: string): Promise<ApiResult<DemandDto>>;
  getLogs(attemptId: string, opts?: DemandLogOptions): Promise<ApiResult<LogLine[]>>;
  getDiff(demandId: string): Promise<ApiResult<DiffDto>>;
  rollback(demandId: string): Promise<ApiResult<DemandDto>>;
  getAttachment?(id: string): Promise<ApiResult<DemandAttachmentDto>>;
};

type PermissionsSection = {
  respond(id: string, allowed: boolean): Promise<ApiResult<PermissionRespondResult>>;
};

interface M3Bridge {
  demands?: DemandsSection;
  permissions?: PermissionsSection;
  onDemandUpdated?: (cb: (d: DemandDto) => void) => () => void;
  onDemandLog?: (cb: (payload: { attemptId: string; lines: LogLine[] }) => void) => () => void;
  onPermissionRequested?: (cb: (p: PermissionDto) => void) => () => void;
}

interface AutomationSection {
  listJobs(): Promise<ApiResult<ScheduledJobDto[]>>;
  saveJob(input: ScheduledJobInput): Promise<ApiResult<ScheduledJobDto>>;
  removeJob(id: string): Promise<ApiResult<{ id: string }>>;
  setJobEnabled(id: string, enabled: boolean): Promise<ApiResult<ScheduledJobDto>>;
  getJobRuns(jobId: string): Promise<ApiResult<JobRunDto[]>>;
  getMissed(): Promise<ApiResult<MissedInfo>>;
  resolveMissed(run: boolean): Promise<ApiResult<{ resolved: true }>>;
  listTemplates(): Promise<ApiResult<FlowTemplateDto[]>>;
  saveTemplate(input: FlowTemplateInput): Promise<ApiResult<FlowTemplateDto>>;
  removeTemplate(id: string): Promise<ApiResult<{ id: string }>>;
  runFlow(input: FlowRunInput): Promise<ApiResult<FlowRunDto>>;
  listFlowRuns(): Promise<ApiResult<FlowRunDto[]>>;
  confirmFlow(runId: string, allow: boolean): Promise<ApiResult<FlowRunDto>>;
  resumeFlow(runId: string): Promise<ApiResult<FlowRunDto>>;
  getStatus(): Promise<ApiResult<AutomationStatus>>;
  pauseAll(paused: boolean): Promise<ApiResult<AutomationStatus>>;
}

interface M5Bridge {
  automation?: AutomationSection;
  onAutomationUpdated?: (cb: (event: AutomationEvent) => void) => () => void;
}

interface UsageSection {
  summary(days: number): Promise<ApiResult<UsageSummaryDto>>;
  balanceQuery(): Promise<ApiResult<BalanceQueryResult>>;
}

interface M6Bridge {
  usage?: UsageSection;
}

interface CacheSection {
  scan(): Promise<ApiResult<CacheStatsDto>>;
  clean(categories: CacheCategory[] | 'all'): Promise<ApiResult<CacheCleanResult>>;
  setDir(input: CacheSetDirInput): Promise<ApiResult<CacheDirResult>>;
}

interface BackupSection {
  export(): Promise<ApiResult<BackupSummary>>;
  import(): Promise<ApiResult<BackupSummary>>;
}

interface UpdatesSection {
  getState(): Promise<ApiResult<UpdateStateDto>>;
  check(): Promise<ApiResult<UpdateStateDto>>;
  download(): Promise<ApiResult<UpdateStateDto>>;
  install(): Promise<ApiResult<{ ok: true }>>;
}

interface NetworkSection {
  resolveProxy(url: string): Promise<ApiResult<{ proxy: string }>>;
}

interface M7Bridge {
  cache?: CacheSection;
  backup?: BackupSection;
  updates?: UpdatesSection;
  network?: NetworkSection;
  onUpdateState?: (cb: (state: UpdateStateDto) => void) => () => void;
}

type Bridge = typeof window.api;

export class ApiError extends Error {
  readonly code: string;
  readonly params?: Record<string, string | number>;
  readonly detail?: string;

  constructor(error: AppError) {
    super(error.code);
    this.name = 'ApiError';
    this.code = error.code;
    this.params = error.params;
    this.detail = error.detail;
  }
}

const ERROR_KEY_BY_CODE: Record<string, MessageKey> = {
  'project.duplicatePath': 'errors.project.duplicatePath',
  'project.pathInvalid': 'errors.project.pathInvalid',
  'project.pathNotFound': 'errors.project.pathNotFound',
  'project.notFound': 'errors.project.notFound',
  'agent.pathInvalid': 'errors.agent.pathInvalid',
  'agent.notFound': 'errors.agent.notFound',
  'agent.defaultCannotRemove': 'errors.agent.defaultCannotRemove',
  'provider.notFound': 'errors.provider.notFound',
  'provider.testFailed': 'errors.provider.testFailed',
  'provider.fetchModelsFailed': 'errors.provider.fetchModelsFailed',
  'secret.unavailable': 'errors.secret.unavailable',
  'demand.projectRequired': 'errors.demand.projectRequired',
  'demand.requirementRequired': 'errors.demand.requirementRequired',
  'demand.rejectReasonRequired': 'errors.demand.rejectReasonRequired',
  'demand.denyReasonRequired': 'errors.demand.denyReasonRequired',
  'demand.notFound': 'errors.demand.notFound',
  'demand.invalidState': 'errors.demand.invalidState',
  'demand.invalidOutputDir': 'errors.demand.invalidOutputDir',
  'demand.pathMissing': 'errors.demand.pathMissing',
  'demand.agentUnavailable': 'errors.demand.agentUnavailable',
  'demand.permissionUnsupported': 'errors.demand.permissionUnsupported',
  'demand.planRejectLimit': 'errors.demand.planRejectLimit',
  'demand.retryLimit': 'errors.demand.retryLimit',
  'demand.rollbackUnsupported': 'errors.demand.rollbackUnsupported',
  'demand.rollbackFailed': 'errors.demand.rollbackFailed',
  'demand.invalidImage': 'errors.demand.invalidImage',
  'demand.attachmentNotFound': 'errors.demand.attachmentNotFound',
  'permission.notFound': 'errors.permission.notFound',
  'demand.planGenFailed': 'errors.demand.planGenFailed',
  'demand.roleMissing': 'errors.demand.roleMissing',
  'demand.noExecutor': 'errors.demand.noExecutor',
  'automation.invalidInput': 'errors.automation.invalidInput',
  'automation.invalidRule': 'errors.automation.invalidRule',
  'automation.notFound': 'errors.automation.notFound',
  'automation.invalidState': 'errors.automation.invalidState',
  'automation.projectNotFound': 'errors.automation.projectNotFound',
  'automation.agentUnavailable': 'errors.automation.agentUnavailable',
  'automation.agentUnsupported': 'errors.automation.agentUnsupported',
  'automation.outputDirInvalid': 'errors.automation.outputDirInvalid',
  'automation.cliFailed': 'errors.automation.cliFailed',
  'automation.appCrash': 'errors.automation.appCrash',
  'automation.skipped': 'errors.automation.skipped',
  'usage.invalidInput': 'errors.usage.invalidInput',
  'balance.queryFailed': 'errors.balance.queryFailed',
  'cache.invalidDir': 'errors.cache.invalidDir',
  'cache.cleanFailed': 'errors.cache.cleanFailed',
  'backup.invalidFile': 'errors.backup.invalidFile',
  'backup.importFailed': 'errors.backup.importFailed',
  'network.invalidProxy': 'errors.network.invalidProxy',
  'update.checkFailed': 'errors.update.checkFailed',
  'update.downloadFailed': 'errors.update.downloadFailed',
  'update.installFailed': 'errors.update.installFailed',
  'kb.sourceNotFound': 'errors.kb.sourceNotFound',
  'kb.pathInvalid': 'errors.kb.pathInvalid',
  'kb.pathNotFound': 'errors.kb.pathNotFound',
  'kb.duplicateSource': 'errors.kb.duplicateSource',
  'kb.entryNotFound': 'errors.kb.entryNotFound',
  'kb.readonlyEntry': 'errors.kb.readonlyEntry',
  'kb.entryTitleRequired': 'errors.kb.entryTitleRequired',
  'kb.scanFailed': 'errors.kb.scanFailed',
  'kb.remoteOffline': 'errors.kb.remoteOffline',
  'kb.remoteAuthFailed': 'errors.kb.remoteAuthFailed',
  'kb.fileTooLarge': 'errors.kb.fileTooLarge',
  'kb.docNotFound': 'errors.kb.docNotFound',
  'kb.markNotFound': 'errors.kb.markNotFound',
  'kb.markQuoteEmpty': 'errors.kb.markQuoteEmpty',
  'kb.markTooLong': 'errors.kb.markTooLong',
  'kb.unsupportedLink': 'errors.kb.unsupportedLink',
  TIMEOUT: 'errors.TIMEOUT',
  APP_CRASH: 'errors.APP_CRASH',
  EXEC_FAILED: 'errors.EXEC_FAILED',
  EXEC_TIMEOUT: 'errors.EXEC_TIMEOUT',
};

const ROLE_LABEL_KEY: Record<string, MessageKey> = {
  decide: 'agents.role.decide',
  deploy: 'agents.role.deploy',
  execute: 'agents.role.execute',
  verify: 'agents.role.verify',
};

export type TFunction = (key: MessageKey, params?: MessageParams) => string;

export function errorMessageKey(code: string): MessageKey {
  return ERROR_KEY_BY_CODE[code] ?? 'errors.unknown';
}

function localizeErrorParams(
  t: TFunction,
  code: string,
  params?: Record<string, string | number>,
): Record<string, string | number> | undefined {
  if (!params) return undefined;
  if (code === 'demand.roleMissing' && typeof params.role === 'string') {
    const roleKey = ROLE_LABEL_KEY[params.role];
    if (roleKey) return { ...params, role: t(roleKey) };
  }
  return params;
}

export function apiErrorMessage(t: TFunction, error: unknown): string {
  if (error instanceof ApiError) {
    return t(errorMessageKey(error.code), localizeErrorParams(t, error.code, error.params));
  }
  return t('errors.unknown');
}

export function apiErrorDetail(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.detail;
  if (error instanceof Error && error.message) return error.message;
  return undefined;
}

export function errorCodeOf(error: unknown): string {
  if (error instanceof ApiError) return error.code;
  if (error instanceof Error && error.message) return error.message;
  return 'unknown';
}

export function unwrapResult<T>(result: ApiResult<T>): T {
  if (result.ok) return result.data;
  throw new ApiError(result.error);
}

function getApi(): Bridge {
  const bridge = (window as unknown as { api?: Bridge }).api;
  if (!bridge) {
    throw new Error('window.api is not available');
  }
  return bridge;
}

function getSection<K extends 'app' | 'projects' | 'agents' | 'providers'>(
  name: K,
): Bridge[K] {
  const section = getApi()[name];
  if (!section) {
    throw new Error(`window.api.${name} is not available`);
  }
  return section;
}

export function getSettings(): Promise<SettingsSnapshot> {
  return getApi().settings.get();
}

export function updateSettings(patch: SettingsPatch): Promise<SettingsSnapshot> {
  const section = getApi().settings as unknown as {
    update(patch: SettingsPatch): Promise<SettingsSnapshot>;
  };
  return section.update(patch);
}

export function onSettingsUpdated(cb: (snap: SettingsSnapshot) => void): () => void {
  try {
    return getApi().onSettingsUpdated(cb);
  } catch {
    return () => {};
  }
}

export function applySettingsSnapshot(snap: SettingsSnapshot): void {
  applyDocumentAppearance(document.documentElement, snap);
}

export function pickFolder(options?: { title?: string }): Promise<string | null> {
  return getSection('app').pickFolder(options);
}

export function pickFile(): Promise<string | null> {
  return getSection('app').pickFile();
}

export async function exportDiagnostics(): Promise<{ path: string } | null> {
  const section = getSection('app') as Bridge['app'] & {
    exportDiagnostics?: () => Promise<ApiResult<{ path: string } | null>>;
  };
  if (typeof section.exportDiagnostics !== 'function') {
    throw new Error('window.api.app.exportDiagnostics is not available');
  }
  return unwrapResult(await section.exportDiagnostics());
}

export async function readReadme(id: string): Promise<ProjectReadmeDto> {
  return unwrapResult(await window.api.projects.readReadme(id));
}

export const readProjectReadme = readReadme;

export async function queryRelayUsage(providerId: string, days = 7): Promise<RelayUsageDto> {
  return unwrapResult(await window.api.balance.usage(providerId, days));
}

export const queryRelayDailyUsage = queryRelayUsage;

export async function listProjects(): Promise<ProjectDto[]> {
  return unwrapResult(await getSection('projects').list());
}

export async function addProject(path: string): Promise<ProjectDto> {
  return unwrapResult(await getSection('projects').add(path));
}

export async function updateProject(id: string, patch: ProjectPatch): Promise<ProjectDto> {
  return unwrapResult(await getSection('projects').update(id, patch));
}

export async function removeProject(id: string): Promise<{ id: string }> {
  return unwrapResult(await getSection('projects').remove(id));
}

export async function checkProjectPaths(): Promise<ProjectDto[]> {
  return unwrapResult(await getSection('projects').checkPaths());
}

export async function detectProjectGit(id: string): Promise<{ branch: string | null }> {
  return unwrapResult(await getSection('projects').detectGit(id));
}

export async function listAgents(): Promise<AgentDto[]> {
  return unwrapResult(await getSection('agents').list());
}

export async function detectAgents(): Promise<AgentDto[]> {
  return unwrapResult(await getSection('agents').detect());
}

export async function addManualAgent(path: string): Promise<AgentDto> {
  return unwrapResult(await getSection('agents').addManual(path));
}

export async function testAgent(id: string): Promise<AgentTestResult> {
  return unwrapResult(await getSection('agents').test(id));
}

export async function checkAgents(): Promise<AgentDto[]> {
  const section = getSection('agents') as Bridge['agents'] & {
    check?: () => Promise<ApiResult<AgentDto[]>>;
  };
  if (typeof section.check !== 'function') {
    throw new Error('window.api.agents.check is not available');
  }
  return unwrapResult(await section.check());
}

export async function setAgentEnabled(id: string, enabled: boolean): Promise<AgentDto> {
  return unwrapResult(await getSection('agents').setEnabled(id, enabled));
}

export async function setAgentPermissions(
  id: string,
  permissions: AgentCapabilities,
): Promise<AgentDto> {
  const section = getSection('agents') as Bridge['agents'] & {
    setPermissions?: (
      id: string,
      permissions: AgentCapabilities,
    ) => Promise<ApiResult<AgentDto>>;
  };
  if (typeof section.setPermissions !== 'function') {
    throw new Error('window.api.agents.setPermissions is not available');
  }
  return unwrapResult(await section.setPermissions(id, permissions));
}

export async function setAgentRoles(id: string, roles: AgentRole[]): Promise<AgentDto> {
  const section = getSection('agents') as Bridge['agents'] & {
    setRoles?: (id: string, roles: AgentRole[]) => Promise<ApiResult<AgentDto>>;
  };
  if (typeof section.setRoles !== 'function') {
    throw new Error('window.api.agents.setRoles is not available');
  }
  return unwrapResult(await section.setRoles(id, roles));
}

export async function setAgentDefault(id: string): Promise<AgentDto> {
  return unwrapResult(await getSection('agents').setDefault(id));
}

export async function removeAgent(id: string): Promise<{ id: string }> {
  return unwrapResult(await getSection('agents').remove(id));
}

export async function listProviders(): Promise<ProviderDto[]> {
  return unwrapResult(await getSection('providers').list());
}

export async function saveProvider(input: ProviderInputWithModels): Promise<ProviderDto> {
  return unwrapResult(await getSection('providers').save(input));
}

export async function removeProvider(id: string): Promise<{ id: string }> {
  return unwrapResult(await getSection('providers').remove(id));
}

export async function testProvider(
  input: ProviderTestInputWithModels,
): Promise<ProviderTestResult> {
  return unwrapResult(await getSection('providers').test(input));
}

export async function fetchProviderModels(
  input: ProviderTestInputWithModels,
): Promise<string[]> {
  return unwrapResult(await getSection('providers').fetchModels(input));
}

export async function setProviderEnabled(id: string, enabled: boolean): Promise<ProviderDto> {
  const section = getSection('providers') as Bridge['providers'] & {
    setEnabled?: (id: string, enabled: boolean) => Promise<ApiResult<ProviderDto>>;
  };
  if (typeof section.setEnabled !== 'function') {
    throw new Error('window.api.providers.setEnabled is not available');
  }
  return unwrapResult(await section.setEnabled(id, enabled));
}

export async function getProviderEnvAvailable(
  keys: string[],
): Promise<Record<string, boolean>> {
  const section = getSection('providers') as Bridge['providers'] & {
    envAvailable?: (keys: string[]) => Promise<ApiResult<Record<string, boolean>>>;
  };
  if (typeof section.envAvailable !== 'function') {
    throw new Error('window.api.providers.envAvailable is not available');
  }
  return unwrapResult(await section.envAvailable(keys));
}

function getM3(): Partial<M3Bridge> {
  return getApi() as unknown as Partial<M3Bridge>;
}

function getDemandsSection(): DemandsSection {
  const section = getM3().demands;
  if (!section) throw new Error('window.api.demands is not available');
  return section;
}

function getPermissionsSection(): PermissionsSection {
  const section = getM3().permissions;
  if (!section) throw new Error('window.api.permissions is not available');
  return section;
}

export async function createDemand(input: CreateDemandInput): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().create(input));
}

export async function listDemands(): Promise<DemandDto[]> {
  return unwrapResult(await getDemandsSection().list());
}

export async function getDemand(id: string): Promise<DemandDetail> {
  return unwrapResult(await getDemandsSection().get(id));
}

export async function approveDemandPlan(id: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().approvePlan(id));
}

export async function rejectDemandPlan(id: string, reason: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().rejectPlan(id, reason));
}

export async function abortDemand(id: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().abort(id));
}

export async function retryDemand(id: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().retry(id));
}

export async function cancelQueuedDemand(id: string): Promise<{ id: string }> {
  return unwrapResult(await getDemandsSection().cancelQueued(id));
}

export async function acceptDemand(id: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().accept(id));
}

export async function rejectDemandAcceptance(id: string, reason: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().rejectAcceptance(id, reason));
}

export async function getDemandLogs(
  attemptId: string,
  opts?: DemandLogOptions,
): Promise<LogLine[]> {
  return unwrapResult(await getDemandsSection().getLogs(attemptId, opts));
}

export async function getDemandDiff(demandId: string): Promise<DiffDto> {
  return unwrapResult(await getDemandsSection().getDiff(demandId));
}

export async function rollbackDemand(demandId: string): Promise<DemandDto> {
  return unwrapResult(await getDemandsSection().rollback(demandId));
}

export async function getDemandAttachment(id: string): Promise<DemandAttachmentDto> {
  const section = getDemandsSection();
  if (typeof section.getAttachment !== 'function') {
    throw new Error('window.api.demands.getAttachment is not available');
  }
  return unwrapResult(await section.getAttachment(id));
}

export async function respondPermission(
  id: string,
  allowed: boolean,
): Promise<PermissionRespondResult> {
  return unwrapResult(await getPermissionsSection().respond(id, allowed));
}

export function onDemandUpdated(cb: (demand: DemandDto) => void): () => void {
  try {
    const fn = getM3().onDemandUpdated;
    return typeof fn === 'function' ? fn(cb) : () => {};
  } catch {
    return () => {};
  }
}

export function onDemandLog(
  cb: (payload: { attemptId: string; lines: LogLine[] }) => void,
): () => void {
  try {
    const fn = getM3().onDemandLog;
    return typeof fn === 'function' ? fn(cb) : () => {};
  } catch {
    return () => {};
  }
}

export function onPermissionRequested(cb: (permission: PermissionDto) => void): () => void {
  try {
    const fn = getM3().onPermissionRequested;
    return typeof fn === 'function' ? fn(cb) : () => {};
  } catch {
    return () => {};
  }
}

function getM5(): Partial<M5Bridge> {
  return getApi() as unknown as Partial<M5Bridge>;
}

function getAutomationSection(): AutomationSection {
  const section = getM5().automation;
  if (!section) throw new Error('window.api.automation is not available');
  return section;
}

export function onAutomationUpdated(cb: (event: AutomationEvent) => void): () => void {
  try {
    const fn = getM5().onAutomationUpdated;
    return typeof fn === 'function' ? fn(cb) : () => {};
  } catch {
    return () => {};
  }
}

export async function listAutomationJobs(): Promise<ScheduledJobDto[]> {
  return unwrapResult(await getAutomationSection().listJobs());
}

export async function saveAutomationJob(input: ScheduledJobInput): Promise<ScheduledJobDto> {
  return unwrapResult(await getAutomationSection().saveJob(input));
}

export async function removeAutomationJob(id: string): Promise<{ id: string }> {
  return unwrapResult(await getAutomationSection().removeJob(id));
}

export async function setAutomationJobEnabled(
  id: string,
  enabled: boolean,
): Promise<ScheduledJobDto> {
  return unwrapResult(await getAutomationSection().setJobEnabled(id, enabled));
}

export async function getAutomationJobRuns(jobId: string): Promise<JobRunDto[]> {
  return unwrapResult(await getAutomationSection().getJobRuns(jobId));
}

export async function getAutomationMissed(): Promise<MissedInfo> {
  return unwrapResult(await getAutomationSection().getMissed());
}

export async function resolveAutomationMissed(run: boolean): Promise<{ resolved: true }> {
  return unwrapResult(await getAutomationSection().resolveMissed(run));
}

export async function listFlowTemplates(): Promise<FlowTemplateDto[]> {
  return unwrapResult(await getAutomationSection().listTemplates());
}

export async function saveFlowTemplate(input: FlowTemplateInput): Promise<FlowTemplateDto> {
  return unwrapResult(await getAutomationSection().saveTemplate(input));
}

export async function removeFlowTemplate(id: string): Promise<{ id: string }> {
  return unwrapResult(await getAutomationSection().removeTemplate(id));
}

export async function runAutomationFlow(input: FlowRunInput): Promise<FlowRunDto> {
  return unwrapResult(await getAutomationSection().runFlow(input));
}

export async function listFlowRuns(): Promise<FlowRunDto[]> {
  return unwrapResult(await getAutomationSection().listFlowRuns());
}

export async function confirmAutomationFlow(runId: string, allow: boolean): Promise<FlowRunDto> {
  return unwrapResult(await getAutomationSection().confirmFlow(runId, allow));
}

export async function resumeAutomationFlow(runId: string): Promise<FlowRunDto> {
  return unwrapResult(await getAutomationSection().resumeFlow(runId));
}

export async function getAutomationStatus(): Promise<AutomationStatus> {
  return unwrapResult(await getAutomationSection().getStatus());
}

export async function pauseAllAutomation(paused: boolean): Promise<AutomationStatus> {
  return unwrapResult(await getAutomationSection().pauseAll(paused));
}

function getM6(): Partial<M6Bridge> {
  return getApi() as unknown as Partial<M6Bridge>;
}

function getUsageSection(): UsageSection {
  const section = getM6().usage;
  if (!section) throw new Error('window.api.usage is not available');
  return section;
}

export async function getUsageSummary(days: number): Promise<UsageSummaryDto> {
  return unwrapResult(await getUsageSection().summary(days));
}

export async function queryBalance(): Promise<BalanceQueryResult> {
  return unwrapResult(await getUsageSection().balanceQuery());
}

function getM7(): Partial<M7Bridge> {
  return getApi() as unknown as Partial<M7Bridge>;
}

function getCacheSection(): CacheSection {
  const section = getM7().cache;
  if (!section) throw new Error('window.api.cache is not available');
  return section;
}

function getBackupSection(): BackupSection {
  const section = getM7().backup;
  if (!section) throw new Error('window.api.backup is not available');
  return section;
}

export const cache = {
  scan: async (): Promise<CacheStatsDto> => unwrapResult(await getCacheSection().scan()),
  clean: async (categories: CacheCategory[] | 'all'): Promise<CacheCleanResult> =>
    unwrapResult(await getCacheSection().clean(categories)),
  setDir: async (input: CacheSetDirInput): Promise<CacheDirResult> =>
    unwrapResult(await getCacheSection().setDir(input)),
};

export const backup = {
  export: async (): Promise<BackupSummary> => unwrapResult(await getBackupSection().export()),
  import: async (): Promise<BackupSummary> => unwrapResult(await getBackupSection().import()),
};

function getUpdatesSection(): UpdatesSection {
  const section = getM7().updates;
  if (!section) throw new Error('window.api.updates is not available');
  return section;
}

function getNetworkSection(): NetworkSection {
  const section = getM7().network;
  if (!section) throw new Error('window.api.network is not available');
  return section;
}

export async function getUpdateState(): Promise<UpdateStateDto> {
  return unwrapResult(await getUpdatesSection().getState());
}

export async function checkUpdate(): Promise<UpdateStateDto> {
  return unwrapResult(await getUpdatesSection().check());
}

export async function downloadUpdate(): Promise<UpdateStateDto> {
  return unwrapResult(await getUpdatesSection().download());
}

export async function installUpdate(): Promise<{ ok: true }> {
  return unwrapResult(await getUpdatesSection().install());
}

export function onUpdateState(cb: (state: UpdateStateDto) => void): () => void {
  try {
    const fn = getM7().onUpdateState;
    return typeof fn === 'function' ? fn(cb) : () => {};
  } catch {
    return () => {};
  }
}

export async function resolveProxy(url: string): Promise<{ proxy: string }> {
  return unwrapResult(await getNetworkSection().resolveProxy(url));
}

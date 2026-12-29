import type {
  KbEvent, KbSourceDto, KbSourceInput, KbSourcePatch, KbScanResult, KbFindInput, KbFindEvent,
  KbDocListQuery, KbDocListResult, KbDocDetail, KbSearchQuery, KbSearchResult,
  KbMarkDto, KbMarkInput, KbMarksExport,
  ScheduledJobDto, ScheduledJobInput, JobRunDto, MissedInfo, FlowTemplateDto, FlowTemplateInput,
  FlowRunDto, FlowRunInput, AutomationStatus, AutomationEvent,
  UsageSummaryDto, BalanceQueryResult,
  CacheStatsDto, CacheCleanResult, CacheDirResult, CacheCategory, BackupSummary,
} from '../shared/types'
import type { AgentCapabilities, AgentDto, AgentTestResult, ApiResult, AgentRole, SettingsPatch, ProjectDto, ProjectPatch, ProviderDto, ProviderInput, ProviderTestInput, ProviderTestResult, SettingsSnapshot, UpdateStateDto } from '../shared/types'

import type { DemandAttachmentData, DemandInput, DemandDto, DemandDetail, DemandLog, DiffDto, LogLine, LogOptions, PermissionDto, PermissionResult } from '../shared/types'
import type { EditAction, ProjectReadmeDto, RelayUsageDto } from '../shared/types'
export interface KnowledgeMarksApi {
  list(docId: string): Promise<ApiResult<KbMarkDto[]>>
  save(input: KbMarkInput): Promise<ApiResult<KbMarkDto>>
  remove(id: string): Promise<ApiResult<{ id: string }>>
  export(input: { docId?: string }): Promise<ApiResult<KbMarksExport>>
}
export interface SeaOfCloudsApi {
  knowledge: {
    sources: {
      list(): Promise<ApiResult<KbSourceDto[]>>
      add(input: KbSourceInput): Promise<ApiResult<KbSourceDto>>
      update(id: string, patch: KbSourcePatch): Promise<ApiResult<KbSourceDto>>
      remove(id: string): Promise<ApiResult<{ id: string }>>
      scan(id: string): Promise<ApiResult<KbScanResult>>
    }
    docs: { list(query?: KbDocListQuery): Promise<ApiResult<KbDocListResult>> }
    marks: KnowledgeMarksApi
    search(query: KbSearchQuery): Promise<ApiResult<KbSearchResult>>
    getDoc(docId: string): Promise<ApiResult<KbDocDetail>>
    openReader(docId: string, sectionId?: string): Promise<ApiResult<{ windowId: number }>>
    openDir(id?: string): Promise<ApiResult<{ opened: true }>>
    openLink(href: string): Promise<ApiResult<{ opened: boolean }>>
    find(input: KbFindInput): Promise<ApiResult<{ ok: true }>>
    findStop(): Promise<ApiResult<{ ok: true }>>
    onUpdated(cb: (event: KbEvent) => void): () => void
    onFind(cb: (event: KbFindEvent) => void): () => void
  }
  balance: { usage(providerId: string, days?: number): Promise<ApiResult<RelayUsageDto>> }
  cache: {
    scan(): Promise<ApiResult<CacheStatsDto>>
    clean(categories: CacheCategory[] | 'all'): Promise<ApiResult<CacheCleanResult>>
    setDir(input: { dir: string; migrate: boolean; cleanOld: boolean }): Promise<ApiResult<CacheDirResult>>
  }
  backup: {
    export(): Promise<ApiResult<BackupSummary>>
    import(): Promise<ApiResult<BackupSummary>>
  }
  usage: {
    summary(days: number): Promise<ApiResult<UsageSummaryDto>>
    balanceQuery(): Promise<ApiResult<BalanceQueryResult>>
  }
  automation: {
    listJobs(): Promise<ApiResult<ScheduledJobDto[]>>
    saveJob(input: ScheduledJobInput): Promise<ApiResult<ScheduledJobDto>>
    removeJob(id: string): Promise<ApiResult<{ id: string }>>
    setJobEnabled(id: string, enabled: boolean): Promise<ApiResult<ScheduledJobDto>>
    getJobRuns(jobId: string): Promise<ApiResult<JobRunDto[]>>
    getMissed(): Promise<ApiResult<MissedInfo>>
    resolveMissed(run: boolean): Promise<ApiResult<{ resolved: true }>>
    listTemplates(): Promise<ApiResult<FlowTemplateDto[]>>
    saveTemplate(input: FlowTemplateInput): Promise<ApiResult<FlowTemplateDto>>
    removeTemplate(id: string): Promise<ApiResult<{ id: string }>>
    runFlow(input: FlowRunInput): Promise<ApiResult<FlowRunDto>>
    listFlowRuns(): Promise<ApiResult<FlowRunDto[]>>
    confirmFlow(runId: string, allow: boolean): Promise<ApiResult<FlowRunDto>>
    resumeFlow(runId: string): Promise<ApiResult<FlowRunDto>>
    getStatus(): Promise<ApiResult<AutomationStatus>>
    pauseAll(paused: boolean): Promise<ApiResult<AutomationStatus>>
  }
  onAutomationUpdated(cb: (e: AutomationEvent) => void): () => void
  demands: {
    create(input: DemandInput): Promise<ApiResult<DemandDto>>
    list(): Promise<ApiResult<DemandDto[]>>
    get(id: string): Promise<ApiResult<DemandDetail>>
    getAttachment(id: string): Promise<ApiResult<DemandAttachmentData>>
    approvePlan(id: string): Promise<ApiResult<DemandDto>>
    rejectPlan(id: string, reason: string): Promise<ApiResult<DemandDto>>
    abort(id: string): Promise<ApiResult<DemandDto>>
    retry(id: string): Promise<ApiResult<DemandDto>>
    cancelQueued(id: string): Promise<ApiResult<{ id: string }>>
    accept(id: string): Promise<ApiResult<DemandDto>>
    rejectAcceptance(id: string, reason: string): Promise<ApiResult<DemandDto>>
    getLogs(attemptId: string, opts?: LogOptions): Promise<ApiResult<LogLine[]>>
    getDiff(demandId: string): Promise<ApiResult<DiffDto>>
    rollback(demandId: string): Promise<ApiResult<DemandDto>>
  }
  permissions: { respond(id: string, allowed: boolean): Promise<ApiResult<PermissionResult>> }
  onDemandUpdated(cb: (d: DemandDto) => void): () => void
  onDemandLog(cb: (payload: DemandLog) => void): () => void
  onPermissionRequested(cb: (p: PermissionDto) => void): () => void
  settings: {
    get(): Promise<SettingsSnapshot>
    update(patch: SettingsPatch): Promise<SettingsSnapshot>
  }
  app: {
    edit(action: EditAction): Promise<ApiResult<void>>
    quit(): Promise<ApiResult<void>>
    exportDiagnostics(): Promise<ApiResult<{ path: string } | null>>
    pickFolder(options?: { title?: string }): Promise<string | null>
    pickFile(): Promise<string | null>
  }
  projects: {
    readReadme(id: string): Promise<ApiResult<ProjectReadmeDto>>
    list(): Promise<ApiResult<ProjectDto[]>>
    add(path: string): Promise<ApiResult<ProjectDto>>
    update(id: string, patch: ProjectPatch): Promise<ApiResult<ProjectDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
    checkPaths(): Promise<ApiResult<ProjectDto[]>>
    detectGit(id: string): Promise<ApiResult<{ branch: string | null }>>
  }
  agents: {
    list(): Promise<ApiResult<AgentDto[]>>
    check(): Promise<ApiResult<AgentDto[]>>
    detect(): Promise<ApiResult<AgentDto[]>>
    addManual(path: string): Promise<ApiResult<AgentDto>>
    test(id: string): Promise<ApiResult<AgentTestResult>>
    setEnabled(id: string, enabled: boolean): Promise<ApiResult<AgentDto>>
    setPermissions(id: string, permissions: AgentCapabilities): Promise<ApiResult<AgentDto>>
    setRoles(id: string, roles: AgentRole[]): Promise<ApiResult<AgentDto>>
    setDefault(id: string): Promise<ApiResult<AgentDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
  }
  providers: {
    list(): Promise<ApiResult<ProviderDto[]>>
    save(input: ProviderInput): Promise<ApiResult<ProviderDto>>
    setEnabled(id: string, enabled: boolean): Promise<ApiResult<ProviderDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
    test(input: ProviderTestInput): Promise<ApiResult<ProviderTestResult>>
    fetchModels(input: ProviderTestInput): Promise<ApiResult<string[]>>
    envAvailable(keys: string[]): Promise<ApiResult<Record<string, boolean>>>
  }
  onSettingsUpdated(callback: (snapshot: SettingsSnapshot) => void): () => void
  updates: {
    getState(): Promise<ApiResult<UpdateStateDto>>
    check(): Promise<ApiResult<UpdateStateDto>>
    download(): Promise<ApiResult<UpdateStateDto>>
    install(): Promise<ApiResult<{ ok: true }>>
  }
  onUpdateState(callback: (state: UpdateStateDto) => void): () => void
  network: { resolveProxy(url: string): Promise<ApiResult<{ proxy: string }>> }
}

declare global {
  interface Window {
    api: SeaOfCloudsApi
  }
}

export {}

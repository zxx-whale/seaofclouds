import type { AgentCapabilities, AgentDto, AgentTestResult, ApiResult, AppSettings, ProjectDto, ProjectPatch, ProviderDto, ProviderInput, ProviderTestInput, ProviderTestResult, SettingsSnapshot } from '../shared/types'

export interface SeaOfCloudsApi {
  settings: {
    get(): Promise<SettingsSnapshot>
    update(patch: Partial<AppSettings>): Promise<SettingsSnapshot>
  }
  app: {
    pickFolder(): Promise<string | null>
    pickFile(): Promise<string | null>
  }
  projects: {
    list(): Promise<ApiResult<ProjectDto[]>>
    add(path: string): Promise<ApiResult<ProjectDto>>
    update(id: string, patch: ProjectPatch): Promise<ApiResult<ProjectDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
    checkPaths(): Promise<ApiResult<ProjectDto[]>>
    detectGit(id: string): Promise<ApiResult<{ branch: string | null }>>
  }
  agents: {
    list(): Promise<ApiResult<AgentDto[]>>
    detect(): Promise<ApiResult<AgentDto[]>>
    addManual(path: string): Promise<ApiResult<AgentDto>>
    test(id: string): Promise<ApiResult<AgentTestResult>>
    setEnabled(id: string, enabled: boolean): Promise<ApiResult<AgentDto>>
    setPermissions(id: string, permissions: AgentCapabilities): Promise<ApiResult<AgentDto>>
    setDefault(id: string): Promise<ApiResult<AgentDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
  }
  providers: {
    list(): Promise<ApiResult<ProviderDto[]>>
    save(input: ProviderInput): Promise<ApiResult<ProviderDto>>
    remove(id: string): Promise<ApiResult<{ id: string }>>
    test(input: ProviderTestInput): Promise<ApiResult<ProviderTestResult>>
    fetchModels(input: ProviderTestInput): Promise<ApiResult<string[]>>
    envAvailable(keys: string[]): Promise<ApiResult<Record<string, boolean>>>
  }
  onSettingsUpdated(callback: (snapshot: SettingsSnapshot) => void): () => void
}

declare global {
  interface Window {
    api: SeaOfCloudsApi
  }
}

export {}

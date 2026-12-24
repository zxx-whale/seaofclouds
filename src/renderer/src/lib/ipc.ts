import type { AppSettings, SettingsSnapshot } from '../../../shared/types';
import type { AppLanguage, FontSize, Theme } from '../../../shared/constants';
import type { MessageKey, MessageParams } from '../../../shared/i18n';
import type {
  AgentCapabilities,
  AgentDto,
  AgentTestResult,
  ApiResult,
  AppError,
  ProjectDto,
  ProjectPatch,
  ProviderDto,
  ProviderInput,
  ProviderTestInput,
  ProviderTestResult,
} from '../../../shared/types';

export type { AppSettings, SettingsSnapshot };
export type { AppLanguage, FontSize, Theme };
export type {
  AgentCapabilities,
  AgentDto,
  AgentTestResult,
  ApiResult,
  AppError,
  ProjectDto,
  ProjectPatch,
  ProviderDto,
  ProviderInput,
  ProviderTestInput,
  ProviderTestResult,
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
};

export type TFunction = (key: MessageKey, params?: MessageParams) => string;

export function errorMessageKey(code: string): MessageKey {
  return ERROR_KEY_BY_CODE[code] ?? 'errors.unknown';
}

export function apiErrorMessage(t: TFunction, error: unknown): string {
  if (error instanceof ApiError) return t(errorMessageKey(error.code), error.params);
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

export function updateSettings(patch: Partial<AppSettings>): Promise<SettingsSnapshot> {
  return getApi().settings.update(patch);
}

export function onSettingsUpdated(cb: (snap: SettingsSnapshot) => void): () => void {
  try {
    return getApi().onSettingsUpdated(cb);
  } catch {
    return () => {};
  }
}

export function applySettingsSnapshot(snap: SettingsSnapshot): void {
  const root = document.documentElement;
  root.dataset.theme = snap.resolvedTheme;
  root.dataset.fontSize = snap.settings.fontSize;
  root.lang = snap.resolvedLocale;
}

export function pickFolder(): Promise<string | null> {
  return getSection('app').pickFolder();
}

export function pickFile(): Promise<string | null> {
  return getSection('app').pickFile();
}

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

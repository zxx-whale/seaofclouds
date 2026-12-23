import type { AppSettings, SettingsSnapshot } from '../../../shared/types';
import type { AppLanguage, FontSize, Theme } from '../../../shared/constants';

export type { AppSettings, SettingsSnapshot };
export type { AppLanguage, FontSize, Theme };
export type ResolvedLocale = SettingsSnapshot['resolvedLocale'];
export type ResolvedTheme = SettingsSnapshot['resolvedTheme'];

interface SettingsBridge {
  get(): Promise<SettingsSnapshot>;
  update(patch: Partial<AppSettings>): Promise<SettingsSnapshot>;
}

interface ApiBridge {
  settings: SettingsBridge;
  onSettingsUpdated(cb: (snap: SettingsSnapshot) => void): () => void;
}

function getApi(): ApiBridge {
  const bridge = (window as unknown as { api?: ApiBridge }).api;
  if (!bridge) {
    throw new Error('window.api is not available');
  }
  return bridge;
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

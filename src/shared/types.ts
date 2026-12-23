import type { AppLanguage, FontSize, Theme } from './constants'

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
  protocol: string
  baseUrl?: string
  model?: string
}

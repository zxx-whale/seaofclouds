import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, nativeTheme } from 'electron'
import { appConfigSchema, defaultAppConfig, settingsPatchSchema } from '../../shared/schemas'
import type { AppConfig, AppSettings, SettingsSnapshot } from '../../shared/types'
import { getDataDir } from '../db'
import { i18nService } from './i18nService'

export function getAppConfigPath(): string {
  return join(getDataDir(), 'config', 'app.json')
}

export class SettingsService {
  private config: AppConfig = defaultAppConfig

  load(): AppSettings {
    const filePath = getAppConfigPath()
    mkdirSync(join(getDataDir(), 'config'), { recursive: true })
    if (!existsSync(filePath)) {
      this.save()
      return this.config.appearance
    }
    try {
      const parsed = appConfigSchema.parse(JSON.parse(readFileSync(filePath, 'utf8')))
      this.config = parsed
    } catch {
      this.config = defaultAppConfig
      this.save()
    }
    return this.config.appearance
  }

  save(): void {
    const filePath = getAppConfigPath()
    mkdirSync(join(getDataDir(), 'config'), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(this.config, null, 2)}\n`, 'utf8')
  }

  get(): AppSettings {
    return this.config.appearance
  }

  getRuntime() {
    return { concurrency: this.config.runtime?.agentConcurrency ?? 1, timeouts: this.config.timeouts ?? {} }
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const safePatch = settingsPatchSchema.parse(patch)
    this.config = {
      ...this.config,
      appearance: { ...this.config.appearance, ...safePatch },
    }
    this.save()
    return this.config.appearance
  }

  snapshot(): SettingsSnapshot {
    const settings = this.get()
    const resolvedLocale = i18nService.resolve(settings.language)
    const resolvedTheme = settings.theme === 'system'
      ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
      : settings.theme
    return { settings, resolvedLocale, resolvedTheme }
  }
}

export const settingsService = new SettingsService()

export function ensureSettingsLoaded(): void {
  if (!app.isReady()) return
  settingsService.load()
}

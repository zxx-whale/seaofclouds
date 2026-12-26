import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, nativeTheme } from 'electron'
import { appConfigSchema, defaultAppConfig, settingsPatchSchema } from '../../shared/schemas'
import type { AppSettings, SettingsPatch, SettingsSnapshot } from '../../shared/types'
import { getDataDir } from '../db'
import { i18nService } from './i18nService'

export function getAppConfigPath(): string {
  return join(getDataDir(), 'config', 'app.json')
}

export class SettingsService {
  private config = defaultAppConfig

  load(): AppSettings {
    const filePath = getAppConfigPath()
    if (existsSync(filePath)) {
      try {
        this.config = appConfigSchema.parse(JSON.parse(readFileSync(filePath, 'utf8')))
      } catch {
        this.config = defaultAppConfig
        this.save()
      }
    } else {
      this.config = defaultAppConfig
      this.save()
    }
    this.syncAutoStart()
    return this.config.appearance
  }

  private syncAutoStart() {
    if (process.env.SMOKE === '1' || process.argv.includes('--smoke')) return
    try {
      app.setLoginItemSettings({ openAtLogin: this.config.runtime.autoStart })
    } catch {
      console.warn('[settings] Login item settings are unavailable')
    }
  }

  private save(config = this.config): void {
    const filePath = getAppConfigPath()
    mkdirSync(join(getDataDir(), 'config'), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  }

  get(): AppSettings {
    return this.config.appearance
  }

  getRuntime() {
    const { runtime, timeouts } = this.config
    return { ...runtime, concurrency: runtime.agentConcurrency, timeouts }
  }

  getCacheSettings() { return this.config.cache }
  getConfig() { return structuredClone(this.config) }

  update(patch: SettingsPatch): AppSettings {
    const { notifications, runtime, timeouts, balance, shortcuts, cache, network, updates, onboardingDone, ...rawAppearance } = settingsPatchSchema.parse(patch)
    // 省略字段不能覆盖已有值，避免无关设置更新把配色或侧栏状态恢复默认。
    const appearance = Object.fromEntries(Object.entries(rawAppearance).filter(([, value]) => value !== undefined))
    const old = this.config
    const next = appConfigSchema.parse({
      schemaVersion: old.schemaVersion,
      appearance: { ...old.appearance, ...appearance },
      notifications: { ...old.notifications, ...notifications },
      runtime: { ...old.runtime, ...runtime },
      timeouts: { ...old.timeouts, ...timeouts },
      balance: { ...old.balance, ...balance },
      shortcuts: { ...old.shortcuts, ...shortcuts },
      cache: { ...old.cache, ...cache },
      network: { ...old.network, ...network },
      updates: { ...old.updates, ...updates },
      onboardingDone: onboardingDone ?? old.onboardingDone,
    })
    this.save(next)
    this.config = next
    if (next.runtime.autoStart !== old.runtime.autoStart) this.syncAutoStart()
    return next.appearance
  }

  snapshot(): SettingsSnapshot {
    const settings = this.get()
    const resolvedLocale = i18nService.resolve(settings.language)
    const resolvedTheme = settings.theme === 'system'
      ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
      : settings.theme
    const { notifications, runtime, timeouts, balance, shortcuts, cache, network, updates, onboardingDone } = this.config
    return { settings, resolvedLocale, resolvedTheme, notifications, runtime, timeouts, balance, shortcuts, cache, network, updates, onboardingDone, appVersion: app.getVersion() }
  }
}

export const settingsService = new SettingsService()

export function ensureSettingsLoaded(): void {
  if (!app.isReady()) return
  settingsService.load()
}

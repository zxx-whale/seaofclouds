import type { AppSettings, SettingsSnapshot } from '../shared/types'

export interface SeaOfCloudsApi {
  settings: {
    get(): Promise<SettingsSnapshot>
    update(patch: Partial<AppSettings>): Promise<SettingsSnapshot>
  }
  onSettingsUpdated(callback: (snapshot: SettingsSnapshot) => void): () => void
}

declare global {
  interface Window {
    api: SeaOfCloudsApi
  }
}

export {}

import { join } from 'node:path'
import { getDataDir } from '../db'
import { settingsService } from './settingsService'

export function getCacheDir(): string {
  return settingsService.getCacheSettings().dir || join(getDataDir(), 'cache')
}

import { z } from 'zod'
import { APP_NAME, DEFAULT_SETTINGS } from './constants'

export const appSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  fontSize: z.enum(['small', 'standard', 'large']),
  language: z.enum(['system', 'zh-CN', 'en-US']),
})

export const appConfigSchema = z.object({
  schemaVersion: z.literal(1),
  appearance: appSettingsSchema,
})

export const settingsPatchSchema = appSettingsSchema.partial()

export const defaultAppConfig = {
  schemaVersion: 1 as const,
  appearance: { ...DEFAULT_SETTINGS },
}

export const appNameSchema = z.literal(APP_NAME)

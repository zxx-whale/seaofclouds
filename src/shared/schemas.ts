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

export const projectPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  techStack: z.string().optional(),
  defaultAgentId: z.string().nullable().optional(),
  ignoreDirs: z.array(z.string()).optional(),
})

export const providerInputSchema = z.object({
  id: z.string().optional(),
  presetId: z.string().optional(),
  name: z.string().trim().min(1),
  kind: z.string().min(1),
  protocol: z.string().min(1),
  baseUrl: z.string().trim().url(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
  enabled: z.boolean().optional(),
  envMap: z.record(z.string()).optional(),
})

export const providerTestInputSchema = z.object({
  providerId: z.string().optional(),
  name: z.string().optional(),
  protocol: z.string().min(1),
  baseUrl: z.string().trim().url(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
})

import { z } from 'zod'
import { LLM_PROTOCOLS } from './providerPresets'
import { APP_NAME, DEFAULT_SETTINGS } from './constants'

export const appSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  fontSize: z.enum(['small', 'standard', 'large']),
  language: z.enum(['system', 'zh-CN', 'en-US']),
})

export const appConfigSchema = z.object({
  schemaVersion: z.literal(1),
  appearance: appSettingsSchema,
  runtime: z.object({ agentConcurrency: z.number().int().positive().optional() }).passthrough().optional(),
  timeouts: z.object({
    planMs: z.number().int().positive().max(2147483647).optional(),
    executeMs: z.number().int().positive().max(2147483647).optional(),
    verifyMs: z.number().int().positive().max(2147483647).optional(),
    permissionConfirmMs: z.number().int().positive().max(300000).optional(),
  }).optional(),
})

export const demandInputSchema = z.object({
  projectId: z.string().default(''), agentId: z.string().optional(), requirement: z.string().default(''),
})
export const logOptionsSchema = z.object({
  beforeSeq: z.number().int().positive().optional(), limit: z.number().int().positive().optional(),
}).optional()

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

export const agentPermissionsSchema = z.object({
  streamingJson: z.boolean(),
  structuredOutput: z.boolean(),
  readonlyPlan: z.boolean(),
  permissionHook: z.boolean(),
}).strict()

export const envKeysSchema = z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/))
export const providerSlugSchema = z.string().regex(/^[a-z][a-z0-9-]*$/)
const providerIdSchema = z.union([providerSlugSchema, z.string().uuid()])
const providerUrlSchema = z.string().trim().url().refine((value) => {
  const url = URL.parse(value)
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    && !url.search && !url.hash
})

export const providerInputSchema = z.object({
  id: providerIdSchema.optional(),
  presetId: z.string().optional(),
  name: z.string().trim().min(1),
  kind: z.string().min(1),
  protocol: z.enum(LLM_PROTOCOLS),
  baseUrl: providerUrlSchema,
  apiKey: z.string().optional(),
  model: z.string().optional(),
  models: z.array(z.string()).optional(),
  enabled: z.boolean().optional(),
  envMap: z.record(z.string()).optional(),
})

export const providerTestInputSchema = z.object({
  providerId: providerIdSchema.optional(),
  presetId: z.string().optional(),
  name: z.string().optional(),
  protocol: z.enum(LLM_PROTOCOLS),
  baseUrl: providerUrlSchema,
  apiKey: z.string().optional(),
  model: z.string().optional(),
  models: z.array(z.string()).optional(),
})

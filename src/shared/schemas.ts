import { z } from 'zod'
import { LLM_PROTOCOLS } from './providerPresets'
import { APP_NAME, DEFAULT_SETTINGS } from './constants'
import { AGENT_ROLES } from './agentRoles'
import { DEMAND_DIFFICULTIES } from './tokens'
import { DEFAULT_SUBMIT_SHORTCUT, normalizeShortcut } from './shortcuts'

export const agentRolesSchema = z.array(z.enum(AGENT_ROLES)).transform(roles => [...new Set(roles)])

export const appSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  fontSize: z.enum(['small', 'standard', 'large']),
  language: z.enum(['system', 'zh-CN', 'en-US']),
})

const notifications = z.object({
  onSuccess: z.boolean().default(true),
  onFailure: z.boolean().default(true),
  onAwaitingAcceptance: z.boolean().default(true),
})
const runtime = z.object({
  agentConcurrency: z.number().int().min(1).max(10).default(1),
  closeToTray: z.boolean().default(true),
  autoStart: z.boolean().default(false),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
})
const stageMs = z.number().int().min(60000).max(86400000)
const timeouts = z.object({
  planMs: stageMs.default(600000),
  executeMs: stageMs.default(3600000),
  verifyMs: stageMs.default(900000),
  permissionConfirmMs: z.number().int().positive().max(300000).default(300000),
})

const balance = z.object({ warnThreshold: z.number().min(0).max(1e9) })
const shortcuts = z.object({
  submitDemand: z.string().trim().max(64)
    .refine(value => value === '' || normalizeShortcut(value) !== null)
    .default(DEFAULT_SUBMIT_SHORTCUT),
})
const proxyHost = z.string().trim().max(253).refine(value => {
  if (!value || /\s|[/?#]/.test(value) || value.includes('://')) return false
  if (/^\[[0-9a-f:]+\]$/i.test(value)) return true
  if (/^[0-9a-f:]+$/i.test(value) && value.includes(':')) return true
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    return value.split('.').every(part => Number(part) <= 255)
  }
  return /^(?=.{1,253}$)(?!-)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?!-)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(value)
})
const networkBase = z.object({
  mode: z.enum(['system', 'custom']).default('system'),
  host: z.string().trim().max(253).default(''),
  port: z.number().int().min(1).max(65535).default(7890),
})
const validateNetwork = (value: { mode?: 'system' | 'custom'; host?: string }, ctx: z.RefinementCtx) => {
  if (value.mode === 'custom') {
    const result = proxyHost.safeParse(value.host)
    if (!result.success || !value.host) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'Invalid proxy host' })
  } else if (value.host && !proxyHost.safeParse(value.host).success) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'Invalid proxy host' })
  }
}
const network = networkBase.superRefine(validateNetwork)
export const networkSettingsSchema = network
const updatesBase = z.object({
  autoCheck: z.boolean().default(true),
  feedUrl: z.string().trim().max(500).default(''),
})
const validateUpdates = (value: { feedUrl?: string }, ctx: z.RefinementCtx) => {
  if (!value.feedUrl) return
  try {
    const url = new URL(value.feedUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['feedUrl'], message: 'Invalid update feed URL' })
    }
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['feedUrl'], message: 'Invalid update feed URL' })
  }
}
const updates = updatesBase.superRefine(validateUpdates)
export const updateSettingsSchema = updates
const price = z.number().finite().min(0).max(1e6)
export const cacheSettingsSchema = z.object({
  auto: z.boolean().default(false),
  keepDays: z.number().int().min(1).max(3650).default(7),
  maxBytes: z.number().int().min(1048576).max(1e13).default(5368709120),
  dir: z.string().trim().max(1000).refine(value => value === '' || /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(value)).default(''),
})
export const modelPricesSchema = z.array(z.object({
  model: z.string().trim().min(1).max(120),
  input: price, output: price, cached: price.default(0),
})).max(200).refine(rows => new Set(rows.map(row => row.model.toLowerCase())).size === rows.length)

export const appConfigSchema = z.object({
  cache: cacheSettingsSchema.default({}),
  balance: balance.default({ warnThreshold: 20 }),
  shortcuts: shortcuts.default({ submitDemand: DEFAULT_SUBMIT_SHORTCUT }),
  schemaVersion: z.literal(1),
  appearance: appSettingsSchema,
  notifications: notifications.default({}),
  // M3 允许更宽的数值范围。升级时仅恢复越界项，不重置外观或其它分组。
  runtime: runtime.extend({ agentConcurrency: runtime.shape.agentConcurrency.catch(1) }).default({}),
  timeouts: timeouts.extend({
    planMs: timeouts.shape.planMs.catch(600000),
    executeMs: timeouts.shape.executeMs.catch(3600000),
    verifyMs: timeouts.shape.verifyMs.catch(900000),
  }).default({}),
  onboardingDone: z.boolean().default(false),
  network: network.default({}),
  updates: updates.default({}),
})

export const demandImageInputSchema = z.object({
  name: z.string().optional(),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  dataBase64: z.string().min(1),
})
export const demandInputSchema = z.object({
  projectId: z.string().default(''), agentId: z.string().optional(), requirement: z.string().default(''),
  difficulty: z.enum(DEMAND_DIFFICULTIES).optional(), images: z.array(demandImageInputSchema).max(4).optional(),
})
export const logOptionsSchema = z.object({
  beforeSeq: z.number().int().positive().optional(), limit: z.number().int().positive().optional(),
}).optional()

export const settingsPatchSchema = appSettingsSchema.partial().extend({
  cache: cacheSettingsSchema.partial().optional(),
  balance: balance.partial().optional(),
  shortcuts: shortcuts.partial().optional(),
  notifications: notifications.partial().optional(),
  runtime: runtime.partial().optional(),
  timeouts: timeouts.partial().optional(),
  onboardingDone: z.boolean().optional(),
  network: networkBase.partial().superRefine(validateNetwork).optional(),
  updates: updatesBase.partial().superRefine(validateUpdates).optional(),
})

export const defaultAppConfig = appConfigSchema.parse({
  schemaVersion: 1,
  appearance: { ...DEFAULT_SETTINGS },
  network: { mode: 'system', host: '', port: 7890 },
  updates: { autoCheck: true, feedUrl: '' },
})

export const appNameSchema = z.literal(APP_NAME)

export const automationIdSchema = z.string().trim().min(1)
const text = z.string().trim().min(1)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const scheduleRuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('daily'), time }),
  z.object({ kind: z.literal('weekly'), time,
    weekdays: z.array(z.number().int().min(0).max(6)).nonempty().transform(days => [...new Set(days)]) }),
  z.object({ kind: z.literal('monthly'), time, dayOfMonth: z.number().int().min(1).max(31) }),
  z.object({ kind: z.literal('cron'), cron: text }),
])
const automationBase = z.object({
  id: automationIdSchema.optional(), name: text, projectId: automationIdSchema, agentId: automationIdSchema,
  outputLocale: z.enum(['zh-CN', 'en-US']).optional(),
})
export const scheduledJobInputSchema = automationBase.extend({
  requirement: text, rule: scheduleRuleSchema, outputDir: text, enabled: z.boolean().optional(),
})
export const flowTemplateInputSchema = automationBase.extend({
  description: z.string().optional(), outputDir: z.string().trim().optional(),
  steps: z.array(z.object({
    id: automationIdSchema.optional(), title: text, instruction: text, needConfirm: z.boolean().optional(),
  })).min(1),
})
export const flowRunInputSchema = z.object({ templateId: automationIdSchema, instruction: z.string(), outputDir: text })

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

export const APP_NAME = 'seaofclouds'
export const SCHEMA_VERSION = 1
export const SETTINGS_UPDATED_EVENT = 'settings.updated'
export const SETTINGS_GET_CHANNEL = 'settings:get'
export const SETTINGS_UPDATE_CHANNEL = 'settings:update'

export const DEFAULT_SETTINGS = {
  theme: 'dark',
  fontSize: 'standard',
  language: 'system',
} as const

export type Theme = keyof typeof THEME_VALUES
export const THEME_VALUES = { light: true, dark: true, system: true } as const
export type FontSize = keyof typeof FONT_SIZE_VALUES
export const FONT_SIZE_VALUES = { small: true, standard: true, large: true } as const
export type AppLanguage = 'system' | 'zh-CN' | 'en-US'

export const STATUS_VALUES = ['PENDING', 'PLAN_REVIEW', 'RUNNING', 'AWAITING_ACCEPTANCE', 'SUCCESS', 'FAILED', 'ABORTED'] as const
export type DemandStatus = (typeof STATUS_VALUES)[number]

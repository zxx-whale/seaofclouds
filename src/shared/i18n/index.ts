import {
  messages,
  type AppLanguage,
  type Locale,
  type MessageKey,
  type MessageParams,
} from './types';

export * from './types';

const pluralRulesCache = new Map<Locale, Intl.PluralRules>();
const reportedMissing = new Set<string>();

const PLACEHOLDER_PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

function getPluralRules(locale: Locale): Intl.PluralRules {
  let rules = pluralRulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, rules);
  }
  return rules;
}

function isDevelopment(): boolean {
  const proc = (globalThis as {
    process?: { env?: Record<string, string | undefined>; versions?: { electron?: string } };
  }).process;
  if (proc?.env?.NODE_ENV) return proc.env.NODE_ENV !== 'production';
  // Vite replaces import.meta.env for renderer bundles (sandboxed renderer has no `process`).
  // @ts-ignore TS1343 when this file is type-checked under a CommonJS module target.
  const viteEnv = typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: { DEV?: boolean } }).env
    : undefined;
  if (viteEnv && typeof viteEnv.DEV === 'boolean') return viteEnv.DEV;
  if (proc?.env?.ELECTRON_RENDERER_URL) return true;
  // Electron main without NODE_ENV or dev-server URL is treated as production.
  if (proc?.versions?.electron) return false;
  return true;
}

function lookupRaw(locale: Locale, key: string): string | undefined {
  const table = messages[locale] as unknown as Record<string, string | undefined>;
  const value = table[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function lookupTemplate(
  locale: Locale,
  key: MessageKey,
  count: number | undefined,
): string | undefined {
  if (count !== undefined) {
    const variantKey = `${key}.${getPluralRules(locale).select(count)}`;
    const variant = lookupRaw(locale, variantKey);
    if (variant !== undefined) return variant;
  }
  return lookupRaw(locale, key);
}

function interpolate(
  template: string,
  locale: Locale,
  key: MessageKey,
  params?: MessageParams,
): string {
  return template.replace(PLACEHOLDER_PATTERN, (match, name: string) => {
    if (params && Object.prototype.hasOwnProperty.call(params, name)) {
      const value = params[name];
      if (value !== undefined && value !== null) return String(value);
    }
    if (isDevelopment()) {
      console.error(`[i18n] Missing parameter "${name}" for "${locale}:${key}"`);
    }
    return match;
  });
}

export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const count = params && typeof params.count === 'number' ? params.count : undefined;

  let template = lookupTemplate(locale, key, count);

  if (template === undefined) {
    if (isDevelopment()) {
      console.error(`[i18n] Missing key "${key}" for locale "${locale}"`);
      return `[[missing:${key}]]`;
    }
    if (locale !== 'zh-CN') template = lookupTemplate('zh-CN', key, count);
    if (template === undefined) {
      const marker = `${locale}:${key}`;
      if (!reportedMissing.has(marker)) {
        reportedMissing.add(marker);
        console.error(`[i18n] Missing key "${key}" for locale "${locale}"`);
      }
      return key;
    }
  }

  return interpolate(template, locale, key, params);
}

export function resolveLocale(langs: string[]): Locale {
  for (const lang of langs ?? []) {
    if (typeof lang !== 'string') continue;
    const normalized = lang.trim().toLowerCase();
    if (normalized.startsWith('zh')) return 'zh-CN';
    if (normalized.startsWith('en')) return 'en-US';
  }
  return 'en-US';
}

export function resolveLanguage(setting: AppLanguage, systemLangs: string[]): Locale {
  if (setting === 'zh-CN' || setting === 'en-US') return setting;
  return resolveLocale(systemLangs);
}

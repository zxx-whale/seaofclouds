import zhCN from './locales/zh-CN.json';
import enUS from './locales/en-US.json';

export type Locale = 'zh-CN' | 'en-US';
export type AppLanguage = 'system' | Locale;
export type MessageKey = keyof typeof zhCN;
export type MessageParams = Record<string, string | number>;

// Compile-time guard: en-US must define every key that zh-CN defines.
const enUSMessages: Record<MessageKey, string> = enUS;

export const messages: Record<Locale, Record<MessageKey, string>> = {
  'zh-CN': zhCN as Record<MessageKey, string>,
  'en-US': enUSMessages,
};

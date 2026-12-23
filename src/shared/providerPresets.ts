import type { ProviderPreset } from './types'

export const providerPresets: ProviderPreset[] = [
  { id: 'openai', name: 'OpenAI', kind: 'cloud', protocol: 'openai-compatible' },
  { id: 'deepseek', name: 'DeepSeek', kind: 'cloud', protocol: 'openai-compatible', baseUrl: 'https://api.deepseek.com' },
  { id: 'custom', name: 'Custom', kind: 'custom', protocol: 'openai-compatible' },
]

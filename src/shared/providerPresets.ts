import type { ProviderPreset } from './types'

export const LLM_PROTOCOLS = ['openai-compatible', 'anthropic-messages', 'google-gemini', 'azure-openai'] as const
export type ProviderProtocol = (typeof LLM_PROTOCOLS)[number]

export const providerPresets: ProviderPreset[] = [
  { id: 'deepseek', name: 'DeepSeek', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.deepseek.com/v1', envKey: 'DEEPSEEK_API_KEY' },
  { id: 'dashscope', name: '通义千问', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', envKey: 'DASHSCOPE_API_KEY' },
  { id: 'zhipu', name: '智谱', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4', envKey: 'ZHIPUAI_API_KEY' },
  { id: 'moonshot', name: 'Kimi', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.moonshot.cn/v1', envKey: 'MOONSHOT_API_KEY' },
  { id: 'openai', name: 'OpenAI', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY' },
  { id: 'anthropic', name: 'Anthropic', kind: 'cloud', protocol: 'anthropic-messages', defaultBaseUrl: 'https://api.anthropic.com', envKey: 'ANTHROPIC_API_KEY' },
  { id: 'google', name: 'Google Gemini', kind: 'cloud', protocol: 'google-gemini', defaultBaseUrl: 'https://generativelanguage.googleapis.com', envKey: 'GEMINI_API_KEY' },
  { id: 'xai', name: 'xAI Grok', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.x.ai/v1', envKey: 'XAI_API_KEY' },
  { id: 'mistral', name: 'Mistral', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.mistral.ai/v1', envKey: 'MISTRAL_API_KEY' },
  { id: 'openrouter', name: 'OpenRouter', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://openrouter.ai/api/v1', envKey: 'OPENROUTER_API_KEY' },
  { id: 'azure', name: 'Azure OpenAI', kind: 'cloud', protocol: 'azure-openai', defaultBaseUrl: '', envKey: 'AZURE_OPENAI_API_KEY' },
  { id: 'custom', name: '自定义', kind: 'custom', protocol: '', defaultBaseUrl: '' },
]

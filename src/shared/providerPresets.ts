import type { ProviderPreset } from './types'

export const providerPresets: ProviderPreset[] = [
  { id: 'deepseek', name: 'DeepSeek', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.deepseek.com/v1', envKey: 'DEEPSEEK_API_KEY' },
  { id: 'dashscope', name: '通义千问', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', envKey: 'DASHSCOPE_API_KEY' },
  { id: 'zhipu', name: '智谱', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4', envKey: 'ZHIPUAI_API_KEY' },
  { id: 'moonshot', name: 'Kimi', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.moonshot.cn/v1', envKey: 'MOONSHOT_API_KEY' },
  { id: 'openai', name: 'OpenAI', kind: 'cloud', protocol: 'openai-compatible', defaultBaseUrl: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY' },
  { id: 'custom', name: '自定义', kind: 'custom', protocol: '', defaultBaseUrl: '' },
]

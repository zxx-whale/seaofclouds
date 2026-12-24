import { parseCapabilities, parseVersionLine, type AgentAdapter } from './types'

export const hermesAdapter: AgentAdapter = {
  kind: 'hermes', name: 'Hermes', commands: ['hermes'],
  probeTimeoutMs: 15000,
  // Python 警告可能先输出自身版本，优先读取 Hermes 标识后的版本。
  parseVersion(output) {
    const version = output.match(/Hermes Agent\s+v?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/i)
    const line = output.split(/\r?\n/).find((text) => /^\s*hermes\b/i.test(text))
    if (version) return version[1]
    const bareVersion = output.split(/\r?\n/).find((text) => /^\s*v?\d+\.\d+\.\d+\b/i.test(text))
    return parseVersionLine(line ?? bareVersion ?? '', 'hermes')
  },
  parseCapabilities,
}

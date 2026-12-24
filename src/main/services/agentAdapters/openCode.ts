import { emptyCapabilities, parseCapabilities, parseVersionLine, type AgentAdapter } from './types'

export const openCodeAdapter: AgentAdapter = {
  kind: 'opencode', name: 'OpenCode', commands: ['opencode'],
  parseVersion: (output) => parseVersionLine(output, 'opencode') ?? null,
  parseCapabilities: (help) => help ? parseCapabilities(help) : emptyCapabilities(),
}

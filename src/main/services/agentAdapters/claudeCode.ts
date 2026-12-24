import { emptyCapabilities, parseCapabilities, parseVersionLine, type AgentAdapter } from './types'

export const claudeCodeAdapter: AgentAdapter = {
  kind: 'claude-code', name: 'Claude Code', commands: ['claude'],
  parseVersion: (output) => parseVersionLine(output, 'claude') ?? null,
  parseCapabilities: (help) => help ? parseCapabilities(help) : emptyCapabilities(),
}

import { emptyCapabilities, parseCapabilities, parseVersionLine, type AgentAdapter } from './types'

export const codexAdapter: AgentAdapter = {
  kind: 'codex', name: 'Codex', commands: ['codex'],
  parseVersion: (output) => parseVersionLine(output, 'codex') ?? null,
  parseCapabilities: (help) => help ? parseCapabilities(help) : emptyCapabilities(),
}

import { parseCapabilities, parseVersionLine, type AgentAdapter } from './types'

export const dshAdapter: AgentAdapter = {
  kind: 'dsh', name: 'DeepSeek Harness', commands: ['dsh'],
  parseVersion: (output) => parseVersionLine(output, 'dsh'),
  parseCapabilities,
}

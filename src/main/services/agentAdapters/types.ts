import type { AgentCapabilities } from '../../../shared/types'
import type { AgentKind } from '../../../shared/constants'
export type { AgentKind } from '../../../shared/constants'

export interface AgentProbe {
  kind: AgentKind
  name: string
  executablePath: string
  version: string | null
  capabilities: AgentCapabilities
}

export interface AgentAdapter {
  kind: AgentKind
  name: string
  commands: string[]
  probeTimeoutMs?: number
  parseVersion(output: string): string | null
  parseCapabilities(help: string): AgentCapabilities
}

export const emptyCapabilities = (): AgentCapabilities => ({
  streamingJson: false,
  structuredOutput: false,
  readonlyPlan: false,
  permissionHook: false,
})

export function parseVersionLine(output: string, name: string): string | null {
  const match = output.match(/(?:version\s*)?v?(\d+(?:\.\d+)+(?:[-+][\w.-]+)?)/i)
  return match?.[1] ?? (output.toLowerCase().includes(name.toLowerCase()) ? output.trim().split(/\s+/).pop() ?? null : null)
}

export function parseCapabilities(help: string): AgentCapabilities {
  const text = help.toLowerCase()
  return {
    streamingJson: /stream[- ]json|jsonl|ndjson/.test(text),
    structuredOutput: /structured output|json schema|output[- ]format.*json|--json/.test(text),
    readonlyPlan: /read[- ]only|plan mode|--plan|planning/.test(text),
    permissionHook: /permission hook|permission.*hook|--permission|approval hook/.test(text),
  }
}

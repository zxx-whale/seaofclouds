import type { AgentDto } from './types'

export const AGENT_ROLES = ['decide', 'deploy', 'execute', 'verify'] as const
export type AgentRole = (typeof AGENT_ROLES)[number]

export function defaultRoles(kind: string): AgentRole[] {
  if (kind === 'claude-code') return ['decide']
  if (kind === 'hermes') return ['deploy', 'verify']
  return ['execute']
}

export function hasRole(agent: Pick<AgentDto, 'roles'>, role: AgentRole): boolean {
  return agent.roles.includes(role)
}

function preferred(a: AgentDto, b: AgentDto) {
  return Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt)
}

export function pickPlanner(agents: AgentDto[], executorId: string): AgentDto | null {
  const eligible = agents.filter(a => a.enabled && hasRole(a, 'decide'))
  return eligible.find(a => a.id === executorId) ?? eligible.sort(preferred)[0] ?? null
}

export function pickVerifier(agents: AgentDto[], excludeIds: string[]): AgentDto | null {
  return agents.filter(a => a.enabled && hasRole(a, 'verify') && !excludeIds.includes(a.id))
    .sort(preferred)[0] ?? null
}

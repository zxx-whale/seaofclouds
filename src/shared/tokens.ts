export const DEMAND_DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export type DemandDifficulty = (typeof DEMAND_DIFFICULTIES)[number]

const base = { easy: 6000, medium: 20000, hard: 60000 }

export function estimateTokens(difficulty: DemandDifficulty, requirement: string): number {
  return Math.ceil((base[difficulty] + Array.from(requirement.trim()).length * 2) / 1000) * 1000
}

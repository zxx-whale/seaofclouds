import { z } from 'zod'
import type { PlanAcceptanceItem } from '../../shared/types'
import { firstObject } from './planParser'

const verdict = z.enum(['PASS', 'FAIL'])
const reportSchema = z.object({
  overall: verdict, raw_text: z.string().optional(),
  items: z.array(z.object({
    criterionId: z.string().min(1), result: verdict, evidence: z.string().trim().min(1),
  })).min(1),
})

/** 按方案 ID 对齐证据，防止重复、漏项或失败项被总体通过掩盖。 */
export function parseReport(raw: string, criteria?: PlanAcceptanceItem[]) {
  const { overall, items, raw_text } = reportSchema.parse(firstObject(raw))
  const index = new Map(items.map(item => [item.criterionId, item]))
  if (index.size !== items.length || (criteria && (criteria.length !== items.length || criteria.some(c => !index.has(c.id))))) {
    throw new Error('CRITERIA_MISMATCH')
  }
  if ((overall === 'PASS') !== items.every(item => item.result === 'PASS')) throw new Error('RESULT_MISMATCH')
  return { overall, items: criteria?.map(c => index.get(c.id)!) ?? items, rawText: raw_text ?? raw }
}

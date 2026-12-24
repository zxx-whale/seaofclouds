import { Cron } from 'croner'
import { scheduleRuleSchema } from '../../../shared/schemas'
import type { ScheduleRule } from '../../../shared/types'
import { AutomationError } from './docRunner'

function parseCron(expression: string) {
  const fields = expression.trim().split(/\s+/)
  // Croner 还接受单次时间、秒、年份和扩展修饰符，M5 仅接收标准五段。
  if (fields.length !== 5 || fields.some((field, i) => {
    const numeric = i === 3 ? field.replace(/jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/gi, '1')
      : i === 4 ? field.replace(/sun|mon|tue|wed|thu|fri|sat/gi, '1') : field
    return !/^[\d*/,-]+$/.test(numeric)
  })) throw new AutomationError('automation.invalidRule')
  try { return new Cron(fields.join(' '), { mode: '5-part' }) }
  catch { throw new AutomationError('automation.invalidRule') }
}

export function cronExprForRule(input: ScheduleRule): string {
  const parsed = scheduleRuleSchema.safeParse(input)
  if (!parsed.success) throw new AutomationError('automation.invalidRule')
  const rule = parsed.data
  if (rule.kind === 'cron') {
    const expression = rule.cron.replace(/\s+/g, ' ')
    parseCron(expression)
    return expression
  }
  const [hour, minute] = rule.time.split(':').map(Number)
  const day = rule.kind === 'monthly' ? rule.dayOfMonth : '*'
  const weekdays = rule.kind === 'weekly' ? rule.weekdays.join(',') : '*'
  return [minute, hour, day, '*', weekdays].join(' ')
}

export function nextRunAfter(cronExpr: string, from: Date): string | null {
  return parseCron(cronExpr).nextRun(from)?.toISOString() ?? null
}

import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { modelPricesSchema } from '../../shared/schemas'
import type { ModelPriceDto, UsagePointDto, UsageSeriesDto, UsageSummaryDto } from '../../shared/types'
import type { CliResult } from './agentAdapters/demandCli'

type UsageRow = { model: string; input: number; output: number; cached: number; recorded_at: string }

/** 需求与自动化共用同一条写入路径，自动化没有关联的需求和尝试。 */
export function insertUsage(db: Database.Database, agentId: string, usage: CliResult['usage'],
  demandId: string | null = null, attemptId: string | null = null) {
  if (!usage) return
  const { model, input, output, cached } = usage
  db.prepare(`INSERT INTO usage_records(id,demand_id,attempt_id,agent_id,model,input_tokens,output_tokens,cached_tokens,recorded_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(), demandId, attemptId, agentId, model, input, output, cached, new Date().toISOString())
}

function localDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** cached 单独计价，不能再次计入总 token 数。 */
function accumulate(target: Omit<UsagePointDto, 'date'>, row: Pick<UsageRow, 'input' | 'output' | 'cached'>) {
  target.input += row.input
  target.output += row.output
  target.cached += row.cached
  target.total += row.input + row.output
}

export class UsageService {
  constructor(private readonly db: Database.Database, private readonly config: { dataDir: string; now?: () => Date }) {}

  summary(days: unknown): UsageSummaryDto {
    if (days !== 1 && days !== 3 && days !== 7 && days !== 30) {
      throw Object.assign(new Error('usage.invalidInput'), { code: 'usage.invalidInput' })
    }
    const now = this.config.now?.() ?? new Date()
    // 按本地日历推进，夏令时切换日可能不足或超过 24 小时。
    const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    const dates = Array.from({ length: days }, (_, i) => localDate(midnight(i + 1 - days)))
    const indices = new Map(dates.map((date, i) => [date, i]))
    const zero = { input: 0, output: 0, cached: 0, total: 0 }
    const byModel = new Map<string, UsageSeriesDto>()
    // shortcut: 只取最多 30 天的明细，记录量明显增长时再改为 SQL 预聚合。
    const rows = this.db.prepare<[string, string], UsageRow>(`SELECT model, input_tokens input, output_tokens output,
      cached_tokens cached, recorded_at FROM usage_records WHERE recorded_at >= ? AND recorded_at < ?`)
      .all(midnight(1 - days).toISOString(), midnight(1).toISOString())
    for (const row of rows) {
      const index = indices.get(localDate(new Date(row.recorded_at)))
      if (index === undefined) continue
      const model = row.model.trim() || 'unknown'
      let item = byModel.get(model)
      if (!item) {
        item = { model, points: dates.map(date => ({ date, ...zero })), ...zero, cost: null }
        byModel.set(model, item)
      }
      accumulate(item.points[index], row)
      accumulate(item, row)
    }

    const series = [...byModel.values()].sort((a, b) => b.total - a.total || a.model.localeCompare(b.model))
    const summary: UsageSummaryDto = {
      days, from: dates[0], to: dates[days - 1], dates, series, ...zero,
      cost: null, unpricedModels: [], hasData: series.length > 0,
    }
    const prices = new Map(this.getModelPrices().map(price => [price.model, price]))
    for (const item of series) {
      accumulate(summary, item)
      const price = prices.get(item.model)
      if (!price) {
        summary.unpricedModels.push(item.model)
        continue
      }
      item.cost = (item.input * price.input + item.output * price.output + item.cached * price.cached) / 1e6
      summary.cost = (summary.cost ?? 0) + item.cost
    }
    return summary
  }

  /** 路径只由主进程指定，拒绝经目录联接或符号链接读写其他文件。 */
  private pricesPath() {
    const dir = join(this.config.dataDir, 'config')
    const path = join(dir, 'models.json')
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink() ||
        lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Invalid model prices path')
    return path
  }

  getModelPrices(): ModelPriceDto[] {
    try {
      return modelPricesSchema.parse(JSON.parse(readFileSync(this.pricesPath(), 'utf8')))
    } catch { return [] }
  }

  saveModelPrices(input: unknown): ModelPriceDto[] {
    const parsed = modelPricesSchema.safeParse(input)
    if (!parsed.success) throw Object.assign(new Error('usage.invalidPrices'), { code: 'usage.invalidPrices' })
    const file = this.pricesPath()
    mkdirSync(join(this.config.dataDir, 'config'), { recursive: true })
    // 同目录写完再替换，避免写入中断破坏原单价或覆盖硬链接指向的文件。
    const temp = file + '.' + randomUUID()
    writeFileSync(temp, JSON.stringify(parsed.data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    try { renameSync(temp, file) } catch (error) { unlinkSync(temp); throw error }
    return parsed.data
  }
}

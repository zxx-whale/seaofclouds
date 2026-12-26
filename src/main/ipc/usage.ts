import type Database from 'better-sqlite3'
import { ipcMain } from 'electron'
import { balanceUsageInputSchema } from '../../shared/schemas'
import { M6_CHANNELS } from '../../shared/constants'
import type { ApiResult } from '../../shared/types'
import { getDataDir } from '../db'
import { errorCode, fail, ok } from '../services/apiResult'
import { BalanceService } from '../services/balanceService'
import { UsageService } from '../services/usageService'

export function registerUsageIpc(db: Database.Database): void {
  const usage = new UsageService(db, { dataDir: getDataDir() })
  const balance = new BalanceService(db)
  const handle = <T>(work: () => T): ApiResult<T> => {
    try { return ok(work()) } catch (error) {
      const code = errorCode(error)
      return fail(code === 'usage.invalidInput' ? code : 'unknown')
    }
  }
  ipcMain.handle(M6_CHANNELS.usageSummary, (_event, days: unknown) => handle(() => usage.summary(days)))
  ipcMain.handle(M6_CHANNELS.balanceUsage, async (_event, input: unknown) => {
    const parsed = balanceUsageInputSchema.safeParse(input)
    if (!parsed.success) return fail('usage.invalidInput')
    try { return ok(await balance.usage(parsed.data.providerId, parsed.data.days)) }
    catch { return fail('balance.queryFailed') }
  })
  ipcMain.handle(M6_CHANNELS.balanceQuery, async () => {
    try {
      const result = await balance.queryAll()
      return result.error ? fail(result.error) : ok(result)
    } catch { return fail('balance.queryFailed') }
  })
}

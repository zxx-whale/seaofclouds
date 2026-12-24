import type Database from 'better-sqlite3'
import { ipcMain } from 'electron'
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
      return fail(code === 'usage.invalidInput' || code === 'usage.invalidPrices' ? code : 'unknown')
    }
  }
  ipcMain.handle(M6_CHANNELS.usageSummary, (_event, days: unknown) => handle(() => usage.summary(days)))
  ipcMain.handle(M6_CHANNELS.modelPricesGet, () => handle(() => usage.getModelPrices()))
  ipcMain.handle(M6_CHANNELS.modelPricesSave, (_event, prices: unknown) => handle(() => usage.saveModelPrices(prices)))
  ipcMain.handle(M6_CHANNELS.balanceQuery, async () => {
    try {
      const result = await balance.queryAll()
      return result.error ? fail(result.error) : ok(result)
    } catch { return fail('balance.queryFailed') }
  })
}

import { ipcMain } from 'electron'
import { z } from 'zod'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { envKeysSchema, providerTestInputSchema } from '../../shared/schemas'
import type { ApiResult } from '../../shared/types'
import { errorCode, fail, ok } from '../services/apiResult'
import { ProviderService } from '../services/providerService'

export function registerProvidersIpc(db: Database.Database): void {
  const service = new ProviderService(db)
  const handle = async <T>(work: () => Promise<T> | T): Promise<ApiResult<T>> => {
    try { return ok(await work()) } catch (error) {
      // 仅转发经服务层脱敏的请求错误，校验器和底层异常可能包含原始入参。
      const code = errorCode(error)
      if (code === 'provider.fetchModelsFailed' && error instanceof Error) return fail(code, error.message)
      if (code === 'provider.notFound' || code === 'secret.unavailable') return fail(code)
      return fail('unknown')
    }
  }
  ipcMain.handle(M2_IPC_CHANNELS.providersEnvAvailable, (_event, keys: unknown) => handle(() =>
    service.envAvailable(envKeysSchema.parse(keys))))
  ipcMain.handle(M2_IPC_CHANNELS.providersList, () => handle(() => service.list()))
  ipcMain.handle(M2_IPC_CHANNELS.providersSave, (_event, input: unknown) => handle(() => service.save(input)))
  ipcMain.handle(M2_IPC_CHANNELS.providersSetEnabled, (_event, id: unknown, enabled: unknown) => handle(() =>
    service.setEnabled(z.string().min(1).parse(id), z.boolean().parse(enabled))))
  ipcMain.handle(M2_IPC_CHANNELS.providersRemove, (_event, id: unknown) => handle(() => service.remove(String(id))))
  ipcMain.handle(M2_IPC_CHANNELS.providersTest, (_event, input: unknown) => handle(() => service.test(providerTestInputSchema.parse(input))))
  ipcMain.handle(M2_IPC_CHANNELS.providersFetchModels, (_event, input: unknown) => handle(() => service.fetchModels(providerTestInputSchema.parse(input))))
}

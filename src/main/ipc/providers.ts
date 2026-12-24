import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { providerInputSchema, providerTestInputSchema } from '../../shared/schemas'
import type { ApiResult } from '../../shared/types'
import { errorCode, fail, ok } from '../services/apiResult'
import { ProviderService } from '../services/providerService'

export function registerProvidersIpc(db: Database.Database): void {
  const service = new ProviderService(db)
  const handle = async <T>(work: () => Promise<T> | T): Promise<ApiResult<T>> => { try { return ok(await work()) } catch (error) { return fail(errorCode(error, 'unknown'), error instanceof Error ? error.message : undefined) } }
  ipcMain.handle(M2_IPC_CHANNELS.providersList, () => handle(() => service.list()))
  ipcMain.handle(M2_IPC_CHANNELS.providersSave, (_event, input: unknown) => handle(() => service.save(providerInputSchema.parse(input))))
  ipcMain.handle(M2_IPC_CHANNELS.providersRemove, (_event, id: unknown) => handle(() => service.remove(String(id))))
  ipcMain.handle(M2_IPC_CHANNELS.providersTest, (_event, input: unknown) => handle(() => service.test(providerTestInputSchema.parse(input))))
  ipcMain.handle(M2_IPC_CHANNELS.providersFetchModels, (_event, input: unknown) => handle(() => service.fetchModels(providerTestInputSchema.parse(input))))
}

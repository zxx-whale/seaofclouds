import { ipcMain } from 'electron'
import { z } from 'zod'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { agentPermissionsSchema } from '../../shared/schemas'
import type { ApiResult } from '../../shared/types'
import { errorCode, fail, ok } from '../services/apiResult'
import { AgentRegistry } from '../services/agentRegistry'

export function registerAgentsIpc(db: Database.Database): void {
  const service = new AgentRegistry(db)
  const handle = async <T>(work: () => Promise<T> | T): Promise<ApiResult<T>> => {
    try { return ok(await work()) } catch (error) {
      if (error instanceof z.ZodError) return fail('unknown')
      return fail(errorCode(error), error instanceof Error ? error.message : undefined)
    }
  }
  ipcMain.handle(M2_IPC_CHANNELS.agentsList, () => handle(() => service.list()))
  ipcMain.handle(M2_IPC_CHANNELS.agentsCheck, () => handle(() => service.checkAll()))
  ipcMain.handle(M2_IPC_CHANNELS.agentsDetect, () => handle(() => service.detect()))
  ipcMain.handle(M2_IPC_CHANNELS.agentsAddManual, (_event, path: unknown) => handle(() => service.addManual(typeof path === 'string' ? path : '')))
  ipcMain.handle(M2_IPC_CHANNELS.agentsTest, (_event, id: unknown) => handle(() => service.test(String(id))))
  ipcMain.handle(M2_IPC_CHANNELS.agentsSetEnabled, (_event, id: unknown, enabled: unknown) => handle(() => service.setEnabled(String(id), Boolean(enabled))))
  ipcMain.handle(M2_IPC_CHANNELS.agentsSetPermissions, (_event, id: unknown, permissions: unknown) => handle(() =>
    service.setPermissions(z.string().min(1).parse(id), agentPermissionsSchema.parse(permissions))))
  ipcMain.handle(M2_IPC_CHANNELS.agentsSetRoles, (_event, id: unknown, roles: unknown) => handle(() =>
    service.setRoles(z.string().min(1).parse(id), roles)))
  ipcMain.handle(M2_IPC_CHANNELS.agentsSetDefault, (_event, id: unknown) => handle(() => service.setDefault(String(id))))
  ipcMain.handle(M2_IPC_CHANNELS.agentsRemove, (_event, id: unknown) => handle(() => service.remove(String(id))))
}

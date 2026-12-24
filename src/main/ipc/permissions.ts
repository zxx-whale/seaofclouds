import { ipcMain } from 'electron'
import { M3_CHANNELS } from '../../shared/constants'
import { fail, ok } from '../services/apiResult'
import type { PermissionBroker } from '../services/permissionBroker'

export function registerPermissionsIpc(broker: PermissionBroker) {
  ipcMain.handle(M3_CHANNELS.respond, (_event, id: unknown, allowed: unknown) => {
    if (typeof id !== 'string' || typeof allowed !== 'boolean') return fail('permission.notFound')
    try { return ok(broker.respond(id, allowed)) }
    catch { return fail('permission.notFound') }
  })
}

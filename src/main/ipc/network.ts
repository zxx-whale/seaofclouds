import { ipcMain, session } from 'electron'
import { M7B_CHANNELS } from '../../shared/constants'
import type { ApiResult } from '../../shared/types'
import { fail, ok } from '../services/apiResult'
import { isHttpUrl } from '../services/proxyService'

export function registerNetworkIpc(): void {
  ipcMain.handle(M7B_CHANNELS.networkResolveProxy, async (_event, value: unknown): Promise<ApiResult<{ proxy: string }>> => {
    if (typeof value !== 'string' || !isHttpUrl(value)) return fail('network.invalidProxy')
    try { return ok({ proxy: await session.defaultSession.resolveProxy(value) }) }
    catch { return fail('network.invalidProxy') }
  })
}


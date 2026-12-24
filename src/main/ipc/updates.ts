import { ipcMain } from 'electron'
import { M7B_CHANNELS } from '../../shared/constants'
import type { ApiResult, UpdateStateDto } from '../../shared/types'
import { errorCode, fail, ok } from '../services/apiResult'
import { UpdaterService } from '../services/updater'

export function registerUpdatesIpc(updater: UpdaterService): void {
  const invoke = async <T>(work: () => Promise<T> | T): Promise<ApiResult<T>> => {
    try { return ok(await work()) }
    catch (error) {
      const code = errorCode(error)
      return fail(code === 'update.checkFailed' || code === 'update.downloadFailed' || code === 'update.installFailed' ? code : 'unknown')
    }
  }
  ipcMain.handle(M7B_CHANNELS.updateGetState, (): ApiResult<UpdateStateDto> => ok(updater.getState()))
  ipcMain.handle(M7B_CHANNELS.updateCheck, (): Promise<ApiResult<UpdateStateDto>> => invoke(() => updater.check(true)))
  ipcMain.handle(M7B_CHANNELS.updateDownload, (): Promise<ApiResult<UpdateStateDto>> => invoke(() => updater.download()))
  ipcMain.handle(M7B_CHANNELS.updateInstall, (): Promise<ApiResult<{ ok: true }>> => invoke(() => updater.install()))
}


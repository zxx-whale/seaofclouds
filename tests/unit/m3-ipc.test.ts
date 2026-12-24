import { describe, expect, it, vi } from 'vitest'
import { contextBridge, ipcMain, ipcRenderer } from 'electron'
import type Database from 'better-sqlite3'
import type { SeaOfCloudsApi } from '../../src/preload/api'
import { registerDemandsIpc } from '../../src/main/ipc/demands'
import { M3_CHANNELS, M3_EVENTS } from '../../src/shared/constants'

vi.mock('electron', () => ({
  app: { isReady: () => false, getAppPath: () => process.cwd(), isPackaged: false },
  nativeTheme: {}, webContents: { getAllWebContents: () => [] },
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
}))

describe('M3 preload', () => {
  it('仅公开约定通道，错误统一返回 ApiResult，不将校验异常传给页面', async () => {
    const service = registerDemandsIpc({} as Database.Database)
    const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
    expect(Array.from(handlers.keys()).sort()).toEqual(Object.values(M3_CHANNELS).sort())
    vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) =>
      handlers.get(channel)!({} as Electron.IpcMainInvokeEvent, ...args))
    await import('../../src/preload/index')
    const api = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi
    expect(await api.demands.create({ projectId: '', requirement: 'input' })).toEqual({ ok: false, error: { code: 'demand.projectRequired' } })
    expect(await api.demands.create({ projectId: 'p', requirement: ' ' })).toEqual({ ok: false, error: { code: 'demand.requirementRequired' } })
    expect(await api.permissions.respond('missing', true)).toEqual({ ok: false, error: { code: 'permission.notFound' } })
    expect(await ipcRenderer.invoke('permissions:respond', 'test', 'false')).toEqual({ ok: false, error: { code: 'permission.notFound' } })
    expect(await api.demands.getLogs('bad', { limit: -1 })).toEqual({ ok: false, error: { code: 'unknown' } })
    for (const [subscribe, channel] of [
      [api.onDemandUpdated, M3_EVENTS.updated], [api.onDemandLog, M3_EVENTS.log], [api.onPermissionRequested, M3_EVENTS.permission],
    ] as const) {
      const callback = vi.fn()
      const off = subscribe(callback)
      const [name, listener] = vi.mocked(ipcRenderer.on).mock.calls.at(-1)!
      expect(name).toBe(channel)
      listener({} as Electron.IpcRendererEvent, { id: 'p' })
      expect(callback).toHaveBeenCalledWith({ id: 'p' })
      off()
      expect(ipcRenderer.removeListener).toHaveBeenCalledWith(channel, listener)
    }
    await service.shutdown()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class TinyEmitter {
    private listeners = new Map<string, Array<(...args: any[]) => void>>()
    on(event: string, listener: (...args: any[]) => void) { this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]); return this }
    emit(event: string, ...args: any[]) { for (const listener of this.listeners.get(event) ?? []) listener(...args); return true }
    removeAllListeners() { this.listeners.clear() }
  }
  const autoUpdater = Object.assign(new TinyEmitter(), {
    logger: null as unknown,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(async () => null),
    downloadUpdate: vi.fn(async () => []),
    quitAndInstall: vi.fn(),
  })
  const sessionImpl = {
    setProxy: vi.fn(async () => undefined),
    closeAllConnections: vi.fn(async () => undefined),
    resolveProxy: vi.fn(async () => 'DIRECT'),
  }
  return { autoUpdater, sessionImpl }
})

vi.mock('electron-updater', () => ({ autoUpdater: mocks.autoUpdater }))
vi.mock('electron', () => ({
  net: { fetch: undefined },
  session: { defaultSession: mocks.sessionImpl },
  app: { getVersion: () => '1.2.3', isPackaged: false },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
  contextBridge: { exposeInMainWorld: vi.fn() },
  nativeTheme: { shouldUseDarkColors: false },
  webContents: { getAllWebContents: () => [] },
}))

import { defaultAppConfig, settingsPatchSchema } from '../../src/shared/schemas'
import { applyProxy, proxyConfigFor } from '../../src/main/services/proxyService'
import { UpdaterService } from '../../src/main/services/updater'

afterEach(() => {
  mocks.autoUpdater.removeAllListeners()
  vi.clearAllMocks()
  mocks.autoUpdater.checkForUpdates.mockResolvedValue(null)
  mocks.autoUpdater.downloadUpdate.mockResolvedValue([])
})

describe('M7b 设置与代理', () => {
  it('提供网络和更新默认值，并校验非法输入', () => {
    expect(defaultAppConfig.network).toEqual({ mode: 'system', host: '', port: 7890 })
    expect(defaultAppConfig.updates).toEqual({ autoCheck: true, feedUrl: '' })
    expect(settingsPatchSchema.parse({ network: { mode: 'custom', host: ' 127.0.0.1 ', port: 7890 } }).network).toEqual({ mode: 'custom', host: '127.0.0.1', port: 7890 })
    expect(() => settingsPatchSchema.parse({ network: { mode: 'custom', host: 'https://bad', port: 7890 } })).toThrow()
    expect(() => settingsPatchSchema.parse({ network: { mode: 'custom', host: 'proxy', port: 0 } })).toThrow()
    expect(() => settingsPatchSchema.parse({ updates: { feedUrl: 'https://user:pass@example.com/feed' } })).toThrow()
    expect(settingsPatchSchema.parse({ updates: { feedUrl: ' https://example.com/feed ' } }).updates?.feedUrl).toBe('https://example.com/feed')
  })

  it('生成代理规则并应用到会话', async () => {
    expect(proxyConfigFor({ mode: 'system', host: '', port: 7890 })).toEqual({ mode: 'system' })
    expect(proxyConfigFor({ mode: 'custom', host: 'proxy.example', port: 7890 })).toEqual({ proxyRules: 'http=proxy.example:7890;https=proxy.example:7890' })
    expect(proxyConfigFor({ mode: 'custom', host: '2001:db8::1', port: 7890 })).toEqual({ proxyRules: 'http=[2001:db8::1]:7890;https=[2001:db8::1]:7890' })
    await applyProxy({ mode: 'custom', host: 'proxy.example', port: 8080 }, mocks.sessionImpl)
    expect(mocks.sessionImpl.setProxy).toHaveBeenCalledWith({ proxyRules: 'http=proxy.example:8080;https=proxy.example:8080' })
    expect(mocks.sessionImpl.closeAllConnections).toHaveBeenCalled()
  })
})

describe('M7b updater 状态机', () => {
  const make = (packaged = true, feedUrl = 'https://updates.example.com/seaofclouds') => {
    const states: unknown[] = []
    const service = new UpdaterService({
      isPackaged: () => packaged,
      currentVersion: () => '1.2.3',
      getUpdates: () => ({ autoCheck: true, feedUrl }),
      broadcast: state => states.push(state),
    })
    return { service, states }
  }

  it('开发环境返回 dev、非法 feed 返回 invalid-feed，打包版空 feedUrl 交给 app-update.yml', async () => {
    expect((await make(false).service.check()).reason).toBe('dev')
    expect((await make(true, 'file:///tmp/feed').service.check()).reason).toBe('invalid-feed')
    expect(mocks.autoUpdater.checkForUpdates).not.toHaveBeenCalled()
    // 打包版 feedUrl 为空：不调用 setFeedURL，交给 electron-builder 生成的 app-update.yml，仍允许检查更新。
    expect((await make(true, '').service.check()).reason).toBeUndefined()
    expect(mocks.autoUpdater.setFeedURL).not.toHaveBeenCalled()
    expect(mocks.autoUpdater.checkForUpdates).toHaveBeenCalled()
    // 非空且合法的 feed 仍走手动覆盖并调用 setFeedURL。
    expect((await make(true, 'https://updates.example.com/feed').service.check()).status).not.toBe('disabled')
    expect(mocks.autoUpdater.setFeedURL).toHaveBeenCalled()
  })

  it('覆盖检查、可用、下载、完成、安装和并发检查', async () => {
    const { service } = make()
    let resolveCheck: (() => void) | undefined
    mocks.autoUpdater.checkForUpdates.mockImplementationOnce(() => new Promise(resolve => { resolveCheck = () => resolve(null) }))
    const checking = service.check()
    expect(service.getState().status).toBe('checking')
    expect((await service.check()).status).toBe('checking')
    mocks.autoUpdater.emit('update-available', { version: '1.3.0', releaseNotes: [{ note: '修复' }] })
    resolveCheck?.()
    expect((await checking).status).toBe('available')
    expect(service.getState()).toMatchObject({ version: '1.3.0', releaseNotes: '修复' })
    const downloading = service.download()
    mocks.autoUpdater.emit('download-progress', { percent: 42.4 })
    expect(service.getState()).toMatchObject({ status: 'downloading', percent: 42 })
    mocks.autoUpdater.emit('update-downloaded', { version: '1.3.0', releaseNotes: '修复' })
    await downloading
    expect(service.getState().status).toBe('downloaded')
    expect(await service.install()).toEqual({ ok: true })
    expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalled()
  })

  it('错误脱敏并执行状态守卫', async () => {
    const { service } = make()
    await expect(service.download()).rejects.toMatchObject({ code: 'update.downloadFailed' })
    await expect(service.install()).rejects.toMatchObject({ code: 'update.installFailed' })
    mocks.autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('Bearer super-secret-value'))
    await expect(service.check()).rejects.toMatchObject({ code: 'update.checkFailed' })
    expect(service.getState().error).not.toContain('super-secret-value')
    mocks.autoUpdater.emit('error', new Error('token=super-secret-value'))
    expect(service.getState().error).not.toContain('super-secret-value')
  })
})


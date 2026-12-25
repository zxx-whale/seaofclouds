import * as updaterModule from 'electron-updater'
import type { UpdateInfo, ProgressInfo } from 'electron-updater'
import type { AppErrorCode, UpdateSettings, UpdateStateDto } from '../../shared/types'
import { redact } from './demandLog'

let updaterPkg: typeof updaterModule
try { updaterPkg = (updaterModule as unknown as { default?: typeof updaterModule }).default ?? updaterModule }
catch { updaterPkg = updaterModule }
const autoUpdater = updaterPkg.autoUpdater

export function validFeedUrl(value: string): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
  } catch { return false }
}

class UpdateOperationError extends Error {
  constructor(readonly code: Extract<AppErrorCode, 'update.checkFailed' | 'update.downloadFailed' | 'update.installFailed'>, message: string) {
    super(message)
    this.name = 'UpdateOperationError'
  }
}

function notesToString(value: unknown): string | undefined {
  if (typeof value === 'string') return value.slice(0, 2000)
  if (Array.isArray(value)) return value.map(item => typeof item === 'string' ? item : item && typeof item === 'object' && 'note' in item ? String(item.note) : String(item)).join('\n').slice(0, 2000)
  return value == null ? undefined : String(value).slice(0, 2000)
}

export class UpdaterService {
  private state: UpdateStateDto
  private listenersRegistered = false

  constructor(private readonly config: {
    isPackaged: () => boolean
    currentVersion: () => string
    getUpdates: () => UpdateSettings
    broadcast: (state: UpdateStateDto) => void
  }) {
    this.state = { status: 'idle', currentVersion: config.currentVersion() }
    this.registerListeners()
  }

  getState(): UpdateStateDto { return { ...this.state } }

  private setState(patch: Partial<UpdateStateDto>): UpdateStateDto {
    this.state = { ...this.state, ...patch, currentVersion: this.config.currentVersion() }
    this.config.broadcast(this.getState())
    return this.getState()
  }

  private registerListeners(): void {
    if (this.listenersRegistered) return
    this.listenersRegistered = true
    autoUpdater.logger = null
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.on('checking-for-update', () => this.setState({ status: 'checking', error: undefined, reason: undefined }))
    autoUpdater.on('update-available', (info: UpdateInfo) => this.setState({
      status: 'available', version: info.version, releaseNotes: notesToString(info.releaseNotes), percent: undefined, error: undefined, reason: undefined,
    }))
    autoUpdater.on('update-not-available', () => this.setState({ status: 'not-available', version: undefined, releaseNotes: undefined, percent: undefined, error: undefined, reason: undefined }))
    autoUpdater.on('download-progress', (info: ProgressInfo) => this.setState({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(info.percent))), error: undefined, reason: undefined }))
    autoUpdater.on('update-downloaded', (info: UpdateInfo) => this.setState({ status: 'downloaded', version: info.version, releaseNotes: notesToString(info.releaseNotes), percent: 100, error: undefined, reason: undefined }))
    autoUpdater.on('error', (error: Error) => this.setState({ status: 'error', error: redact(error instanceof Error ? error.message : String(error)).slice(0, 200), reason: undefined }))
  }

  private disabled(reason: 'dev' | 'invalid-feed'): UpdateStateDto {
    return this.setState({ status: 'disabled', reason, error: undefined, version: undefined, releaseNotes: undefined, percent: undefined })
  }

  private settings(): UpdateSettings {
    const settings = this.config.getUpdates()
    return { autoCheck: Boolean(settings.autoCheck), feedUrl: String(settings.feedUrl ?? '').trim() }
  }

  private configure(): 'ok' | 'dev' | 'invalid-feed' {
    if (!this.config.isPackaged()) return 'dev'
    const feedUrl = this.settings().feedUrl
    // 打包版无自定义 feed 时交给 electron-updater 读取 electron-builder.yml 生成的 app-update.yml。
    if (!feedUrl) return 'ok'
    if (!validFeedUrl(feedUrl)) return 'invalid-feed'
    autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl })
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    return 'ok'
  }

  async start(): Promise<UpdateStateDto> {
    const settings = this.settings()
    const result = this.configure()
    if (result !== 'ok') return this.disabled(result)
    if (!settings.autoCheck) return this.getState()
    try { await this.check(false) }
    catch { /* 启动静默检查不向调用方抛出 */ }
    return this.getState()
  }

  async check(manual = true): Promise<UpdateStateDto> {
    if (this.state.status === 'checking' || this.state.status === 'downloading') return this.getState()
    const result = this.configure()
    if (result !== 'ok') return this.disabled(result)
    this.setState({ status: 'checking', error: undefined, reason: undefined })
    try {
      await autoUpdater.checkForUpdates()
      return this.getState()
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : String(error)).slice(0, 200)
      this.setState({ status: 'error', error: message })
      if (manual) throw new UpdateOperationError('update.checkFailed', message)
      return this.getState()
    }
  }

  async download(): Promise<UpdateStateDto> {
    if (this.state.status !== 'available') throw new UpdateOperationError('update.downloadFailed', 'Invalid update state')
    try {
      await autoUpdater.downloadUpdate()
      return this.getState()
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : String(error)).slice(0, 200)
      this.setState({ status: 'error', error: message })
      throw new UpdateOperationError('update.downloadFailed', message)
    }
  }

  async install(): Promise<{ ok: true }> {
    if (this.state.status !== 'downloaded') throw new UpdateOperationError('update.installFailed', 'Invalid update state')
    try {
      autoUpdater.quitAndInstall()
      return { ok: true }
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : String(error)).slice(0, 200)
      this.setState({ status: 'error', error: message })
      throw new UpdateOperationError('update.installFailed', message)
    }
  }
}

export { UpdateOperationError }


import { app, BrowserWindow, type Event } from 'electron'
import { join } from 'node:path'
import { translate } from '../shared/i18n'
import { i18nService } from './services/i18nService'
import { settingsService } from './services/settingsService'
import { PALETTE_WINDOW_COLORS } from '../shared/palette'

let mainWindow: BrowserWindow | null = null
const readers = new Set<BrowserWindow>()
let quitting = false

const webPreferences = {
  preload: join(__dirname, '..', 'preload', 'index.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
}

/** 每次打开都拥有独立的 WebContents、导航历史和页内查找会话。 */
export function createReaderWindow(docId: string, sectionId?: string): BrowserWindow {
  const reader = new BrowserWindow({
    width: 1080,
    height: 820,
    autoHideMenuBar: true,
    icon: join(app.getAppPath(), 'assets', 'branding', 'icon.png'),
    webPreferences,
  })
  readers.add(reader)
  reader.once('closed', () => readers.delete(reader))
  reader.removeMenu()
  // Markdown 外链只能经校验后的 IPC 交给浏览器，不允许导航带 preload 的窗口。
  reader.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  reader.webContents.on('will-navigate', event => event.preventDefault())
  const params = new URLSearchParams({ doc: docId })
  if (sectionId) params.set('section', sectionId)
  const hash = '/reader?' + params.toString()
  const rendererUrl = process.env.ELECTRON_RENDERER_URL
  if (rendererUrl) void reader.loadURL(rendererUrl + '#' + hash)
  else void reader.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  return reader
}

export function setQuitting(value: boolean): void {
  quitting = value
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function applyWindowTheme(theme: 'light' | 'dark'): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  // 每次重读配色，设置更新与系统主题更新都能同步到原生窗口区域。
  const { canvas, ink } = PALETTE_WINDOW_COLORS[settingsService.get().palette][theme]
  mainWindow.setBackgroundColor(canvas)
  mainWindow.setTitleBarOverlay({ color: canvas, symbolColor: ink, height: 40 })
}

export function updateWindowTitle(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.setTitle(translate(i18nService.getLocale(), 'app.windowTitle'))
}

export function createMainWindow(smoke = false): BrowserWindow {
  const snap = settingsService.snapshot()
  const { canvas, ink } = PALETTE_WINDOW_COLORS[snap.settings.palette][snap.resolvedTheme]
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    titleBarStyle: 'hidden',
    backgroundColor: canvas,
    titleBarOverlay: {
      color: canvas, symbolColor: ink,
      height: 40,
    },
    show: false,
    title: translate(i18nService.getLocale(), 'app.windowTitle'),
    icon: join(app.getAppPath(), 'assets', 'branding', 'icon.png'),
    webPreferences,
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('close', (event: Event) => {
    if (smoke || quitting) return
    if (!settingsService.getRuntime().closeToTray) {
      app.quit()
      return
    }
    event.preventDefault()
    mainWindow?.hide()
  })
  mainWindow.on('closed', () => { mainWindow = null })
  if (smoke) {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  } else {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL
    if (rendererUrl) void mainWindow.loadURL(rendererUrl)
    else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return mainWindow
}

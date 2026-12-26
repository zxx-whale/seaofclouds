import { app, BrowserWindow, type Event } from 'electron'
import { join } from 'node:path'
import { translate } from '../shared/i18n'
import { i18nService } from './services/i18nService'
import { settingsService } from './services/settingsService'
import { PALETTE_WINDOW_COLORS } from '../shared/palette'

let mainWindow: BrowserWindow | null = null
let quitting = false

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
    webPreferences: {
      preload: join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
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

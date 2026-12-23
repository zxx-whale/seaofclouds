import { app, BrowserWindow, nativeTheme } from 'electron'
import { closeDatabase, openDatabase } from './db'
import { registerSettingsIpc } from './ipc/settings'
import { i18nService } from './services/i18nService'
import { settingsService } from './services/settingsService'
import { createMainWindow, getMainWindow, setQuitting, updateWindowTitle } from './window'
import { createTray, rebuildTrayMenu } from './tray'

const isSmoke = process.env.SMOKE === '1' || process.argv.includes('--smoke')
let database: ReturnType<typeof openDatabase> | null = null
let trayCreated = false

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const window = getMainWindow()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
  })

  app.whenReady().then(() => {
    database = openDatabase()
    const settings = settingsService.load()
    i18nService.initialize(settings.language)
    nativeTheme.themeSource = settings.theme
    const window = createMainWindow(isSmoke)
    createTray(() => { setQuitting(true); app.quit() })
    trayCreated = true
    registerSettingsIpc((snapshot) => {
      nativeTheme.themeSource = snapshot.settings.theme
      updateWindowTitle()
      rebuildTrayMenu(() => { setQuitting(true); app.quit() })
    })
    nativeTheme.on('updated', () => {
      if (settingsService.get().theme === 'system') {
        window.webContents.send('settings.updated', settingsService.snapshot())
      }
    })
    if (isSmoke) {
      setTimeout(() => {
        const snapshot = settingsService.snapshot()
        console.log(`[smoke] window=${!window.isDestroyed() ? 1 : 0} tray=${trayCreated ? 1 : 0} db=${database?.open ? 1 : 0} appJson=${snapshot.settings ? 1 : 0}`)
        app.quit()
      }, 600)
    }
  }).catch((error: unknown) => {
    console.error(error)
    app.exit(1)
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !isSmoke) {
      // 默认关闭窗口时保留托盘常驻
    }
  })

  app.on('before-quit', () => {
    setQuitting(true)
    if (database) closeDatabase(database)
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(isSmoke)
  })
}

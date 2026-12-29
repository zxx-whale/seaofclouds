import { app, BrowserWindow, nativeTheme, webContents } from 'electron'
import { closeDatabase, openDatabase } from './db'
import { registerSettingsIpc } from './ipc/settings'
import { registerAppIpc } from './ipc/app'
import { registerProjectsIpc } from './ipc/projects'
import { registerKnowledgeIpc } from './ipc/knowledge'
import { registerKbScheme, registerKbProtocol } from './services/kbProtocol'
import { registerAgentsIpc } from './ipc/agents'
import { registerProvidersIpc } from './ipc/providers'
import { registerUsageIpc } from './ipc/usage'
import { registerDemandsIpc } from './ipc/demands'
import { registerAutomationIpc } from './ipc/automation'
import { AgentRegistry } from './services/agentRegistry'
import { i18nService } from './services/i18nService'
import { settingsService } from './services/settingsService'
import { applyWindowTheme, createMainWindow, getMainWindow, setQuitting, updateWindowTitle } from './window'
import { createTray, rebuildTrayMenu } from './tray'
import { registerM7Ipc } from './ipc/m7'
import { registerNetworkIpc } from './ipc/network'
import { registerUpdatesIpc } from './ipc/updates'
import { applyProxy } from './services/proxyService'
import { UpdaterService } from './services/updater'

const isSmoke = process.env.SMOKE === '1' || process.argv.includes('--smoke')
let database: ReturnType<typeof openDatabase> | null = null
let trayCreated = false
let demands: ReturnType<typeof registerDemandsIpc> | undefined
let automation: ReturnType<typeof registerAutomationIpc> | undefined
let shuttingDown = false

registerKbScheme()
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

  app.whenReady().then(async () => {
    database = openDatabase()
    const settings = settingsService.load()
    const config = settingsService.getConfig()
    void applyProxy(config.network).catch(error => console.error('[network] proxy apply failed', error instanceof Error ? error.message : error))
    const updater = new UpdaterService({
      isPackaged: () => app.isPackaged,
      currentVersion: () => app.getVersion(),
      getUpdates: () => settingsService.getConfig().updates,
      broadcast: state => {
        for (const contents of webContents.getAllWebContents()) contents.send('update.state', state)
      },
    })
    registerUpdatesIpc(updater)
    registerNetworkIpc()
    const cache = registerM7Ipc(database)
    await cache.prepare()
    void cache.autoClean()
    if (!isSmoke) {
      const timer = setInterval(() => { void cache.autoClean() }, 24 * 60 * 60 * 1000)
      timer.unref()
    }
    i18nService.initialize(settings.language)
    nativeTheme.themeSource = settings.theme
    const knowledge = registerKnowledgeIpc(database)
    registerKbProtocol(knowledge)
    const window = createMainWindow(isSmoke)
    applyWindowTheme(settingsService.snapshot().resolvedTheme)
    const quit = () => { setQuitting(true); app.quit() }
    const refreshTray = () => rebuildTrayMenu(quit, scheduler)
    automation = registerAutomationIpc(database, refreshTray)
    const { scheduler, flows } = automation
    flows.recover()
    window.webContents.once('did-finish-load', () => { if (!shuttingDown) scheduler.start() })
    createTray(quit, scheduler)
    trayCreated = true
    registerSettingsIpc((snapshot) => {
      nativeTheme.themeSource = snapshot.settings.theme
      applyWindowTheme(snapshot.resolvedTheme)
      updateWindowTitle()
      refreshTray()
      void applyProxy(snapshot.network).catch(error => console.error('[network] proxy apply failed', error instanceof Error ? error.message : error))
    })
    registerAppIpc(database)
    registerProjectsIpc(database)
    registerAgentsIpc(database)
    registerProvidersIpc(database)
    registerUsageIpc(database)
    demands = registerDemandsIpc(database)
    window.webContents.on('did-finish-load', () => demands?.broker.replay())
    demands.recover()
    void updater.start()
    void new AgentRegistry(database).detect().catch((error) => console.error('[agents] auto-detect failed', error instanceof Error ? error.message : error))
    nativeTheme.on('updated', () => {
      if (settingsService.get().theme === 'system') {
        const snapshot = settingsService.snapshot()
        applyWindowTheme(snapshot.resolvedTheme)
        window.webContents.send('settings.updated', snapshot)
      }
    })
    if (isSmoke) {
      let apiReady = false
      let settingsReady = false
      const validateRendererBridge = async (): Promise<void> => {
        try {
          const result = await window.webContents.executeJavaScript(`(async () => {
            const bridge = window.api
            if (!bridge || !bridge.settings || typeof bridge.settings.get !== 'function') {
              return { api: false, settings: false }
            }
            const snapshot = await bridge.settings.get()
            const valid = Boolean(
              snapshot &&
              snapshot.settings &&
              ['light', 'dark', 'system'].includes(snapshot.settings.theme) &&
              !('accent' in snapshot.settings) &&
              snapshot.settings.palette === 'mist-teal' &&
              snapshot.settings.sidebarWidth >= 200 && snapshot.settings.sidebarWidth <= 320 &&
              snapshot.settings.sidebarWidth === 240 && typeof snapshot.settings.sidebarCollapsed === 'boolean' &&
              snapshot.notifications.enabled === true && snapshot.balance.currency === 'cny' &&
              snapshot.appVersion === '0.3.0' &&
              document.documentElement.dataset.palette === 'mist-teal' &&
              getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim() === '#0b1211' &&
              Number.isInteger(snapshot.settings.fontSize) && snapshot.settings.fontSize >= 10 && snapshot.settings.fontSize <= 24 &&
              ['system', 'zh-CN', 'en-US'].includes(snapshot.settings.language) &&
              ['zh-CN', 'en-US'].includes(snapshot.resolvedLocale) &&
              ['light', 'dark'].includes(snapshot.resolvedTheme),
            )
            return { api: true, settings: valid }
          })()`, true)
          apiReady = result.api
          settingsReady = result.settings
        } catch (error) {
          console.error('[smoke] renderer validation failed', error)
        }
      }
      window.webContents.once('did-finish-load', () => { void validateRendererBridge() })
      setTimeout(() => {
        const snapshot = settingsService.snapshot()
        const passed = !window.isDestroyed() && trayCreated && Boolean(database?.open) && Boolean(snapshot.settings) && apiReady && settingsReady && window.getBackgroundColor().toLowerCase() === '#0b1211'
        console.log(`[smoke] window=${!window.isDestroyed() ? 1 : 0} tray=${trayCreated ? 1 : 0} db=${database?.open ? 1 : 0} appJson=${snapshot.settings ? 1 : 0} api=${apiReady ? 1 : 0} settings=${settingsReady ? 1 : 0}`)
        if (!passed) process.exitCode = 1
        app.quit()
      }, 1200)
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

  app.on('before-quit', event => {
    setQuitting(true)
    if (demands || automation) {
      event.preventDefault()
      if (!shuttingDown) {
        shuttingDown = true
        void Promise.allSettled([demands?.shutdown(), automation?.scheduler.stop(), automation?.flows.stop()]).finally(() => {
          demands = undefined
          automation = undefined
          app.quit()
        })
      }
      return
    }
    if (database) closeDatabase(database)
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(isSmoke)
  })
}

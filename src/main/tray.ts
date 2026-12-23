import { app, Menu, nativeImage, Tray, type MenuItem } from 'electron'
import { join } from 'node:path'
import { translate } from '../shared/i18n'
import { SETTINGS_UPDATED_EVENT } from '../shared/constants'
import { i18nService } from './services/i18nService'
import { getMainWindow } from './window'

let tray: Tray | null = null
let paused = false

export function getTray(): Tray | null {
  return tray
}

export function createTray(onQuit: () => void): Tray {
  // shortcut: 待替换为正式 logo（assets/branding）
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'assets', 'placeholder', 'icon.png'))
  tray = new Tray(icon)
  tray.setToolTip(translate(i18nService.getLocale(), 'app.name'))
  rebuildTrayMenu(onQuit)
  tray.on('double-click', () => showMainWindow())
  return tray
}

export function showMainWindow(): void {
  const window = getMainWindow()
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

export function rebuildTrayMenu(onQuit: () => void): void {
  if (!tray) return
  const locale = i18nService.getLocale()
  tray.setToolTip(translate(locale, 'app.name'))
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: translate(locale, 'tray.show'), click: showMainWindow },
    { label: translate(locale, 'tray.pauseAllSchedules'), type: 'checkbox', checked: paused, click: (item: MenuItem) => { paused = item.checked } },
    { type: 'separator' },
    { label: translate(locale, 'tray.quit'), click: onQuit },
  ]))
}

export function pauseAllSchedules(): boolean {
  paused = true
  return paused
}

export const trayEventName = SETTINGS_UPDATED_EVENT

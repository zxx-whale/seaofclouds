import { app, Menu, nativeImage, Tray, type MenuItem } from 'electron'
import { join } from 'node:path'
import { translate } from '../shared/i18n'
import { SETTINGS_UPDATED_EVENT } from '../shared/constants'
import { i18nService } from './services/i18nService'
import { getMainWindow } from './window'
import type { AutomationScheduler } from './services/automation/scheduler'

let tray: Tray | null = null
type Schedules = Pick<AutomationScheduler, 'isPaused' | 'setPaused'>

export function getTray(): Tray | null {
  return tray
}

export function createTray(onQuit: () => void, schedules: Schedules): Tray {
  // shortcut: 待替换为正式 logo（assets/branding）
  const icon = nativeImage.createFromPath(join(app.getAppPath(), 'assets', 'placeholder', 'icon.png'))
  tray = new Tray(icon)
  tray.setToolTip(translate(i18nService.getLocale(), 'app.name'))
  rebuildTrayMenu(onQuit, schedules)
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

export function rebuildTrayMenu(onQuit: () => void, schedules: Schedules): void {
  if (!tray) return
  const locale = i18nService.getLocale()
  tray.setToolTip(translate(locale, 'app.name'))
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: translate(locale, 'tray.show'), click: showMainWindow },
    { label: translate(locale, 'tray.pauseAllSchedules'), type: 'checkbox', checked: schedules.isPaused(),
      click: (item: MenuItem) => { schedules.setPaused(item.checked) } },
    { type: 'separator' },
    { label: translate(locale, 'tray.quit'), click: onQuit },
  ]))
}

export const trayEventName = SETTINGS_UPDATED_EVENT

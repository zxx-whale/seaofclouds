import type { SettingsSnapshot } from '../../../shared/types'

export interface AppearanceRoot {
  dataset: { theme?: string; palette?: string; accent?: string; sidebar?: string; [key: string]: string | undefined }
  style: { setProperty(name: string, value: string): void }
  lang: string
}

/** 快照统一驱动外观，显式移除旧属性，防止热更新留下过期覆盖。 */
export function applyDocumentAppearance(root: AppearanceRoot, snap: SettingsSnapshot): void {
  root.dataset.theme = snap.resolvedTheme
  root.dataset.palette = snap.settings.palette
  delete root.dataset.accent
  root.dataset.sidebar = snap.settings.sidebarCollapsed ? 'collapsed' : 'expanded'
  root.style.setProperty('--sidebar-width', `${snap.settings.sidebarWidth}px`)
  root.style.setProperty('--fs-body', `${snap.settings.fontSize}px`)
  root.lang = snap.resolvedLocale
}

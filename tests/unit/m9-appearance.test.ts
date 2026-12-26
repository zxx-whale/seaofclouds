import { describe, expect, it, vi } from 'vitest'
import { applyDocumentAppearance, type AppearanceRoot } from '../../src/renderer/src/lib/appearance'
import { defaultAppConfig } from '../../src/shared/schemas'
import { PALETTE_VALUES } from '../../src/shared/palette'
import type { SettingsSnapshot } from '../../src/shared/types'

describe('M9 文档外观', () => {
  it('四种配色与深浅主题即时写入，清理旧属性并同步语言、字号和侧栏', () => {
    const values = new Map<string, string>()
    const root: AppearanceRoot = { dataset: { accent: 'legacy' }, lang: '',
      style: { setProperty: vi.fn((name, value) => { values.set(name, value) }) } }
    for (const palette of PALETTE_VALUES) for (const theme of ['dark', 'light'] as const) {
      const snap: SettingsSnapshot = { ...defaultAppConfig, appVersion: '0.2.1',
        settings: { ...defaultAppConfig.appearance, palette, sidebarWidth: 280, sidebarCollapsed: theme === 'dark', fontSize: 18 },
        resolvedTheme: theme, resolvedLocale: theme === 'dark' ? 'zh-CN' : 'en-US' }
      applyDocumentAppearance(root, snap)
      expect(root.dataset).toEqual({ palette, theme, sidebar: theme === 'dark' ? 'collapsed' : 'expanded' })
      expect(values.get('--sidebar-width')).toBe('280px')
      expect(values.get('--fs-body')).toBe('18px')
      expect(root.lang).toBe(snap.resolvedLocale)
    }
  })
})

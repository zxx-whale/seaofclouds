import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE, PALETTE_VALUES, PALETTE_SWATCH, PALETTE_WINDOW_COLORS } from '../../src/shared/palette'

const tokens = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')
const base = readFileSync('src/renderer/src/styles/base.css', 'utf8')
const names = ['canvas', 'surface-1', 'surface-2', 'surface-3', 'hairline', 'hairline-strong',
  'ink', 'ink-muted', 'ink-subtle', 'accent', 'accent-hover', 'accent-pressed', 'on-accent',
  'success', 'warning', 'danger', 'focus-ring', ...Array.from({ length: 6 }, (_, i) => 'chart-' + (i + 1))]

function luminance(hex: string) {
  const rgb = hex.slice(1).match(/../g)!.map(value => {
    const channel = parseInt(value, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}
function contrast(a: string, b: string) {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

describe('M9 四套配色 CSS 契约', () => {
  it('默认雾青，四套深浅八块均有全量颜色及图表令牌', () => {
    expect(DEFAULT_PALETTE).toBe('mist-teal')
    const blocks = [...tokens.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    for (const palette of PALETTE_VALUES) for (const theme of ['dark', 'light'] as const) {
      const selector = ":root[data-palette='" + palette + "']"
        + (theme === 'light' ? "[data-theme='light']" : '')
      const block = blocks.find(match => match[1].replaceAll('"', "'").split(',').some(part => part.trim().endsWith(selector)))
      expect(block, selector).toBeDefined()
      const values = Object.fromEntries([...block![2].matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(match => [match[1], match[2].trim().toLowerCase()]))
      for (const name of names) expect(values[name], selector + ' --' + name).toBeDefined()
      expect(values.canvas).toBe(PALETTE_WINDOW_COLORS[palette][theme].canvas)
      expect(values.ink).toBe(PALETTE_WINDOW_COLORS[palette][theme].ink)
      expect(values.canvas).toBe(PALETTE_SWATCH[palette][theme].canvas)
      expect(values['surface-1']).toBe(PALETTE_SWATCH[palette][theme].surface1)
      expect(values.accent).toBe(PALETTE_SWATCH[palette][theme].accent)
      if (theme === 'dark') expect(values['accent-hover']).toBe(PALETTE_SWATCH[palette].dark.accentHover)
      for (const name of names) expect(values[name], selector + ' --' + name).toMatch(/^#[0-9a-f]{6}$/)
      expect(contrast(values.accent, values['surface-1']), selector).toBeGreaterThanOrEqual(4.5)
      expect(contrast(values.ink, values.canvas), selector + ' 正文').toBeGreaterThanOrEqual(4.5)
    }
  })
  it('清除旧属性和旧配色选择器', () => {
    for (const old of [['data', 'accent'].join('-'), ['neon', 'blue'].join('-'), ['neon', 'green'].join('-')]) {
      expect(tokens).not.toContain(old)
      expect(base).not.toContain(old)
    }
  })
})

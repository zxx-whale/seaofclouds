/** 配色常量供主进程与设置色卡共用，由测试核对 CSS，避免三处颜色漂移。 */
export const PALETTE_VALUES = ['mist-teal', 'pine-brass', 'terracotta', 'plum-orchid'] as const
export type Palette = (typeof PALETTE_VALUES)[number]
export const DEFAULT_PALETTE: Palette = 'mist-teal'
type WindowColors = { canvas: string; ink: string }
export const PALETTE_WINDOW_COLORS: Record<Palette, { dark: WindowColors; light: WindowColors }> = {
  'mist-teal': { dark: { canvas: '#0b1211', ink: '#f2f7f5' }, light: { canvas: '#f6faf9', ink: '#0f1f1c' } },
  'pine-brass': { dark: { canvas: '#0b0f0d', ink: '#f0f5f1' }, light: { canvas: '#faf8f3', ink: '#1c241e' } },
  'terracotta': { dark: { canvas: '#14100d', ink: '#f7f2ec' }, light: { canvas: '#faf6f1', ink: '#261e18' } },
  'plum-orchid': { dark: { canvas: '#100d12', ink: '#f6f0f7' }, light: { canvas: '#faf7fa', ink: '#221a24' } },
}
type Swatch = { canvas: string; surface1: string; accent: string }
export const PALETTE_SWATCH: Record<Palette, { dark: Swatch & { accentHover: string }; light: Swatch }> = {
  'mist-teal': { dark: { canvas: '#0b1211', surface1: '#101917', accent: '#2dd4bf', accentHover: '#5eead4' }, light: { canvas: '#f6faf9', surface1: '#ffffff', accent: '#0f766e' } },
  'pine-brass': { dark: { canvas: '#0b0f0d', surface1: '#111714', accent: '#e0b95e', accentHover: '#eccd80' }, light: { canvas: '#faf8f3', surface1: '#ffffff', accent: '#8a6a1f' } },
  'terracotta': { dark: { canvas: '#14100d', surface1: '#1c1713', accent: '#f08a4b', accentHover: '#f7a56e' }, light: { canvas: '#faf6f1', surface1: '#ffffff', accent: '#b4531f' } },
  'plum-orchid': { dark: { canvas: '#100d12', surface1: '#18141a', accent: '#e08fd0', accentHover: '#f0b0e4' }, light: { canvas: '#faf7fa', surface1: '#ffffff', accent: '#8e3b84' } },
}
export const PALETTE_LABEL_KEY = {
  'mist-teal': 'palette.mistTeal', 'pine-brass': 'palette.pineBrass',
  'terracotta': 'palette.terracotta', 'plum-orchid': 'palette.plumOrchid',
} as const satisfies Record<Palette, string>

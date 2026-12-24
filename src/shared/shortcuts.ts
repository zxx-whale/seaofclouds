const modifierOrder = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const
type Modifier = (typeof modifierOrder)[number]

export const DEFAULT_SUBMIT_SHORTCUT = 'Ctrl+Enter'

/** 将修饰键 + Enter 组合规范化为固定顺序，无法识别的组合返回 null。 */
export function normalizeShortcut(input: string): string | null {
  if (typeof input !== 'string' || !input.trim()) return null
  const parts = input.split('+').map(part => part.trim())
  if (parts.length < 2 || parts.some(part => !part)) return null

  const key = parts.pop()!
  if (key.toLowerCase() !== 'enter') return null

  const modifiers = new Set<Modifier>()
  for (const part of parts) {
    const modifier = modifierOrder.find(item => item.toLowerCase() === part.toLowerCase())
    if (!modifier || modifiers.has(modifier)) return null
    modifiers.add(modifier)
  }
  if (!modifiers.has('Ctrl') && !modifiers.has('Alt') && !modifiers.has('Shift')) return null

  return [...modifierOrder.filter(item => modifiers.has(item)), 'Enter'].join('+')
}

/** 只匹配 Enter 及其全部修饰键状态，避免组合键前缀意外提交。 */
export function matchesShortcut(
  event: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean },
  shortcut: string | null,
): boolean {
  if (!shortcut || event.key !== 'Enter') return false
  const normalized = normalizeShortcut(shortcut)
  if (!normalized) return false
  const expected = new Set(normalized.split('+'))
  return event.ctrlKey === expected.has('Ctrl')
    && event.altKey === expected.has('Alt')
    && event.shiftKey === expected.has('Shift')
    && event.metaKey === expected.has('Meta')
}

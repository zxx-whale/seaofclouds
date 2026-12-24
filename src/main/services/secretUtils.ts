export function maskKey(value: string | null | undefined): string {
  if (!value) return ''
  return value.length > 8 ? `${value.slice(0, 3)}****${value.slice(-4)}` : '****'
}

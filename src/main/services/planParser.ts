import { z } from 'zod'

const text = z.string().refine(value => Boolean(value.trim()))
const planSchema = z.object({
  title: z.string().optional(), summary: text, content_md: text,
  steps: z.array(z.object({ title: text, detail: z.string().optional() })).min(1),
  acceptance: z.array(z.union([text, z.object({ id: text, text })])).min(1),
  risks: z.array(text),
})

/** 忽略 Markdown 围栏及前后说明，字符串中的括号和转义符不参与计数。 */
export function firstObject(raw: string): unknown {
  let start = -1, depth = 0, quoted = false, escaped = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (depth === 0 && ch !== '{') continue
    if (escaped) { escaped = false; continue }
    if (quoted && ch === '\\') { escaped = true; continue }
    if (ch === '"') quoted = !quoted
    if (quoted) continue
    if (ch === '{' && depth++ === 0) start = i
    if (ch === '}' && --depth === 0) {
      try { return JSON.parse(raw.slice(start, i + 1)) } catch { /* 跳过非 JSON 说明 */ }
    }
  }
  throw new Error('INVALID_JSON')
}

export function parsePlan(raw: string) {
  const { title, summary, content_md, steps, acceptance, risks } = planSchema.parse(firstObject(raw))
  const items = acceptance.map((item, i) => typeof item === 'string' ? { id: String(i + 1), text: item } : item)
  if (new Set(items.map(x => x.id)).size !== items.length) throw new Error('DUPLICATE_ID')
  return { title, summary, contentMd: content_md, steps, acceptance: items, risks }
}

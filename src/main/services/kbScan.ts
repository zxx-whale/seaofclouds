/** Markdown 词条切分只依赖文本，不访问 Electron、磁盘或数据库。 */
export interface KbSection {
  ordinal: number
  heading: string
  startLine: number
  endLine: number
  body: string
}

/** 保留原有行数，使索引行号与阅读窗口的 Markdown 行号一致。 */
export function normalizeMarkdown(markdown: string): string {
  return markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

/** 去除行内装饰，保留链接显示文字和标识符内部的下划线。 */
function plainText(text: string): string {
  return text.replace(/!?\[\[([^\[\]|]+)(?:\|([^\[\]]+))?\]\]/g, (_all, name, alias) => alias || name)
    .replace(/!?\[([^\[\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^<>]*>/g, '')
    .replace(/[*`~]|__|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '').trim()
}

/** 围栏关闭必须同字符且长度足够，代码里的另一种围栏不会提前关闭。 */
function headingLines(lines: string[]) {
  const h2s: { line: number; heading: string }[] = []
  let title = ''
  let fence = ''
  for (const [index, line] of lines.entries()) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]
      if (close?.[0] === fence[0] && close.length >= fence.length) fence = ''
      continue
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (open && (open[1][0] !== '`' || !open[2].includes('`'))) {
      fence = open[1]
      continue
    }
    const heading = /^(#{1,2})[ \t]+(.*)$/.exec(line)
    if (!heading) continue
    const label = plainText(heading[2].replace(/[ \t]+#+[ \t]*$/, ''))
    if (heading[1] === '#') title ||= label
    else h2s.push({ line: index + 1, heading: label })
  }
  return { title, h2s }
}

/** 一次解析得到文档标题和词条。H2 行用于定位，摘要从标题下一行开始。 */
export function parseMarkdown(markdown: string, path: string) {
  const body = normalizeMarkdown(markdown)
  const lines = body.split('\n')
  const headings = headingLines(lines)
  const title = headings.title || path.split(/[\\/]/).pop()!.replace(/\.md$/i, '')
  const { h2s } = headings
  const sections: KbSection[] = []
  const firstEnd = h2s.length ? h2s[0].line - 1 : lines.length
  const intro = lines.slice(0, firstEnd).join('\n')
  if (intro.trim()) {
    sections.push({ ordinal: 0, heading: h2s.length ? '' : title, startLine: 1, endLine: firstEnd, body: intro })
  }
  for (const [index, heading] of h2s.entries()) {
    const endLine = h2s[index + 1] ? h2s[index + 1].line - 1 : lines.length
    sections.push({ ordinal: index + 1, heading: heading.heading, startLine: heading.line, endLine, body: lines.slice(heading.line, endLine).join('\n') })
  }
  return { title, sections }
}

/** 对未指定文件名的 Markdown 文本，单独返回词条。 */
export function splitSections(markdown: string): KbSection[] {
  return parseMarkdown(markdown, '').sections
}

/** 按 Unicode 码点截取摘要，避免 emoji 的代理对被拆开。 */
export function snippet(body: string): string {
  const blocks = normalizeMarkdown(body)
    .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, '')
    .replace(/^ {0,3}[#>]+[ \t]*/gm, '')
    .replace(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]*)?/gm, '')
    .replace(/^[ \t]*-{3,}[ \t]*$/gm, '')
  const plain = plainText(blocks).replace(/[|\s]+/g, ' ').trim()
  return Array.from(plain.slice(0, 320)).slice(0, 160).join('')
}

type PreviousDoc = { path: string; hash: string; missing?: number | boolean; deleted_at?: string | null }

/** 仅正文 hash 决定更新，缺失后恢复的文档也要重新建词条。 */
export function planScan<P extends PreviousDoc, S extends { path: string; hash: string }>(prevDocs: P[], scannedDocs: S[]) {
  const previous = new Map(prevDocs.map(doc => [doc.path, doc]))
  const added: S[] = []
  const updated: S[] = []
  const unchanged: S[] = []
  for (const doc of scannedDocs) {
    const old = previous.get(doc.path)
    if (!old) added.push(doc)
    else if (old.missing || old.deleted_at || old.hash !== doc.hash) updated.push(doc)
    else unchanged.push(doc)
    previous.delete(doc.path)
  }
  return { added, updated, unchanged, removed: [...previous.values()].filter(doc => !doc.missing && !doc.deleted_at) }
}

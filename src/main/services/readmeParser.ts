import { isAbsolute, relative, resolve, sep } from 'node:path'

/** 按路径段判断边界，避免把相邻目录当成项目子目录。 */
export function isInsideDir(root: string, target: string): boolean {
  const path = relative(resolve(root), resolve(target))
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}

function unquote(text: string): string {
  const quote = text.charCodeAt(0)
  return (quote === 34 || quote === 39) && text.charCodeAt(text.length - 1) === quote ? text.slice(1, -1) : text
}

function plain(text: string): string {
  return text.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '')
    .replace(/[*_~]/g, '').split(String.fromCharCode(96)).join('').replace(/\s+/g, ' ').trim()
}

const technologies = ['React', 'Vue', 'Electron', 'TypeScript', 'JavaScript', 'Node.js', 'Python',
  'Go', 'Rust', 'Java', '.NET', 'Flutter', 'Unity', 'Tailwind CSS', 'Vite', 'SQLite', 'PostgreSQL', 'MySQL']

/** 轻量解析 frontmatter 与普通段落，README 始终视为文本，不执行 HTML 或脚本。 */
export function parseReadme(text: string): { description: string; techStack: string } {
  const empty = { description: '', techStack: '' }
  try {
    if (typeof text !== 'string' || !text.trim()) return empty
    let body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    const values: Record<string, string> = {}
    const front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(body)
    if (front) {
      let listKey = ''
      for (const line of front[1].split('\n')) {
        const field = /^(\w+):\s*(.*?)\s*$/.exec(line)
        if (field) { listKey = field[1]; values[listKey] = unquote(field[2]) }
        else {
          const item = /^\s+-\s+(.+)$/.exec(line)
          if (item && listKey) values[listKey] = [values[listKey], unquote(item[1])].filter(Boolean).join(', ')
          else if (line.trim()) listKey = ''
        }
      }
      body = body.slice(front[0].length)
    }
    let description = plain(values.description ?? '')
    if (!description) {
      const lines = body.split('\n')
      const h1 = lines.findIndex(line => /^#\s+/.test(line))
      let fence = ''
      const paragraph: string[] = []
      for (const line of lines.slice(h1 >= 0 ? h1 + 1 : 0)) {
        const trimmed = line.trim()
        if (trimmed.startsWith(String.fromCharCode(96).repeat(3)) || trimmed.startsWith('~~~')) {
          if (!fence) fence = trimmed[0]
          else if (fence === trimmed[0]) fence = ''
          if (paragraph.length) break
          continue
        }
        if (fence) continue
        const skip = !trimmed || /^\s*(?:#|!\[|\[!\[|<|>|\||[-*+]\s|\d+[.)]\s|={3,}|-{3,})/.test(line)
        if (skip) { if (paragraph.length) break; continue }
        paragraph.push(trimmed)
      }
      description = plain(paragraph.join(' '))
    }
    let techStack = values.tech_stack || values.techStack || values.stack || ''
    if (techStack) techStack = plain(techStack.replace(/^\[|\]$/g, ''))
    else {
      // 边界检查避免 Go 命中 Google、Java 命中 JavaScript。
      techStack = technologies.filter(word => {
        const escaped = word.split('.').join('\\.')
        return new RegExp('(^|[^a-z0-9])' + escaped + '(?=$|[^a-z0-9])', 'i').test(body)
      }).join(', ')
    }
    return { description: Array.from(description).slice(0, 300).join(''), techStack }
  } catch { return empty }
}

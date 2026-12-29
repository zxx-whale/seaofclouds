import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeMarkdown, parseMarkdown, planScan, snippet, splitSections } from '../../src/main/services/kbScan'
import { KB_MAX_BYTES, scanDirectory } from '../../src/main/services/knowledgeService'

vi.mock('electron', () => ({ app: {} }))
const dirs: string[] = []
function tempFolder() {
  const root = mkdtempSync(join(tmpdir(), 'sof-m10-scan-'))
  dirs.push(root)
  return root
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('M10 词条切分', () => {
  it('归一化 BOM、CRLF，引言单列并保留行号，H3 留在正文', () => {
    const body = '\uFEFF# 标题\r\n引言\r\n## **甲** `API` <u>说明</u> ##\r\n### 示例\r\n正文\r\n## 乙'
    expect(normalizeMarkdown('\uFEFF一\r\n二')).toBe('一\n二')
    expect(splitSections(body)).toEqual([
      { ordinal: 0, heading: '', startLine: 1, endLine: 2, body: '# 标题\n引言' },
      { ordinal: 1, heading: '甲 API 说明', startLine: 3, endLine: 5, body: '### 示例\n正文' },
      { ordinal: 2, heading: '乙', startLine: 6, endLine: 6, body: '' },
    ])
  })

  it('围栏可变长、可缩进，短围栏、异类围栏和带尾注的伪闭合都不能提前关闭', () => {
    const lines = ['````ts', '# 假标题', '```', '## 假一', '~~~', '## 假二', '````',
      '  ~~~js', '## 假三', '~~~ 注释', '## 假四', '~~~~', '## 真', ' ## 缩进', '### 深层', '```', '## 未关闭']
    const doc = parseMarkdown(lines.join('\n'), 'dir/文件.MD')
    expect(doc.title).toBe('文件')
    expect(doc.sections.map(s => [s.ordinal, s.heading, s.startLine, s.endLine])).toEqual([[0, '', 1, 12], [1, '真', 13, 17]])
    expect(doc.sections[1].body).toContain('### 深层')
  })

  it('只有 H1、没有标题、连续 H2 和空文档', () => {
    expect(splitSections('# **标题**\n# 次标题\n正文')).toEqual([
      { ordinal: 0, heading: '标题', startLine: 1, endLine: 3, body: '# **标题**\n# 次标题\n正文' },
    ])
    expect(parseMarkdown('正文', 'a\\文档.md').sections[0].heading).toBe('文档')
    expect(splitSections('## start_here\n## 乙')).toEqual([
      { ordinal: 1, heading: 'start_here', startLine: 1, endLine: 1, body: '' },
      { ordinal: 2, heading: '乙', startLine: 2, endLine: 2, body: '' },
    ])
    expect(splitSections('')).toEqual([])
  })

  it('摘要剥离 Markdown 修饰并按码点截到 160 字', () => {
    expect(snippet('### **标题**\n- [x] [文档](file.md)\n> `code` <u>例</u> [[笔记|别名]]')).toBe('标题 文档 code 例 别名')
    expect(snippet('中'.repeat(159) + '🚀尾')).toBe('中'.repeat(159) + '🚀')
  })

  it('以路径和 hash 作增量计划，忽略时间变动，识别恢复与第一次消失', () => {
    const a = { path: 'a', hash: '1', mtime: 'old' }
    const b = { path: 'b', hash: '2' }
    const c = { path: 'c', hash: '3' }
    const d = { path: 'd', hash: '4' }
    const e = { path: 'e', hash: '5' }
    const touch = { ...a, mtime: 'new' }
    expect(planScan([a, { ...b, hash: 'old' }, c, { ...d, missing: true }], [touch, b, d, e]))
      .toEqual({ added: [e], updated: [b, d], removed: [c], unchanged: [touch] })
    expect(planScan([{ ...a, missing: 1 }], []).removed).toEqual([])
  })
})

describe('M10 真实目录', () => {
  it('三篇 Markdown 跨子目录切分，忽略附件、配置目录和超限文件，磁盘原文保持不变', async () => {
    const dir = tempFolder()
    for (const sub of ['子目录', '.obsidian', '.trash']) mkdirSync(join(dir, sub))
    for (const file of ['.obsidian/a.md', '.trash/b.md', '附件.png', '说明.txt']) writeFileSync(join(dir, file), '跳过')
    const source = '\uFEFF# 甲\r\n## 一\r\n内容\r\n## 二'
    writeFileSync(join(dir, '甲.md'), source)
    writeFileSync(join(dir, '乙.MD'), '## 第一节\n~~~\n## 忽略\n~~~')
    writeFileSync(join(dir, '子目录', '丙.md'), 'abc')
    writeFileSync(join(dir, '过大.md'), Buffer.alloc(KB_MAX_BYTES + 1))
    const docs = await scanDirectory(dir)
    expect(docs).toHaveLength(3)
    expect(docs.flatMap(d => d.content!.sections)).toHaveLength(5)
    expect(docs.find(d => d.path === '甲.md')?.content?.sections.map(s => [s.startLine, s.endLine]))
      .toEqual([[1, 1], [2, 3], [4, 4]])
    expect(docs.find(d => d.path === '乙.MD')?.content?.sections[0]).toMatchObject({ heading: '第一节', startLine: 1, endLine: 4 })
    expect(docs.find(d => d.path === '子目录/丙.md')).toMatchObject({
      hash: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', content: { title: '丙' },
    })
    expect(readFileSync(join(dir, '甲.md'), 'utf8')).toBe(source)
    writeFileSync(join(dir, '甲.md'), normalizeMarkdown(source))
    expect(planScan(docs, await scanDirectory(dir)).unchanged).toHaveLength(3)
    expect(await scanDirectory(dir, false)).toHaveLength(2)
  })

  it('恰好 2 MiB 可索引，增加一个字节后跳过', async () => {
    const dir = tempFolder()
    const file = join(dir, 'limit.md')
    writeFileSync(file, Buffer.alloc(KB_MAX_BYTES, 65))
    expect((await scanDirectory(dir))[0].size).toBe(KB_MAX_BYTES)
    writeFileSync(file, '!', { flag: 'a' })
    expect(await scanDirectory(dir)).toEqual([])
  })

  it('不跟随目录链接，避免循环扫描和越界读取', async () => {
    const dir = tempFolder()
    const vault = join(dir, 'vault')
    mkdirSync(vault)
    writeFileSync(join(dir, 'outside.md'), 'outside')
    symlinkSync(dir, join(vault, 'cycle'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(await scanDirectory(vault)).toEqual([])
    await expect(scanDirectory(join(vault, 'cycle'))).rejects.toMatchObject({ code: 'kb.pathInvalid' })
  })
})

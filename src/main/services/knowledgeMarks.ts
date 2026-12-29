import type Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { AppErrorCode, KbMarkDto, KbMarkInput, KbMarksExport } from '../../shared/types'

// 阅读与标注使用相同的文档可见范围。这里不依赖 Electron，便于复用定位和仓储。
export const docSources = 'kb_docs d JOIN kb_sources s ON s.id=d.source_id'
export const activeDoc = 's.deleted_at IS NULL AND s.enabled=1 AND d.deleted_at IS NULL AND d.missing=0'
export type KbCode = Extract<AppErrorCode, `kb.${string}`>

/** 为标注接口产生可由知识库错误映射器识别的业务异常。
 * @param code 需要返回给调用方的知识库错误码。
 */
export function kbError(code: KbCode) {
  return Object.assign(new Error(code), { code })
}

/** 按前缀和行号将原文片段重新定位到最新正文。
 * @param body 当前完整的文档正文。
 * @param quote 保存的原文选区。
 * @param prefix 选区之前保存的上下文。
 * @param line 保存时的 1 基行号，用于重复片段消歧。
 * @returns 原文字符下标和片段是否已经失效。
 */
export function locateQuote(body: string, quote: string, prefix: string, line: number): { index: number; stale: boolean } {
  if (!quote) return { index: -1, stale: true }
  const needle = prefix && body.includes(prefix + quote) ? prefix + quote : quote
  const offset = needle.length - quote.length
  let index = -1
  let distance = Infinity
  let currentLine = 1
  let newline = body.indexOf('\n')
  for (let pos = body.indexOf(needle); pos !== -1; pos = body.indexOf(needle, pos + 1)) {
    const start = pos + offset
    while (newline !== -1 && newline < start) {
      currentLine++
      newline = body.indexOf('\n', newline + 1)
    }
    if (Math.abs(currentLine - line) < distance) {
      distance = Math.abs(currentLine - line)
      index = start
    }
  }
  return { index, stale: index < 0 }
}

const columns = `id,doc_id AS docId,section_id AS sectionId,line,quote,prefix,style,color,note,stale,
  created_at AS createdAt,updated_at AS updatedAt`
const sectionAtLine = '(SELECT id FROM kb_sections WHERE doc_id=? AND ? BETWEEN start_line AND end_line)'
const colors = { red: '红', orange: '橙', yellow: '黄' }

/** SQLite 的 0/1 在 IPC 返回前统一转成布尔值。 */
function markDto(row: KbMarkDto): KbMarkDto {
  return { ...row, stale: Boolean(row.stale) }
}

export class MarksRepository {
  /** 绑定到知识库主进程正在使用的同一个 SQLite 连接。
   * @param db 已完成迁移并启用外键的数据库连接。
   */
  constructor(private readonly db: Database.Database) {}

  /** 确认文档仍可访问，避免把标注写入失效文档。
   * @param docId 文档主键。
   */
  private requireDoc(docId: string) {
    if (!this.db.prepare(`SELECT 1 FROM ${docSources} WHERE ${activeDoc} AND d.id=?`).get(docId)) {
      throw kbError('kb.docNotFound')
    }
  }

  /** 按原文顺序返回指定文档的标注。
   * @param docId 需要读取标注的文档主键。
   * @returns 按行号排列且布尔状态已归一化的标注。
   */
  list(docId: string): KbMarkDto[] {
    this.requireDoc(docId)
    const rows = this.db.prepare(`SELECT ${columns} FROM kb_marks WHERE doc_id=? ORDER BY line,created_at,id`)
      .all(docId) as KbMarkDto[]
    return rows.map(markDto)
  }

  /** 按来源筛选，隐藏已移除、停用或缺失的文档。
   * @param sourceId 可选的知识源主键。
   * @returns 可访问文档上的全部标注。
   */
  listAll(sourceId?: string): KbMarkDto[] {
    const rows = this.db.prepare(`SELECT ${columns} FROM kb_marks WHERE doc_id IN (
      SELECT d.id FROM ${docSources} WHERE ${activeDoc} ${sourceId === undefined ? '' : 'AND s.id=?'}
    ) ORDER BY doc_id,line,created_at,id`).all(...(sourceId === undefined ? [] : [sourceId])) as KbMarkDto[]
    return rows.map(markDto)
  }

  /** 创建标注，或只更新既有标注的样式、颜色和批注。
   * @param input 新标注内容或包含既有标注 ID 的更新内容。
   * @returns 写入后的完整标注记录。
   */
  save(input: KbMarkInput): KbMarkDto {
    const { id, docId, line, quote, prefix = '', style, color, note } = input
    this.requireDoc(docId)
    const now = new Date().toISOString()
    if (id !== undefined) {
      const row = this.db.prepare(`UPDATE kb_marks SET style=?,color=coalesce(?,color),note=coalesce(?,note),updated_at=?
        WHERE id=? AND doc_id=? RETURNING ${columns}`)
        .get(style, color ?? null, note ?? null, now, id, docId) as KbMarkDto | undefined
      if (!row) throw kbError('kb.markNotFound')
      return markDto(row)
    }
    // 重复提交返回原 ID。未提供批注时保留已有文字，避免重复点击抹掉批注。
    const row = this.db.prepare(`INSERT INTO kb_marks(id,doc_id,section_id,line,quote,prefix,style,color,note,created_at,updated_at)
      VALUES(?,?,${sectionAtLine},?,?,?,?,?,?,?,?)
      ON CONFLICT(doc_id,line,quote,style,color) DO UPDATE SET note=coalesce(?,note),updated_at=excluded.updated_at
      RETURNING ${columns}`).get(randomUUID(), docId, docId, line, line, quote, prefix, style, color ?? 'yellow',
        note ?? '', now, now, note ?? null) as KbMarkDto
    return markDto(row)
  }

  /** 删除可访问文档内指定的标注。
   * @param id 标注主键。
   * @returns 已删除标注的主键。
   */
  remove(id: string): { id: string } {
    const result = this.db.prepare(`DELETE FROM kb_marks WHERE id=? AND doc_id IN (
      SELECT d.id FROM ${docSources} WHERE d.id=kb_marks.doc_id AND ${activeDoc})`).run(id)
    if (!result.changes) throw kbError('kb.markNotFound')
    return { id }
  }

  /** 在重建词条的同一事务内重新定位已有标注。
   * @param docId 正在重建的文档主键。
   * @param body 新索引的完整正文。
   */
  relocate(docId: string, body: string) {
    const marks = this.list(docId)
    if (!marks.length) return
    const move = this.db.prepare(`UPDATE OR IGNORE kb_marks SET line=?,section_id=${sectionAtLine},stale=0 WHERE id=?`)
    const stale = this.db.prepare('UPDATE kb_marks SET stale=1,section_id=NULL WHERE id=?')
    for (const mark of marks) {
      const hit = locateQuote(body, mark.quote, mark.prefix, mark.line)
      if (!hit.stale) {
        const line = body.slice(0, hit.index).split('\n').length
        if (move.run(line, docId, line, mark.id).changes) continue
      }
      // 两处原文合并后可能命中同一唯一键，保留未能移动的批注，不覆盖另一条。
      stale.run(mark.id)
    }
  }

  /** 按文档分组、按行号生成包含相对路径的 Markdown。
   * @param docId 指定时仅导出该文档，省略时导出所有可访问来源。
   * @returns 导出文本及标注条数。
   */
  export(docId?: string): KbMarksExport {
    if (docId !== undefined) this.requireDoc(docId)
    const rows = this.db.prepare(`SELECT d.id AS docId,d.title,d.path,m.line,m.style,m.color,m.quote,m.note
      FROM ${docSources} JOIN kb_marks m ON m.doc_id=d.id
      WHERE ${activeDoc} ${docId === undefined ? '' : 'AND d.id=?'}
      ORDER BY d.title,d.path,d.id,m.line,m.created_at,m.id`)
      .all(...(docId === undefined ? [] : [docId])) as (KbMarkDto & { title: string; path: string })[]
    const blocks = [`# 知识库标注导出 ${new Date().toISOString()}`]
    let previous: string | undefined
    for (const mark of rows) {
      if (previous !== mark.docId) {
        blocks.push(`## ${mark.title}（${mark.path}）`)
        previous = mark.docId
      }
      const style = mark.style === 'highlight' ? `高亮(${colors[mark.color]})` : mark.style === 'bold' ? '加粗' : '下划线'
      const quote = mark.quote.replace(/\r?\n/g, '\n> ')
      const note = mark.note ? `\n批注：${mark.note}` : ''
      blocks.push(`> 第 ${mark.line} 行 · ${style} —— ${quote}${note}`)
    }
    return { markdown: blocks.join('\n\n'), count: rows.length }
  }
}

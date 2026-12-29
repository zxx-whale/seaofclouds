import type Database from 'better-sqlite3'
import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync, mkdirSync, realpathSync } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { translate } from '../../shared/i18n'
import type {
  KbDocDetail, KbDocDto, KbDocListQuery, KbDocListResult, KbEvent, KbScanResult,
  KbSearchQuery, KbSearchResult, KbSectionHit, KbSourceDto, KbSourceInput, KbSourcePatch,
} from '../../shared/types'
import { createReaderWindow } from '../window'
import { i18nService } from './i18nService'
import { isReadableDirectory } from './projectService'
import { isInsideDir } from './readmeParser'
import { normalizeMarkdown, parseMarkdown, planScan, snippet } from './kbScan'
import { activeDoc, docSources, kbError, MarksRepository, type KbCode } from './knowledgeMarks'

export { kbError }

export const KB_MAX_BYTES = 2 * 1024 * 1024
const sourceColumns = `id,name,path,kind,enabled,doc_count AS docCount,section_count AS sectionCount,
  last_scan_at AS lastScanAt,last_status AS lastStatus,last_error AS lastError,created_at AS createdAt,updated_at AS updatedAt`
// 有 H2 时引言可检索但不计入 H2 数。无 H2 的非空文档按整篇一条计数。
const countedSection = "(ordinal>0 OR heading<>'')"
type PreviousDoc = { id: string; path: string; hash: string; missing: number; size: number; mtime: string }
type ScannedDoc = { path: string; hash: string; size: number; mtime: string; content?: ReturnType<typeof parseMarkdown>; body?: string }

/** 避免通过 IPC 或状态栏泄露原始系统异常里的本机路径。 */
export function knowledgeFailure(error: unknown): KbCode {
  const code = error instanceof Error && 'code' in error ? String(error.code) : ''
  if (code.startsWith('kb.')) return code as KbCode
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'kb.pathNotFound'
  if (code === 'EACCES' || code === 'EPERM') return 'kb.pathInvalid'
  return 'kb.scanFailed'
}

/** 登记时归一化目录，后续使用时还需确认根目录没有被替换成链接。 */
function directory(path: string): string {
  if (!isAbsolute(path) || path.includes('\0')) throw kbError('kb.pathInvalid')
  if (!existsSync(path)) throw kbError('kb.pathNotFound')
  const root = realpathSync(path)
  if (!isReadableDirectory(root)) throw kbError('kb.pathInvalid')
  return root
}

/** 仅访问知识源根内未经过符号链接的普通文件，打开后再次比对文件标识。 */
export async function readKnowledgeFile(root: string, path: string, limit?: number) {
  const target = resolve(root, path)
  if (!isInsideDir(root, target)) throw kbError('kb.pathInvalid')
  const before = await lstat(target)
  if (!before.isFile() || relative(target, await realpath(target))) throw kbError('kb.pathInvalid')
  if (limit && before.size > limit) throw kbError('kb.fileTooLarge')
  const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino) throw kbError('kb.pathInvalid')
    if (limit && stat.size > limit) throw kbError('kb.fileTooLarge')
    // 固定本次读取的上限，若写入方同时改动文件则保留上一次完整索引。
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < stat.size) {
      const { bytesRead } = await file.read(bytes, offset, stat.size - offset)
      if (!bytesRead) throw kbError('kb.scanFailed')
      offset += bytesRead
    }
    const after = await file.stat()
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw kbError('kb.scanFailed')
    return { bytes, size: stat.size, mtime: stat.mtime.toISOString() }
  } finally {
    await file.close()
  }
}

/** 在事务外遍历并计算 hash，未变化的文档不重复切分或持有正文。 */
export async function scanDirectory(root: string, includeSubdirs = true, previous = new Map<string, PreviousDoc>()) {
  const docs: ScannedDoc[] = []
  const dirs = ['']
  while (dirs.length) {
    const dir = dirs.pop()!
    const target = join(root, dir)
    if (!isInsideDir(root, target) || relative(target, await realpath(target))) throw kbError('kb.pathInvalid')
    for (const item of await readdir(target, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue
      const path = dir ? dir + '/' + item.name : item.name
      if (item.isDirectory()) {
        if (includeSubdirs && !['.obsidian', '.trash'].includes(item.name.toLowerCase())) dirs.push(path)
      } else if (item.isFile() && /\.md$/i.test(item.name)) {
        try {
          const { bytes, size, mtime } = await readKnowledgeFile(root, path, KB_MAX_BYTES)
          const body = normalizeMarkdown(bytes.toString('utf8'))
          const hash = createHash('sha256').update(body).digest('hex')
          const old = previous.get(path)
          const content = old && !old.missing && old.hash === hash ? undefined : parseMarkdown(body, path)
          // 只有已索引且内容变动的文档可能需要重新定位标注。
          docs.push({ path, hash, size, mtime, content, body: old && content ? body : undefined })
        } catch (error) {
          // 超限文件不入库。其它读取失败不应误判为原文消失。
          if (knowledgeFailure(error) !== 'kb.fileTooLarge') throw error
        }
      }
    }
  }
  return docs
}

/** 用户输入的 SQL 通配符也按字面匹配。 */
function likePattern(text: string) {
  return '%' + text.trim().replace(/[!%_]/g, '!$&') + '%'
}

/** 检索词按空白（含全角空格）拆成多个关键词，去重后最多 8 个，供多词 AND 查询。 */
export function tokenizeQuery(query: string): string[] {
  const seen = new Set<string>()
  const tokens: string[] = []
  for (const raw of query.split(/[\s\u3000]+/)) {
    const token = raw.trim()
    if (!token) continue
    const key = token.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tokens.push(token)
    if (tokens.length >= 8) break
  }
  return tokens
}

export class KnowledgeService {
  readonly marks: MarksRepository
  private readonly scans = new Map<string, Promise<KbScanResult>>()

  constructor(private readonly db: Database.Database, private readonly emit: (event: KbEvent) => void = () => {},
    userData = app.getPath('userData')) {
    this.marks = new MarksRepository(db)
    const path = join(userData, 'knowledge')
    mkdirSync(path, { recursive: true })
    const root = directory(path)
    const now = new Date().toISOString()
    const name = translate(i18nService.getLocale(), 'knowledge.sources.bundled')
    db.prepare(`INSERT INTO kb_sources(id,name,path,kind,created_at,updated_at) VALUES('bundled',?,?,'bundled',?,?)
      ON CONFLICT(id) DO UPDATE SET path=excluded.path,updated_at=excluded.updated_at WHERE path<>excluded.path`)
      .run(name, root, now, now)
  }

  /** 内置目录始终列在前面，停用的源仍可管理。 */
  listSources(): KbSourceDto[] {
    const rows = this.db.prepare(`SELECT ${sourceColumns} FROM kb_sources WHERE deleted_at IS NULL
      ORDER BY kind,created_at,id`).all() as KbSourceDto[]
    return rows.map(row => ({ ...row, enabled: Boolean(row.enabled) }))
  }

  private source(id: string): KbSourceDto {
    const row = this.db.prepare(`SELECT ${sourceColumns} FROM kb_sources WHERE id=? AND deleted_at IS NULL`).get(id) as KbSourceDto | undefined
    if (!row) throw kbError('kb.sourceNotFound')
    return { ...row, enabled: Boolean(row.enabled) }
  }

  /** 登记真实、可读、未重复的本地目录。 */
  addSource(input: KbSourceInput): KbSourceDto {
    const path = directory(input.path)
    if (this.listSources().some(source => !relative(source.path, path))) throw kbError('kb.duplicateSource')
    // 008 未设递归选项列，创建后不可变的非递归范围用独立 ID 前缀持久化。
    const id = (input.includeSubdirs === false ? 'flat-' : '') + randomUUID()
    const now = new Date().toISOString()
    this.db.prepare('INSERT INTO kb_sources(id,name,path,created_at,updated_at) VALUES(?,?,?,?,?)')
      .run(id, input.name, path, now, now)
    this.emit({ scope: 'sources', sourceId: id })
    return this.source(id)
  }

  /** 路径和来源种类不可通过更新接口改写。 */
  updateSource(id: string, patch: KbSourcePatch): KbSourceDto {
    const old = this.source(id)
    this.db.prepare('UPDATE kb_sources SET name=?,enabled=?,updated_at=? WHERE id=?')
      .run(patch.name ?? old.name, Number(patch.enabled ?? old.enabled), new Date().toISOString(), id)
    this.emit({ scope: 'sources', sourceId: id })
    return this.source(id)
  }

  /** 级联清理索引，绝不写入或删除磁盘上的文档。 */
  removeSource(id: string) {
    if (this.source(id).kind === 'bundled') throw kbError('kb.pathInvalid')
    this.db.prepare('DELETE FROM kb_sources WHERE id=?').run(id)
    this.emit({ scope: 'sources', sourceId: id })
    return { id }
  }

  /** 交给系统壳之前确认目录依然存在且指向登记时的真实位置。 */
  sourceDirectory(id = 'bundled'): string {
    const { path } = this.source(id)
    if (relative(path, directory(path))) throw kbError('kb.pathInvalid')
    return path
  }

  /** 多个窗口同时刷新同一来源时共享扫描，避免旧扫描覆盖新结果。 */
  async scanSource(id: string): Promise<KbScanResult> {
    const running = this.scans.get(id)
    if (running) return running
    const source = this.source(id)
    if (!source.enabled) throw kbError('kb.scanFailed')
    const scan = this.scan(source)
    this.scans.set(id, scan)
    try {
      return await scan
    } catch (error) {
      const code = knowledgeFailure(error)
      const now = new Date().toISOString()
      this.db.prepare("UPDATE kb_sources SET last_status='error',last_error=?,last_scan_at=?,updated_at=? WHERE id=?")
        .run(translate(i18nService.getLocale(), `errors.${code}`), now, now, id)
      throw kbError(code)
    } finally {
      this.scans.delete(id)
    }
  }

  private async scan(source: KbSourceDto): Promise<KbScanResult> {
    const id = source.id
    const rows = this.db.prepare('SELECT id,path,hash,missing,size,mtime FROM kb_docs WHERE source_id=?').all(id) as PreviousDoc[]
    const previous = new Map(rows.map(doc => [doc.path, doc]))
    const docs = await scanDirectory(source.path, !id.startsWith('flat-'), previous)
    // 读盘期间窗口可能已移除或停用这个源。
    if (!this.source(id).enabled) throw kbError('kb.scanFailed')
    const plan = planScan(rows, docs)
    const now = new Date().toISOString()
    const sections = this.db.transaction(() => {
      const saveDoc = this.db.prepare(`INSERT INTO kb_docs(id,source_id,path,title,size,mtime,hash,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,size=excluded.size,mtime=excluded.mtime,
          hash=excluded.hash,missing=0,deleted_at=NULL,updated_at=excluded.updated_at`)
      const clear = this.db.prepare('DELETE FROM kb_sections WHERE doc_id=?')
      const insert = this.db.prepare(`INSERT INTO kb_sections(id,doc_id,ordinal,heading,start_line,end_line,body,created_at)
        VALUES(?,?,?,?,?,?,?,?)`)
      for (const doc of [...plan.added, ...plan.updated]) {
        const docId = previous.get(doc.path)?.id ?? randomUUID()
        const { title, sections } = doc.content!
        saveDoc.run(docId, id, doc.path, title, doc.size, doc.mtime, doc.hash, now, now)
        clear.run(docId)
        for (const section of sections) {
          insert.run(randomUUID(), docId, section.ordinal, section.heading, section.startLine, section.endLine, section.body, now)
        }
        if (doc.body !== undefined) this.marks.relocate(docId, doc.body)
      }
      const touch = this.db.prepare('UPDATE kb_docs SET size=?,mtime=?,updated_at=? WHERE id=?')
      for (const doc of plan.unchanged) {
        const old = previous.get(doc.path)!
        if (old.size !== doc.size || old.mtime !== doc.mtime) touch.run(doc.size, doc.mtime, now, old.id)
      }
      const remove = this.db.prepare('UPDATE kb_docs SET missing=1,deleted_at=?,updated_at=? WHERE id=?')
      for (const doc of plan.removed) {
        remove.run(now, now, doc.id)
        clear.run(doc.id)
      }
      const { count } = this.db.prepare(`SELECT count(*) AS count FROM kb_sections k JOIN kb_docs d ON d.id=k.doc_id
        WHERE d.source_id=? AND d.deleted_at IS NULL AND ${countedSection}`).get(id) as { count: number }
      this.db.prepare(`UPDATE kb_sources SET doc_count=?,section_count=?,last_scan_at=?,last_status='ok',
        last_error=NULL,updated_at=? WHERE id=?`).run(docs.length, count, now, now, id)
      return count
    })()
    const result = { added: plan.added.length, updated: plan.updated.length, removed: plan.removed.length,
      unchanged: plan.unchanged.length, sections }
    if (result.added || result.updated || result.removed) this.emit({ scope: 'docs', sourceId: id })
    return result
  }

  /** 无检索词时分页列出文档，不把词条正文发给列表。 */
  listDocs(query: KbDocListQuery = {}): KbDocListResult {
    let from = `${docSources} WHERE ${activeDoc}`
    const params: string[] = []
    if (query.sourceId) {
      from += ' AND s.id=?'
      params.push(query.sourceId)
    }
    // 多词 AND：每个词都要在标题或路径里出现，整串匹配会把「spring 配置」这类输入变成空结果。
    for (const token of tokenizeQuery(query.query ?? '')) {
      from += " AND (d.title LIKE ? ESCAPE '!' OR d.path LIKE ? ESCAPE '!')"
      const pattern = likePattern(token)
      params.push(pattern, pattern)
    }
    const { total } = this.db.prepare(`SELECT count(*) AS total FROM ${from}`).get(...params) as { total: number }
    const rows = this.db.prepare(`SELECT d.id,d.source_id AS sourceId,d.path,d.title,d.size,d.mtime,d.missing,
      d.updated_at AS updatedAt,(SELECT count(*) FROM kb_sections WHERE doc_id=d.id AND ${countedSection}) AS sectionCount
      FROM ${from} ORDER BY d.title COLLATE NOCASE,d.path,d.id LIMIT ? OFFSET ?`)
      .all(...params, query.limit ?? 200, query.offset ?? 0) as KbDocDto[]
    return { items: rows.map(row => ({ ...row, missing: Boolean(row.missing) })), total }
  }

  /** 多词 AND 检索；标题命中的词数越多排得越前，避免整串匹配把多词输入变成空结果。 */
  searchSections({ sourceId, query, limit = 200 }: KbSearchQuery): KbSearchResult {
    const tokens = tokenizeQuery(query)
    if (!tokens.length) return { items: [], total: 0 }
    const patterns = tokens.flatMap(token => { const pattern = likePattern(token); return [pattern, pattern] })
    const match = tokens.map(() => "(k.heading LIKE ? ESCAPE '!' OR k.body LIKE ? ESCAPE '!')").join(' AND ')
    const rank = tokens.map(() => "CASE WHEN k.heading LIKE ? ESCAPE '!' THEN 1 ELSE 0 END").join(' + ')
    const rows = this.db.prepare(`SELECT k.id AS sectionId,k.doc_id AS docId,k.heading,d.title AS docTitle,d.path AS docPath,
      k.start_line AS startLine,k.body,count(*) OVER() AS total
      FROM ${docSources} JOIN kb_sections k ON k.doc_id=d.id
      WHERE ${activeDoc} ${sourceId ? 'AND s.id=?' : ''} AND ${match}
      ORDER BY (${rank}) DESC,d.title,d.path,d.id,k.ordinal LIMIT ?`)
      .all(...(sourceId ? [sourceId] : []), ...patterns, ...tokens.map(likePattern), Math.min(200, limit)) as
        (Omit<KbSectionHit, 'snippet'> & { body: string; total: number })[]
    return { items: rows.map(({ body, total, ...hit }) => ({ ...hit, snippet: snippet(body) })), total: rows[0]?.total ?? 0 }
  }

  /** 文档 ID 是读取原文与本地图片的唯一入口。 */
  docLocation(docId: string) {
    const doc = this.db.prepare(`SELECT d.id,d.title,d.path,s.path AS root FROM ${docSources} WHERE ${activeDoc} AND d.id=?`).get(docId) as
      { id: string; title: string; path: string; root: string } | undefined
    if (!doc || !/\.md$/i.test(doc.path)) throw kbError('kb.docNotFound')
    return doc
  }

  /** 全文从已登记目录按需读取，行号与扫描阶段使用同一归一化规则。 */
  async getDoc(docId: string): Promise<KbDocDetail> {
    const { root, ...doc } = this.docLocation(docId)
    try {
      const { bytes, size, mtime } = await readKnowledgeFile(root, doc.path, KB_MAX_BYTES)
      const sections = this.db.prepare(`SELECT id,heading,CASE WHEN ordinal=0 THEN 1 ELSE 2 END AS level,start_line AS line
        FROM kb_sections WHERE doc_id=? ORDER BY ordinal`).all(docId) as KbDocDetail['sections']
      return { ...doc, size, mtime, body: normalizeMarkdown(bytes.toString('utf8')), sections, marks: this.marks.list(docId) }
    } catch (error) {
      if (knowledgeFailure(error) === 'kb.pathNotFound') throw kbError('kb.docNotFound')
      throw error
    }
  }

  /** 根据不带扩展名的文件名定位 Wiki 目标，支持 [[文件#标题|别名]]。 */
  resolveWikiLink(link: string): { docId: string; sectionId?: string } | null {
    const [path, heading] = link.trim().replace(/^\[\[|\]\]$/g, '').split('|')[0].split('#')
    const name = basename(path.trim().replaceAll('\\', '/')).replace(/\.md$/i, '').toLowerCase()
    if (!name) return null
    const docs = this.db.prepare(`SELECT d.id,d.path FROM ${docSources} WHERE ${activeDoc} ORDER BY d.path,d.id`).all() as { id: string; path: string }[]
    const doc = docs.find(item => basename(item.path).replace(/\.md$/i, '').toLowerCase() === name)
    if (!doc) return null
    if (!heading?.trim()) return { docId: doc.id }
    const section = this.db.prepare('SELECT id FROM kb_sections WHERE doc_id=? AND heading=? COLLATE NOCASE ORDER BY ordinal LIMIT 1')
      .get(doc.id, heading.trim()) as { id: string } | undefined
    return section ? { docId: doc.id, sectionId: section.id } : null
  }

  /** 每次创建独立窗口，拒绝跨文档的定位目标。 */
  openReader(docId: string, sectionId?: string) {
    this.docLocation(docId)
    if (sectionId && !this.db.prepare('SELECT 1 FROM kb_sections WHERE doc_id=? AND id=?').get(docId, sectionId)) {
      throw kbError('kb.docNotFound')
    }
    return { windowId: createReaderWindow(docId, sectionId).id }
  }
}

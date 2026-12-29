import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { app, contextBridge, ipcMain, ipcRenderer } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../src/main/db'
import { m10MarksSql } from '../../src/main/db/migrationSql'
import { registerKnowledgeIpc } from '../../src/main/ipc/knowledge'
import { locateQuote, MarksRepository } from '../../src/main/services/knowledgeMarks'
import type { SeaOfCloudsApi } from '../../src/preload/api'
import type { KbMarkInput } from '../../src/shared/types'

vi.mock('electron', () => ({
  app: { getPath: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn() },
  contextBridge: { exposeInMainWorld: vi.fn() },
  webContents: { getAllWebContents: () => [] },
}))

const cleanup: (() => void)[] = []
afterEach(() => {
  while (cleanup.length) cleanup.pop()!()
  vi.clearAllMocks()
})

/** 使用 Node 内置的真实 SQLite，事务接口与主进程保持一致。 */
function fixture() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys=ON')
  cleanup.push(() => sqlite.close())
  const db = Object.assign(sqlite, {
    memory: true,
    transaction: (work: () => unknown) => () => {
      sqlite.exec('BEGIN')
      try { const value = work(); sqlite.exec('COMMIT'); return value }
      catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
  migrateDatabase(db)
  sqlite.exec(`INSERT INTO kb_sources(id,name,path,created_at,updated_at) VALUES
    ('s1','一','/private/a','',''),('s2','二','/private/b','','');
    INSERT INTO kb_docs(id,source_id,path,title,created_at,updated_at) VALUES
    ('a','s1','笔记/甲.md','甲','',''),('b','s2','乙.md','乙','','');
    INSERT INTO kb_sections(id,doc_id,ordinal,heading,start_line,end_line,body,created_at)
    VALUES('sec','a',1,'标题',2,6,'正文','');`)
  return { db, sqlite, marks: new MarksRepository(db) }
}

const input: KbMarkInput = { docId: 'a', line: 3, quote: '正文', prefix: '前文', style: 'highlight' }

describe('locateQuote', () => {
  it('根据上下文区分重复片段，返回原文起点而非前缀起点', () => {
    const body = '甲正文\n乙正文'
    expect(locateQuote(body, '正文', '乙', 1)).toEqual({ index: 5, stale: false })
    expect(locateQuote(body, '正文', '', 2)).toEqual({ index: 5, stale: false })
    expect(locateQuote(body, '正文', '旧', 1)).toEqual({ index: 1, stale: false })
  })

  it('允许跨行和全文回退，找不到时返回失效状态', () => {
    expect(locateQuote('首行\n甲\n乙', '甲\n乙', '首行\n', 2)).toEqual({ index: 3, stale: false })
    expect(locateQuote('原文', '原文', '已变', 100)).toEqual({ index: 0, stale: false })
    expect(locateQuote('新文', '原文', '', 1)).toEqual({ index: -1, stale: true })
    expect(locateQuote('新文', '', '', 1)).toEqual({ index: -1, stale: true })
  })
})

describe('知识库标注仓储', () => {
  it('009 与内嵌 SQL 逐字一致，重启幂等，重复提交保留 ID 和已有批注', () => {
    const { db, sqlite, marks } = fixture()
    expect(readFileSync('src/main/db/migrations/009_m10_marks.sql', 'utf8')).toBe(m10MarksSql)
    const saved = marks.save({ ...input, note: '重点' })
    expect(saved).toMatchObject({ ...input, sectionId: 'sec', stale: false, color: 'yellow', note: '重点' })
    migrateDatabase(db)
    expect(marks.save(input)).toMatchObject({ id: saved.id, note: '重点' })
    expect(marks.list('a')).toHaveLength(1)
    expect(() => sqlite.exec(`INSERT INTO kb_marks(id,doc_id,line,quote,style,created_at,updated_at)
      VALUES('dup','a',3,'正文','highlight','','')`)).toThrow(/UNIQUE/)
    expect(sqlite.prepare("PRAGMA index_list('kb_marks')").all()).toContainEqual(
      expect.objectContaining({ name: 'idx_kb_marks_doc', unique: 0 }))
  })

  it('仅更新批注、样式和颜色，按行排序，删除后不再可用，文档硬删除级联清理', () => {
    const { sqlite, marks } = fixture()
    const { id, createdAt } = marks.save({ ...input, color: 'red' })
    const changed = marks.save({ ...input, id, line: 9, quote: '伪造', prefix: '其他', note: '新批注' })
    expect(changed).toMatchObject({ ...input, id, createdAt, sectionId: 'sec', color: 'red', note: '新批注' })
    expect(marks.save({ ...input, id, style: 'bold', color: 'orange', note: '' }))
      .toMatchObject({ id, note: '', style: 'bold', color: 'orange' })
    const other = marks.save({ ...input, line: 1 })
    expect(other.sectionId).toBeNull()
    expect(marks.list('a').map(m => m.line)).toEqual([1, 3])
    expect(marks.remove(id)).toEqual({ id })
    expect(() => marks.remove(id)).toThrow('kb.markNotFound')
    expect(() => marks.save({ ...input, id })).toThrow('kb.markNotFound')
    expect(marks.list('a')).toEqual([other])
    sqlite.exec("DELETE FROM kb_docs WHERE id='a'")
    expect(sqlite.prepare('SELECT * FROM kb_marks').all()).toEqual([])
  })

  it('禁止跨文档更新，软删除、缺失或停用的文档不参与读写和导出', () => {
    const { marks, sqlite } = fixture()
    const { id } = marks.save(input)
    expect(() => marks.save({ ...input, id, docId: 'b' })).toThrow('kb.markNotFound')
    expect(marks.list('b')).toEqual([])
    expect(marks.listAll('s2')).toEqual([])
    expect(marks.listAll('s1')).toEqual(marks.list('a'))
    sqlite.exec("UPDATE kb_docs SET deleted_at='now' WHERE id='a'")
    expect(() => marks.list('a')).toThrow('kb.docNotFound')
    expect(() => marks.save(input)).toThrow('kb.docNotFound')
    expect(() => marks.remove(id)).toThrow('kb.markNotFound')
    expect(() => marks.export('a')).toThrow('kb.docNotFound')
    expect(marks.listAll()).toEqual([])
    expect(marks.export().count).toBe(0)
    sqlite.exec("UPDATE kb_docs SET deleted_at=NULL,missing=1 WHERE id='a'")
    expect(() => marks.save({ ...input, id })).toThrow('kb.docNotFound')
    sqlite.exec("UPDATE kb_docs SET missing=0; UPDATE kb_sources SET enabled=0 WHERE id='s1'")
    expect(marks.listAll()).toEqual([])
    expect(() => marks.list('a')).toThrow('kb.docNotFound')
  })

  it('单篇和全部导出按文档分组，省略空批注和源目录', () => {
    const { marks } = fixture()
    marks.save({ ...input, line: 5, style: 'underline', quote: '结尾' })
    marks.save({ ...input, color: 'red', note: '复习' })
    marks.save({ ...input, docId: 'b', style: 'bold' })
    const result = marks.export('a')
    expect(result.count).toBe(2)
    const [header, ...blocks] = result.markdown.split('\n\n')
    expect(header).toMatch(/^# 知识库标注导出 \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
    expect(blocks).toEqual(['## 甲（笔记/甲.md）', '> 第 3 行 · 高亮(红) —— 正文\n批注：复习', '> 第 5 行 · 下划线 —— 结尾'])
    const all = marks.export()
    expect(all.count).toBe(3)
    expect(all.markdown).toContain('## 乙（乙.md）\n\n> 第 3 行 · 加粗 —— 正文')
    expect(all.markdown).not.toContain('/private/')
  })
})

it('preload 与四个 IPC 往返，校验选区与文档，重建索引后重新定位、失效并恢复', async () => {
  const { db } = fixture()
  const dir = mkdtempSync(join(tmpdir(), 'sof-marks-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  vi.mocked(app.getPath).mockReturnValue(dir)
  const service = registerKnowledgeIpc(db)
  const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
  vi.mocked(ipcRenderer.invoke).mockImplementation((channel, ...args) =>
    handlers.get(channel)!({} as Electron.IpcMainInvokeEvent, ...args))
  await import('../../src/preload/index')
  const { knowledge } = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi
  const api = knowledge.marks
  const file = join(dir, 'knowledge', '读书.md')
  const body = '# 读书\r\n## 小节\r\n前文正文'
  writeFileSync(file, body)
  await service.scanSource('bundled')
  const docId = service.listDocs({ sourceId: 'bundled' }).items[0].id
  const data = { ...input, docId }
  expect(await api.list(docId)).toEqual({ ok: true, data: [] })
  expect(await api.save({ ...data, quote: '   ' })).toMatchObject({ ok: false, error: { code: 'kb.markQuoteEmpty' } })
  expect(await api.save({ ...data, quote: '字'.repeat(501) })).toMatchObject({ ok: false, error: { code: 'kb.markTooLong' } })
  expect(await api.save({ ...data, style: 'italic' } as never)).toMatchObject({ ok: false })
  expect(await api.save({ ...data, color: 'blue' } as never)).toMatchObject({ ok: false })
  expect(await api.save({ ...data, line: 0 })).toMatchObject({ ok: false })
  expect(await api.save({ ...data, docId: 'unknown' })).toMatchObject({ error: { code: 'kb.docNotFound' } })
  expect(await api.save({ ...data, id: 'unknown' })).toMatchObject({ error: { code: 'kb.markNotFound' } })
  const saved = await api.save({ ...data, color: 'orange', note: '阅读' })
  if (!saved.ok) throw new Error(saved.error.code)
  const { id } = saved.data
  expect(await api.list(docId)).toEqual({ ok: true, data: [saved.data] })
  expect(await api.export({ docId })).toMatchObject({ ok: true, data: { count: 1, markdown: expect.stringContaining('高亮(橙)') } })
  expect(readFileSync(file, 'utf8')).toBe(body)
  for (const [text, stale] of [['前文正文', false], ['删去原句', true], ['前文正文', false]] as const) {
    writeFileSync(file, '# 读书\n\n## 变化\n' + text)
    await service.scanSource('bundled')
    const doc = await knowledge.getDoc(docId)
    if (!doc.ok) throw new Error(doc.error.code)
    expect(doc.data.marks).toMatchObject([{ id, line: 4, note: '阅读', stale, sectionId: stale ? null : doc.data.sections[1].id }])
  }
  expect(await api.remove(id)).toEqual({ ok: true, data: { id } })
  expect(await api.remove(id)).toMatchObject({ error: { code: 'kb.markNotFound' } })
  expect(await api.export({})).toMatchObject({ ok: true, data: { count: 0 } })
})

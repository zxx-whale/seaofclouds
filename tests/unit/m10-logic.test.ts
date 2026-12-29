import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type Database from 'better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { app, BrowserWindow, contextBridge, ipcMain, ipcRenderer, protocol, shell } from 'electron'
import { migrateDatabase } from '../../src/main/db'
import { initialMigrationSql, m10KnowledgeSql, m10KbV2Sql } from '../../src/main/db/migrationSql'
import { registerKnowledgeIpc } from '../../src/main/ipc/knowledge'
import { KnowledgeService, tokenizeQuery } from '../../src/main/services/knowledgeService'
import { kbImageResponse, registerKbProtocol, registerKbScheme } from '../../src/main/services/kbProtocol'
import { createReaderWindow } from '../../src/main/window'
import type { SeaOfCloudsApi } from '../../src/preload/api'
import { KB_EVENT, KB_FIND_EVENT, M10_CHANNELS } from '../../src/shared/constants'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(), getAppPath: () => process.cwd() },
  BrowserWindow: vi.fn(),
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcMain: { handle: vi.fn() },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
  webContents: { getAllWebContents: () => [] },
  shell: { openPath: vi.fn(async () => ''), openExternal: vi.fn(async () => {}) },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
}))

const cleanup: (() => void)[] = []
afterEach(() => {
  while (cleanup.length) cleanup.pop()!()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

/** 原生模块按 Electron ABI 构建，单测用 Node 内置 SQLite 执行真实迁移和事务。 */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sof-m10-'))
  vi.mocked(app.getPath).mockReturnValue(dir)
  const sqlite = new DatabaseSync(':memory:')
  const db = Object.assign(sqlite, {
    memory: true,
    transaction: (work: () => unknown) => () => {
      sqlite.exec('BEGIN')
      try { const value = work(); sqlite.exec('COMMIT'); return value }
      catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
  cleanup.push(() => { sqlite.close(); rmSync(dir, { recursive: true, force: true }) })
  migrateDatabase(db)
  const emit = vi.fn()
  return { dir, db, sqlite, emit, service: new KnowledgeService(db, emit) }
}

describe('M10 数据迁移和索引', () => {
  it('迁移文件和内嵌 SQL 逐字一致，008 清除旧索引与知识源密文，保留提供商密文和外键', () => {
    expect(readFileSync('src/main/db/migrations/007_m10_knowledge.sql', 'utf8')).toBe(m10KnowledgeSql)
    expect(readFileSync('src/main/db/migrations/008_m10_kb_v2.sql', 'utf8')).toBe(m10KbV2Sql)
    const db = new DatabaseSync(':memory:')
    try {
      db.exec(initialMigrationSql)
      db.exec(`INSERT INTO providers(id,name,kind,protocol,created_at,updated_at) VALUES('p','n','k','p','','');
        INSERT INTO provider_secrets VALUES('p','existing','');`)
      db.exec(m10KnowledgeSql)
      db.exec(`INSERT INTO kb_sources(id,type,name,created_at,updated_at) VALUES('s','llm-wiki','n','','');
        INSERT INTO provider_secrets VALUES('kb:s','old','');
        INSERT INTO kb_entries(id,source_id,path,title,created_at,updated_at) VALUES('e','s','a.md','a','','');`)
      db.exec(m10KbV2Sql)
      expect(db.prepare('SELECT provider_id,ciphertext FROM provider_secrets').all()).toEqual([{ provider_id: 'p', ciphertext: 'existing' }])
      expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'kb_%' ORDER BY name").all())
        .toEqual(['kb_docs', 'kb_sections', 'kb_sources'].map(name => ({ name })))
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      expect(() => db.exec("INSERT INTO provider_secrets VALUES('kb:s','x','')")).toThrow()
      db.exec("DELETE FROM providers WHERE id='p'")
      expect(db.prepare('SELECT * FROM provider_secrets').all()).toEqual([])
    } finally { db.close() }
  })

  it('内置源自动登记且不能移除，真实路径去重，显式关闭递归的源重启后仍忽略子目录', async () => {
    const { service, dir, db } = fixture()
    const [bundled] = service.listSources()
    expect(bundled).toMatchObject({ kind: 'bundled', path: join(dir, 'knowledge'), enabled: true })
    expect(existsSync(bundled.path)).toBe(true)
    expect(() => service.removeSource(bundled.id)).toThrow('kb.pathInvalid')
    expect(() => service.addSource({ name: '空', path: 'relative' })).toThrow('kb.pathInvalid')
    expect(() => service.addSource({ name: '空', path: join(dir, 'missing') })).toThrow('kb.pathNotFound')
    const path = join(dir, '目录')
    mkdirSync(join(path, 'sub'), { recursive: true })
    writeFileSync(join(path, 'sub', 'b.md'), '## 二')
    writeFileSync(join(path, 'a.md'), '## 一')
    expect(() => service.addSource({ name: '文件', path: join(path, 'a.md') })).toThrow('kb.pathInvalid')
    const source = service.addSource({ name: '知识源', path, includeSubdirs: false })
    expect(() => service.addSource({ name: '重复', path: join(path, 'sub', '..') })).toThrow('kb.duplicateSource')
    const next = new KnowledgeService(db)
    expect(next.listSources()).toHaveLength(2)
    expect((await next.scanSource(source.id)).added).toBe(1)
    expect(next.updateSource(source.id, { name: '更新', enabled: false })).toMatchObject({ enabled: false, name: '更新' })
    expect(next.listDocs().total).toBe(0)
    next.removeSource(source.id)
    expect(existsSync(join(path, 'a.md'))).toBe(true)
    expect(db.prepare('SELECT count(*) n FROM kb_sections').get()).toMatchObject({ n: 0 })
  })

  it('真实目录、来源过滤、标题优先、字面 LIKE、Wiki 定位、全文与缺失恢复', async () => {
    const { service, dir, db, emit } = fixture()
    const path = join(dir, '文档')
    mkdirSync(path)
    const source = service.addSource({ name: '资料', path })
    const file = join(path, '框架.md')
    const body = '# 框架指南\n引言\n## 甲\n自动配置 100%_!\n## **自动配置**\n### 小节\n正文'
    writeFileSync(file, '\uFEFF' + body.replaceAll('\n', '\r\n'))
    writeFileSync(join(path, '单篇.md'), '# 标题\n只有一篇')
    expect(await service.scanSource(source.id)).toEqual({ added: 2, updated: 0, removed: 0, unchanged: 0, sections: 3 })
    expect(emit).toHaveBeenCalledWith({ scope: 'docs', sourceId: source.id })
    expect(service.listSources().find(s => s.id === source.id)).toMatchObject({ docCount: 2, sectionCount: 3, lastStatus: 'ok' })
    expect(service.listDocs({ sourceId: 'bundled' }).total).toBe(0)
    expect(service.listDocs({ limit: 1, offset: 1 })).toMatchObject({ total: 2, items: [expect.any(Object)] })
    const [doc] = service.listDocs({ query: '框架' }).items
    expect(doc).toMatchObject({ title: '框架指南', path: '框架.md', sectionCount: 2, missing: false })
    const hits = service.searchSections({ sourceId: source.id, query: '自动配置', limit: 1 })
    expect(hits).toMatchObject({ total: 2, items: [{ heading: '自动配置', docId: doc.id, startLine: 5, snippet: '小节 正文' }] })
    expect(service.searchSections({ query: '%_!' }).items[0]).toMatchObject({ startLine: 3, heading: '甲' })
    expect(service.searchSections({ query: '引言' }).items[0]).toMatchObject({ startLine: 1, heading: '' })
    expect(service.resolveWikiLink('[[笔记/框架.md#自动配置|链接]]')).toEqual({ docId: doc.id, sectionId: hits.items[0].sectionId })
    expect(service.resolveWikiLink('不存在')).toBeNull()
    const detail = await service.getDoc(doc.id)
    expect(detail.body).toBe(body)
    expect(detail.sections.map(s => [s.heading, s.level, s.line])).toEqual([['', 1, 1], ['甲', 2, 3], ['自动配置', 2, 5]])
    writeFileSync(file, body)
    expect((await service.scanSource(source.id)).unchanged).toBe(2)
    expect((await service.getDoc(doc.id)).sections).toEqual(detail.sections)
    writeFileSync(file, '## 新标题\n新内容')
    expect((await service.scanSource(source.id)).updated).toBe(1)
    expect(service.searchSections({ query: '自动配置' }).total).toBe(0)
    renameSync(file, join(dir, '移出.md'))
    await expect(service.getDoc(doc.id)).rejects.toThrow('kb.docNotFound')
    expect((await service.scanSource(source.id)).removed).toBe(1)
    expect(db.prepare('SELECT missing,deleted_at FROM kb_docs WHERE id=?').get(doc.id)).toMatchObject({ missing: 1, deleted_at: expect.any(String) })
    expect((await service.scanSource(source.id)).removed).toBe(0)
    expect(service.listDocs().total).toBe(1)
    renameSync(join(dir, '移出.md'), file)
    expect((await service.scanSource(source.id)).updated).toBe(1)
    expect((await service.getDoc(doc.id)).body).toBe('## 新标题\n新内容')
  })

  it('失败整轮回滚，源状态可恢复，扫描中移除源不能写回', async () => {
    const { service, dir, sqlite } = fixture()
    const path = join(dir, '知识')
    mkdirSync(path)
    const { id } = service.addSource({ name: '资料', path })
    writeFileSync(join(path, 'a.md'), '## 1\n## 2')
    sqlite.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON kb_sections WHEN NEW.ordinal=2
      BEGIN SELECT RAISE(ABORT,'rollback'); END`)
    await expect(service.scanSource(id)).rejects.toThrow('kb.scanFailed')
    expect(service.listDocs().items).toEqual([])
    expect(service.listSources().find(s => s.id === id)).toMatchObject({ lastStatus: 'error', docCount: 0 })
    sqlite.exec('DROP TRIGGER fail_second')
    expect(await service.scanSource(id)).toMatchObject({ added: 1, sections: 2 })
    const scan = service.scanSource(id)
    service.removeSource(id)
    await expect(scan).rejects.toThrow('kb.sourceNotFound')
    expect(service.listDocs().total).toBe(0)
  })

  it('搜索总数不被 200 条上限截断', async () => {
    const { service } = fixture()
    const [source] = service.listSources()
    writeFileSync(join(source.path, 'hits.md'), Array.from({ length: 205 }, (_, i) => '## 结果 ' + i).join('\n'))
    await service.scanSource(source.id)
    const hits = service.searchSections({ query: '结果', limit: 300 })
    expect(hits.items).toHaveLength(200)
    expect(hits.total).toBe(205)
  })

  it('多词检索按空白拆词做 AND，标题命中排在前', async () => {
    const { service } = fixture()
    const [source] = service.listSources()
    writeFileSync(join(source.path, 'multi.md'), [
      '## Spring 自动配置',
      '自动配置的原理是条件注解筛选。',
      '## 无关章节',
      '完全不相关的内容。',
    ].join('\n'))
    await service.scanSource(source.id)
    // 两个词分别落在标题与正文，仍算命中；不相关的章节被 AND 排除
    expect(service.searchSections({ query: 'spring 条件' }).items.map(i => i.heading)).toEqual(['Spring 自动配置'])
    // 全角空格也算分隔
    expect(service.searchSections({ query: 'Spring　自动' }).total).toBe(1)
    // 任一词不命中则整条不命中
    expect(service.searchSections({ query: 'spring 不存在的词' }).total).toBe(0)
    // 标题命中排在仅正文命中的前面
    expect(service.searchSections({ query: '自动配置' }).items[0].heading).toBe('Spring 自动配置')
  })
})

it('图片从原文同目录或源根读取，拒绝越界、目录链接、非法扩展名、无效文档', async () => {
  const { service, dir } = fixture()
  const [source] = service.listSources()
  const folder = join(source.path, '子目录')
  mkdirSync(folder)
  writeFileSync(join(folder, 'doc.md'), '## 章节')
  writeFileSync(join(folder, '图 1.PNG'), 'png')
  writeFileSync(join(source.path, '图.gif'), 'gif')
  writeFileSync(join(dir, 'outside.jpg'), 'outside')
  writeFileSync(join(folder, 'bad.svg'), '<svg/>')
  symlinkSync(dir, join(folder, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  await service.scanSource(source.id)
  registerKbScheme()
  registerKbProtocol(service)
  expect(protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith([{ scheme: 'sof-kb', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
  expect(protocol.handle).toHaveBeenCalledWith('sof-kb', expect.any(Function))
  const base = 'sof-kb://doc/' + service.listDocs().items[0].id + '/'
  const image = await kbImageResponse(service, base + encodeURIComponent('图 1.PNG'))
  expect(image.status).toBe(200)
  expect(image.headers.get('content-type')).toBe('image/png')
  expect(await image.text()).toBe('png')
  expect((await kbImageResponse(service, base + '图.gif')).status).toBe(200)
  for (const rel of ['bad.svg', 'link/outside.jpg', '../../outside.jpg', '..%5Coutside.jpg', '%2foutside.jpg', '%XX.png', 'doc.md', 'missing.jpg']) {
    expect((await kbImageResponse(service, base + rel)).status).toBe(404)
  }
  expect((await kbImageResponse(service, 'sof-kb://doc/unknown/图.gif')).status).toBe(404)
})

/** 用两个独立窗口替身检查路由编码、生产文件加载和原生查找隔离。 */
function mockReader(id: number) {
  return {
    id, once: vi.fn(), removeMenu: vi.fn(), loadURL: vi.fn(), loadFile: vi.fn(),
    webContents: Object.assign(new EventEmitter(), {
      setWindowOpenHandler: vi.fn(), send: vi.fn(), isDestroyed: () => false,
      findInPage: vi.fn(() => id), stopFindInPage: vi.fn(),
    }),
  }
}

it('同一文档允许重复打开，开发 URL 和生产 hash 都带定位参数', () => {
  const first = mockReader(1)
  const second = mockReader(2)
  vi.mocked(BrowserWindow).mockImplementationOnce(() => first as unknown as BrowserWindow)
    .mockImplementationOnce(() => second as unknown as BrowserWindow)
  vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173/')
  expect(createReaderWindow('a&b', 'c/d').id).toBe(1)
  expect(first.loadURL).toHaveBeenCalledWith('http://localhost:5173/#/reader?doc=a%26b&section=c%2Fd')
  vi.stubEnv('ELECTRON_RENDERER_URL', '')
  expect(createReaderWindow('a&b').id).toBe(2)
  expect(second.loadFile).toHaveBeenCalledWith(expect.stringMatching(/index\.html$/), { hash: '/reader?doc=a%26b' })
  // 阅读窗口宽度必须 ≥ 960，否则 CSS 会把左目录折叠成顶部横条，两栏阅读体验丢失。
  expect(BrowserWindow).toHaveBeenCalledWith(expect.objectContaining({
    width: 1080, height: 820, autoHideMenuBar: true, webPreferences: expect.objectContaining({ sandbox: true, nodeIntegration: false, contextIsolation: true }),
  }))
})

it('17 通道从 preload 往返，内置目录刷新、打开目录、校验外链、按发送窗口查找和取消订阅', async () => {
  const { db, dir } = fixture()
  registerKnowledgeIpc(db)
  const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls)
  expect(handlers.size).toBe(17)
  expect([...handlers.keys()].sort()).toEqual(Object.values(M10_CHANNELS).sort())
  const first = mockReader(1).webContents
  const second = mockReader(2).webContents
  let sender = first
  vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) =>
    handlers.get(channel)!({ sender } as unknown as Electron.IpcMainInvokeEvent, ...args))
  await import('../../src/preload/index')
  const api = (vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0][1] as SeaOfCloudsApi).knowledge
  writeFileSync(join(dir, 'knowledge', '新文档.md'), '## 新词条')
  expect(await api.sources.list()).toMatchObject({ ok: true, data: [{ kind: 'bundled', docCount: 1 }] })
  const docs = await api.docs.list()
  if (!docs.ok) throw new Error(docs.error.code)
  const docId = docs.data.items[0].id
  expect(await api.getDoc(docId)).toMatchObject({ ok: true, data: { body: '## 新词条' } })
  expect(await api.search({ query: '新词条' })).toMatchObject({ ok: true, data: { total: 1 } })
  expect(await api.search({ query: 'a', limit: 201 })).toMatchObject({ ok: false })
  expect(await api.sources.update('bundled', { path: dir } as never)).toMatchObject({ ok: false })
  expect(await api.openDir()).toMatchObject({ ok: true, data: { opened: true } })
  expect(shell.openPath).toHaveBeenCalledWith(join(dir, 'knowledge'))
  for (const href of ['file:///C:/file.md', 'javascript:alert(1)', 'mailto:a@b', 'http://']) {
    expect(await api.openLink(href)).toMatchObject({ ok: false, error: { code: 'kb.unsupportedLink' } })
  }
  expect(shell.openExternal).not.toHaveBeenCalled()
  expect(await api.openLink('https://example.org/docs')).toMatchObject({ ok: true })
  expect(shell.openExternal).toHaveBeenCalledWith('https://example.org/docs')
  vi.mocked(BrowserWindow).mockImplementationOnce(() => mockReader(7) as unknown as BrowserWindow)
  expect(await api.openReader(docId)).toEqual({ ok: true, data: { windowId: 7 } })
  expect(await api.openReader(docId, 'invalid')).toMatchObject({ ok: false, error: { code: 'kb.docNotFound' } })
  await api.find({ text: '新' })
  await api.find({ text: '新', forward: false, findNext: true })
  expect(first.findInPage).toHaveBeenLastCalledWith('新', { forward: false, findNext: true })
  expect(first.listenerCount('found-in-page')).toBe(1)
  sender = second
  await api.find({ text: '章节' })
  first.emit('found-in-page', {}, { matches: 3, activeMatchOrdinal: 2, requestId: 1 })
  expect(first.send).toHaveBeenCalledWith(KB_FIND_EVENT, { matches: 3, activeMatchOrdinal: 2 })
  expect(second.send).not.toHaveBeenCalled()
  await api.findStop()
  expect(second.stopFindInPage).toHaveBeenCalledWith('clearSelection')
  second.emit('found-in-page', {}, { matches: 2, activeMatchOrdinal: 1, requestId: 2 })
  expect(second.send).not.toHaveBeenCalled()
  api.onUpdated(vi.fn())()
  api.onFind(vi.fn())()
  for (const event of [KB_EVENT, KB_FIND_EVENT]) {
    expect(ipcRenderer.on).toHaveBeenCalledWith(event, expect.any(Function))
    expect(ipcRenderer.removeListener).toHaveBeenCalledWith(event, expect.any(Function))
  }
})

describe('m10 检索词拆解', () => {
  it('按空白与全角空格拆词、去重、限制 8 个', () => {
    expect(tokenizeQuery('  spring  　配置  ')).toEqual(['spring', '配置'])
    expect(tokenizeQuery('Spring spring SPRING')).toEqual(['Spring'])
    expect(tokenizeQuery('   ')).toEqual([])
    expect(tokenizeQuery(Array.from({ length: 12 }, (_, i) => 't' + i).join(' '))).toHaveLength(8)
  })
})

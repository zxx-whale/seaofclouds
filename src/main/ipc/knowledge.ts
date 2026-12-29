import type Database from 'better-sqlite3'
import { ipcMain, shell, webContents, type WebContents } from 'electron'
import { z } from 'zod'
import { KB_EVENT, KB_FIND_EVENT, M10_CHANNELS as channels } from '../../shared/constants'
import {
  kbDocGetSchema, kbDocListSchema, kbFindSchema, kbMarkSaveSchema, kbOpenReaderSchema, kbSearchSchema,
  kbSourceAddSchema, kbSourcePatchSchema,
} from '../../shared/schemas'
import type { AppErrorCode } from '../../shared/types'
import { fail, ok } from '../services/apiResult'
import { kbError, knowledgeFailure, KnowledgeService } from '../services/knowledgeService'

/** 仅允许绝对 HTTP(S) URL，传给系统的是已解析并规范化的地址。 */
const linkSchema = z.object({
  href: z.string().trim().url().regex(/^https?:\/\//i).transform(value => new URL(value).href),
}).strict()

export function registerKnowledgeIpc(db: Database.Database): KnowledgeService {
  const service = new KnowledgeService(db, event => {
    for (const contents of webContents.getAllWebContents()) {
      if (!contents.isDestroyed()) contents.send(KB_EVENT, event)
    }
  })

  /** 主进程边界按通道校验整组参数，外部只接收业务错误码。 */
  function handle<T extends unknown[]>(channel: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    work: (sender: WebContents, ...args: T) => unknown,
    invalid: AppErrorCode | ((error: z.ZodError) => AppErrorCode) = 'kb.scanFailed') {
    ipcMain.handle(channel, async (event, ...args) => {
      const parsed = schema.safeParse(args)
      if (!parsed.success) return fail(typeof invalid === 'function' ? invalid(parsed.error) : invalid)
      try {
        return ok(await work(event.sender, ...parsed.data))
      } catch (error) {
        return fail(knowledgeFailure(error))
      }
    })
  }

  const id = z.string().trim().min(1)
  handle(channels.sourcesList, z.tuple([]), async () => {
    // 页面刷新会先列出来源。只自动刷新内置目录，外部目录由「重新索引」触发。
    if (service.listSources().some(source => source.kind === 'bundled' && source.enabled)) {
      // 扫描失败已记录在源状态，不应导致所有外部目录都无法显示。
      await service.scanSource('bundled').catch(() => undefined)
    }
    return service.listSources()
  })
  handle(channels.sourceAdd, z.tuple([kbSourceAddSchema]), (_, input) => service.addSource(input), 'kb.pathInvalid')
  handle(channels.sourceUpdate, z.tuple([id, kbSourcePatchSchema]), (_, key, patch) => service.updateSource(key, patch), 'kb.pathInvalid')
  handle(channels.sourceRemove, z.tuple([id]), (_, key) => service.removeSource(key), 'kb.sourceNotFound')
  handle(channels.sourceScan, z.tuple([id]), (_, key) => service.scanSource(key), 'kb.sourceNotFound')
  handle(channels.openDir, z.union([z.tuple([]), z.tuple([id.optional()])]), async (_, key?: string) => {
    const error = await shell.openPath(service.sourceDirectory(key))
    if (error) throw kbError('kb.pathInvalid')
    return { opened: true }
  }, 'kb.sourceNotFound')
  handle(channels.docsList, z.tuple([kbDocListSchema]), (_, query) => service.listDocs(query))
  handle(channels.search, z.tuple([kbSearchSchema]), (_, query) => service.searchSections(query))
  handle(channels.docGet, z.tuple([kbDocGetSchema]), (_, input) => service.getDoc(input.docId), 'kb.docNotFound')
  handle(channels.marksList, z.tuple([id]), (_, docId) => service.marks.list(docId), 'kb.docNotFound')
  handle(channels.marksSave, z.tuple([kbMarkSaveSchema]), (_, input) => service.marks.save(input), error => {
    const issue = error.issues[0]
    switch (issue.path[1]) {
      case 'quote': return issue.message === 'kb.markTooLong' ? 'kb.markTooLong' : 'kb.markQuoteEmpty'
      case 'docId': return 'kb.docNotFound'
      case 'id': return 'kb.markNotFound'
      default: return 'kb.scanFailed'
    }
  })
  handle(channels.marksRemove, z.tuple([id]), (_, key) => service.marks.remove(key), 'kb.markNotFound')
  handle(channels.marksExport, z.tuple([kbDocGetSchema.partial()]), (_, input) =>
    service.marks.export(input.docId), 'kb.docNotFound')
  handle(channels.openReader, z.tuple([kbOpenReaderSchema]), (_, input) =>
    service.openReader(input.docId, input.sectionId), 'kb.docNotFound')
  handle(channels.openLink, z.tuple([linkSchema]), async (_, { href }) => {
    await shell.openExternal(href)
    return { opened: true }
  }, 'kb.unsupportedLink')

  // 一个窗口只绑定一次，过期请求以及停止后的事件不能覆盖另一次查找的计数。
  const requests = new WeakMap<WebContents, number | null>()
  handle(channels.find, z.tuple([kbFindSchema]), (sender, { text, forward = true, findNext = false }) => {
    if (!requests.has(sender)) {
      sender.on('found-in-page', (_, { requestId, matches, activeMatchOrdinal }) => {
        if (requests.get(sender) === requestId && !sender.isDestroyed()) {
          sender.send(KB_FIND_EVENT, { matches, activeMatchOrdinal })
        }
      })
    }
    requests.set(sender, sender.findInPage(text, { forward, findNext }))
    return { ok: true }
  })
  handle(channels.findStop, z.tuple([]), sender => {
    if (requests.has(sender)) requests.set(sender, null)
    sender.stopFindInPage('clearSelection')
    return { ok: true }
  })
  return service
}

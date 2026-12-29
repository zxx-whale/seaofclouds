import { protocol } from 'electron'
import { dirname, extname, join, resolve } from 'node:path'
import { type KnowledgeService, knowledgeFailure, readKnowledgeFile } from './knowledgeService'
import { isInsideDir } from './readmeParser'

const imageTypes = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif'],
])

/** Electron 要求特权协议在 app ready 前一次性注册。 */
export function registerKbScheme(): void {
  protocol.registerSchemesAsPrivileged([{
    scheme: 'sof-kb',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  }])
}

/** 仅按文档 ID 寻址。优先找同目录图片，再尝试相对知识源根的附件路径。 */
export async function kbImageResponse(service: KnowledgeService, url: string): Promise<Response> {
  const missing = () => new Response(null, { status: 404 })
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'sof-kb:' || parsed.host !== 'doc' || parsed.username || parsed.password) return missing()
    const [, id, ...parts] = parsed.pathname.split('/').map(decodeURIComponent)
    if (!id || !parts.length || parts.some(part => !part || part === '.' || part === '..' || /[\\/:\0]/.test(part))) {
      return missing()
    }
    const type = imageTypes.get(extname(parts[parts.length - 1]).toLowerCase())
    if (!type) return missing()
    const { path, root } = service.docLocation(id)
    for (const dir of new Set([dirname(path), '.'])) {
      const file = join(dir, ...parts)
      if (!isInsideDir(root, resolve(root, file))) return missing()
      try {
        const { bytes } = await readKnowledgeFile(root, file)
        return new Response(bytes, { headers: {
          'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
        } })
      } catch (error) {
        if (knowledgeFailure(error) !== 'kb.pathNotFound') return missing()
      }
    }
  } catch {
    // 格式错误、文档已移除或链接越界时不向页面暴露文件系统信息。
  }
  return missing()
}

/** 默认会话处理图片请求，不通过 IPC 携带二进制附件。 */
export function registerKbProtocol(service: KnowledgeService): void {
  protocol.handle('sof-kb', request => kbImageResponse(service, request.url))
}

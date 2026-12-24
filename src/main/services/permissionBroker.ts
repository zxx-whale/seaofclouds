import { randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { once } from 'node:events'
import type Database from 'better-sqlite3'
import { z } from 'zod'
import type { DemandDto, PermissionDto, PermissionResult } from '../../shared/types'
import { type AttemptLog, redact } from './demandLog'
import { DemandError } from './demandMachine'

const requestSchema = z.object({ tool: z.string().min(1), input: z.record(z.unknown()) })
type Input = Record<string, unknown>

function targets(input: Input) {
  return [input.file_path, input.path, input.notebook_path, input.target, ...(Array.isArray(input.paths) ? input.paths : [])]
    .filter((value): value is string => typeof value === 'string' && Boolean(value))
}

function outside(root: string, target: string) {
  let path = resolve(root, target)
  while (!existsSync(path) && dirname(path) !== path) path = dirname(path)
  const local = relative(realpathSync(root), realpathSync(path))
  return isAbsolute(local) || /^\.\.(?:[\\/]|$)/.test(local)
}

/** 只免审已知只读工具，未知写入和新建文件均要求确认。 */
export function classifyRisk(root: string, tool: string, input: Input): PermissionDto['riskType'] | null {
  if (['Read', 'Glob', 'Grep'].includes(tool)) return null
  const paths = targets(input)
  if (paths.some(p => outside(root, p))) return 'outsideProject'
  if (/delete|remove|unlink/i.test(tool) || /(?:^|[\s;&|/])(?:rm|rmdir|del|erase|remove-item|unlink)(?:\s|$)/i.test(String(input.command))) return 'delete'
  if (/bash|shell|^cmd$/i.test(tool)) return 'systemCommand'
  if (/^(Edit|MultiEdit|NotebookEdit)$/i.test(tool) || paths.some(p => existsSync(resolve(root, p)))) return 'overwrite'
  return 'unknown'
}

type Status = PermissionResult['status']
type Pending = { request: PermissionDto; finish: (status: Status) => PermissionResult }

export class PermissionBroker {
  private readonly pending = new Map<string, Pending>()
  private readonly servers = new Map<string, Server>()

  constructor(private db: Database.Database, private notify: (request: PermissionDto) => void) {}

  respond(id: string, allowed: boolean) {
    const entry = this.pending.get(id)
    if (!entry) throw new DemandError('permission.notFound')
    return entry.finish(allowed ? 'ALLOWED' : 'DENIED')
  }

  private ask(p: PermissionDto, log: AttemptLog): Promise<boolean> {
    this.db.prepare(`INSERT INTO permission_requests
      (id,demand_id,attempt_id,risk_type,operation,command,target_paths_json,agent_name,status,requested_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(p.id, p.demandId, p.attemptId, p.riskType, p.operation, p.command,
        JSON.stringify(p.targetPaths), p.agentName, p.status, p.requestedAt, p.expiresAt)
    return new Promise(resolveRequest => {
      const deadline = Date.parse(p.expiresAt)
      const finish = (decision: Status): PermissionResult => {
        const status = Date.now() >= deadline ? 'TIMEOUT' : decision
        clearTimeout(timer)
        this.pending.delete(p.id)
        try {
          this.db.prepare("UPDATE permission_requests SET status=?, responded_at=? WHERE id=? AND status='PENDING'")
            .run(status, new Date().toISOString(), p.id)
          log.app(status === 'ALLOWED' ? 'permissionAllowed' : status === 'TIMEOUT' ? 'permissionTimeout' : 'permissionDenied',
            status === 'ALLOWED' ? 'info' : 'warn')
          resolveRequest(status === 'ALLOWED')
        } catch { resolveRequest(false); return { id: p.id, status: 'DENIED' } }
        return { id: p.id, status }
      }
      const timer = setTimeout(() => finish('TIMEOUT'), Math.max(0, deadline - Date.now()))
      this.pending.set(p.id, { request: p, finish })
      this.notify(p)
    })
  }

  /** 独立于 HTTP 传输层的审批逻辑。 */
  async authorize(d: DemandDto, log: AttemptLog, tool: string, input: Input, timeout: number, token: string) {
    const riskType = classifyRisk(d.projectPath, tool, input)
    const clean = (value: string) => redact(value, token)
    if (!riskType) {
      log.app('permissionAllowed')
      return true
    }
    return this.ask({
      id: randomUUID(), demandId: d.id, attemptId: log.attemptId, riskType, operation: clean(tool),
      command: clean(typeof input.command === 'string' ? input.command : ''),
      targetPaths: targets(input).map(clean), agentName: d.agentName, status: 'PENDING',
      requestedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + timeout).toISOString(),
    }, log)
  }

  /** 每次执行独立端口与随机令牌。关闭后即使请求刚读完也不得再弹窗。 */
  async open(d: DemandDto, log: AttemptLog, timeout = 300000) {
    const { attemptId } = log
    const token = randomBytes(32).toString('hex')
    const server = createServer(async (req, res) => {
      res.setHeader('Connection', 'close')
      try {
        if (req.method !== 'POST' || req.url !== '/' || req.headers.authorization !== 'Bearer ' + token) {
          res.writeHead(403).end()
          return
        }
        let body = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          body += chunk
          if (body.length > 4194304) throw new Error()
        }
        if (!this.servers.has(attemptId)) throw new Error()
        const { tool, input } = requestSchema.parse(JSON.parse(body))
        const allowed = await this.authorize(d, log, tool, input, timeout, token)
        res.end(JSON.stringify({ allowed }))
      } catch { res.writeHead(400).end() }
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') { server.close(); throw new Error() }
    this.servers.set(attemptId, server)
    return { SOF_PERMISSION_URL: 'http://127.0.0.1:' + addr.port, SOF_PERMISSION_TOKEN: token }
  }

  close(attemptId: string) {
    const server = this.servers.get(attemptId)
    this.servers.delete(attemptId)
    for (const p of this.pending.values()) if (p.request.attemptId === attemptId) p.finish('DENIED')
    server?.close()
    server?.closeAllConnections()
  }

  /** 窗口初次加载或重新加载后补发尚未处理的请求，保持原截止时间。 */
  replay() {
    for (const p of this.pending.values()) this.notify(p.request)
  }

  shutdown() {
    for (const id of this.servers.keys()) this.close(id)
    for (const p of this.pending.values()) p.finish('DENIED')
  }
}

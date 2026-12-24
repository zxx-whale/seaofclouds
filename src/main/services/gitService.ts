import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readdir, rmdir, lstat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { FileChangeDto } from '../../shared/types'
import { DemandError } from './demandMachine'

const run = promisify(execFile)
async function git(cwd: string, args: string[], index?: string) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
  const result = await run('git', ['--literal-pathspecs', ...args], {
    cwd, windowsHide: true, timeout: 10000, maxBuffer: 32 * 1024 * 1024,
    env: index ? { ...env, GIT_INDEX_FILE: index } : env,
  })
  return result.stdout
}

export async function detectGitBranch(path: string) {
  try { return (await git(path, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || null }
  catch { return null }
}

export async function head(path: string) {
  try { return (await git(path, ['rev-parse', '--verify', 'HEAD'])).trim() }
  catch { return null }
}

/** 独立索引记录工作树，保留用户暂存区，支持未跟踪文件和无首个提交的仓库。 */
async function withIndex<T>(path: string, work: (index: string) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), 'sof-index-'))
  const index = join(dir, 'index')
  try {
    const current = await head(path)
    await git(path, ['read-tree', current ?? '--empty'], index)
    return await work(index)
  } finally {
    await unlink(index).catch(() => {})
    await rmdir(dir).catch(() => {})
  }
}

async function snapshot(path: string) {
  return withIndex(path, async index => {
    await git(path, ['add', '-A', '--', '.'], index)
    return (await git(path, ['write-tree'], index)).trim()
  })
}

export async function baseline(path: string) {
  let isGit = false
  try { isGit = (await git(path, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true' }
  catch { /* 非 Git 项目仍允许执行 */ }
  if (!isGit) return { branch: null, head: null, ref: null }
  const current = await head(path)
  const dirty = await git(path, ['status', '--porcelain', '-z', '-uall', '--', '.'])
  const ref = current && !dirty ? current : await snapshot(path)
  return { branch: await detectGitBranch(path), head: current, ref }
}

/** -z 模式不转义中文、空格和制表符。重命名在 numstat 中单独提供两个路径。 */
export function parseChanges(names: string, stats: string): FileChangeDto[] {
  const counts = new Map<string, Pick<FileChangeDto, 'additions' | 'deletions' | 'isBinary'>>()
  const fields = stats.split('\0')
  for (let i = 0; i < fields.length && fields[i]; i++) {
    const [, added, deleted, name] = /^([^\t]+)\t([^\t]+)\t(.*)$/s.exec(fields[i])!
    const path = name || fields[i += 2]
    counts.set(path, { additions: Number(added) || 0, deletions: Number(deleted) || 0, isBinary: added === '-' })
  }
  const files: FileChangeDto[] = []
  const parts = names.split('\0')
  for (let i = 0; i < parts.length && parts[i]; i++) {
    const type = parts[i][0]
    const oldPath = type === 'R' ? parts[++i] : null
    const path = parts[++i]
    const changeType = type === 'R' ? 'RENAMED' : type === 'A' ? 'ADDED' : type === 'D' ? 'DELETED' : 'MODIFIED'
    files.push({ path, oldPath, changeType, ...(counts.get(path) ?? { additions: 0, deletions: 0, isBinary: false }) })
  }
  return files
}

function diff(path: string, before: string, after: string, flags: string[]) {
  return git(path, ['diff', '--relative', '--no-ext-diff', '--no-textconv', '-M', ...flags, before, after, '--', '.'])
}

export async function diffText(path: string, before: string, after: string) {
  return diff(path, before, after, ['--no-color'])
}

export async function collectChanges(path: string, before: string) {
  const after = await snapshot(path)
  const [names, stats] = await Promise.all([
    diff(path, before, after, ['--name-status', '-z']),
    diff(path, before, after, ['--numstat', '-z']),
  ])
  return { after, files: parseChanges(names, stats) }
}

async function checkPath(root: string, file: string) {
  const local = relative(root, resolve(root, file))
  const parts = local.split(/[\\/]/)
  if (!local || isAbsolute(local) || parts.some(p => p === '..' || p.toLowerCase() === '.git')) {
    throw new DemandError('demand.rollbackFailed')
  }
  let dir = root
  for (const part of parts.slice(0, -1)) {
    dir = join(dir, part)
    const entry = await lstat(dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (entry?.isSymbolicLink()) throw new DemandError('demand.rollbackFailed')
  }
}

/** 先验证所有目标仍与执行结束时一致。只恢复已记录的路径，无递归删除。 */
export async function rollback(path: string, files: FileChangeDto[], before: string, after: string) {
  const targets = files.flatMap(f => f.oldPath ? [f.oldPath, f.path] : [f.path])
  if (!targets.length || ![before, after].every(ref => /^[a-f0-9]{40,64}$/.test(ref))) {
    throw new DemandError('demand.rollbackFailed')
  }
  for (const file of targets) await checkPath(path, file)
  const now = await snapshot(path)
  await git(path, ['diff', '--quiet', '--no-ext-diff', after, now, '--', ...targets])
  const tracked = files.filter(f => f.changeType !== 'ADDED').map(f => f.oldPath ?? f.path)
  if (tracked.length) {
    await withIndex(path, index => git(path, ['checkout', before, '--', ...tracked], index))
  }
  for (const f of files) {
    if (f.changeType === 'ADDED' || f.changeType === 'RENAMED') await unlink(resolve(path, f.path))
  }
}

/** 非 Git 项目只比较普通文件元数据，不跟随链接。 */
export async function scanFiles(root: string, ignored: string[] = []) {
  const skip = new Set(['node_modules', '.git', 'dist', ...ignored])
  const files = new Map<string, string>()
  async function visit(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory() && !skip.has(entry.name)) await visit(path)
      if (!entry.isFile()) continue
      const info = await lstat(path)
      files.set(relative(root, path).replaceAll('\\', '/'), info.size + '/' + info.mtimeMs)
    }
  }
  await visit(root)
  return files
}

export function compareFiles(before: Map<string, string>, after: Map<string, string>) {
  const files: FileChangeDto[] = []
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(path) === after.get(path)) continue
    const changeType = !after.has(path) ? 'DELETED' : before.has(path) ? 'MODIFIED' : 'ADDED'
    files.push({ path, oldPath: null, changeType, additions: 0, deletions: 0, isBinary: false })
  }
  return files
}

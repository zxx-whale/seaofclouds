import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { ProjectDto, ProjectPatch, ProjectReadmeDto } from '../../shared/types'
import { isInsideDir, parseReadme } from './readmeParser'
import { detectGitBranch } from './gitService'

type ProjectRow = {
  id: string; name: string; path: string; description: string; tech_stack: string; default_agent_id: string | null
  ignore_dirs_json: string; deleted_at: string | null; created_at: string; updated_at: string
}

function normalizePath(path: string): string {
  const normalized = resolve(path.trim())
  try { return realpathSync(normalized) } catch { return normalized }
}

export function isReadableDirectory(path: string): boolean {
  try {
    if (!existsSync(path) || !statSync(path).isDirectory()) return false
    accessSync(path, constants.R_OK)
    return true
  } catch { return false }
}

export function normalizeProjectPath(path: string): string { return normalizePath(path) }

export class ProjectService {
  constructor(private readonly db: Database.Database) {}

  /** 仅打开登记项目根目录中的普通 README，限制实际读取量，拒绝链接越界。 */
  readReadme(id: string): ProjectReadmeDto {
    const result = (status: ProjectReadmeDto['status']): ProjectReadmeDto => ({ status, description: '', techStack: '' })
    let fd: number | undefined
    try {
      const project = this.getRow(id)
      if (!project) return result('failed')
      const root = realpathSync(project.path)
      const entry = readdirSync(root, { withFileTypes: true }).find(file => file.name.toLowerCase() === 'readme.md')
      if (!entry) return result('missing')
      if (!entry.isFile() || entry.isSymbolicLink()) return result('failed')
      const path = join(root, entry.name)
      const before = lstatSync(path)
      if (!isInsideDir(root, path) || !isInsideDir(root, realpathSync(path))
        || !before.isFile() || before.isSymbolicLink()) return result('failed')
      const limit = 256 * 1024
      if (before.size > limit) return result('tooLarge')
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      const opened = fstatSync(fd)
      // 打开后比对文件标识，避免检查与读取之间被替换为其它文件。
      if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) return result('failed')
      if (opened.size > limit) return result('tooLarge')
      const buffer = Buffer.alloc(limit + 1)
      let count = 0
      while (count < buffer.length) {
        const bytes = readSync(fd, buffer, count, buffer.length - count, null)
        if (!bytes) break
        count += bytes
      }
      if (count > limit) return result('tooLarge')
      return { status: 'ok', ...parseReadme(buffer.subarray(0, count).toString('utf8')) }
    } catch { return result('failed') }
    finally { if (fd !== undefined) closeSync(fd) }
  }

  private toDto(row: ProjectRow, demandCount = 0, gitBranch: string | null = null): ProjectDto {
    let ignoreDirs: string[] = []
    try { ignoreDirs = JSON.parse(row.ignore_dirs_json) as string[] } catch { ignoreDirs = [] }
    return {
      id: row.id,
      name: row.name,
      path: row.path,
      description: row.description,
      techStack: row.tech_stack,
      defaultAgentId: row.default_agent_id,
      ignoreDirs,
      pathExists: isReadableDirectory(row.path),
      gitBranch,
      demandCount,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  private getRow(id: string): ProjectRow | undefined {
    return this.db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(id) as ProjectRow | undefined
  }

  private async dto(row: ProjectRow): Promise<ProjectDto> {
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM demands WHERE project_id = ?').get(row.id) as { count: number }
    return this.toDto(row, Number(count.count), await detectGitBranch(row.path))
  }

  async list(): Promise<ProjectDto[]> {
    const rows = this.db.prepare('SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY created_at DESC').all() as ProjectRow[]
    return Promise.all(rows.map((row) => this.dto(row)))
  }

  async add(path: string): Promise<ProjectDto> {
    const normalized = normalizePath(path)
    if (!path.trim()) throw Object.assign(new Error('path is empty'), { code: 'project.pathInvalid' })
    if (!isReadableDirectory(normalized)) throw Object.assign(new Error('directory not found'), { code: 'project.pathNotFound' })
    const existing = this.db.prepare('SELECT id FROM projects WHERE path = ? AND deleted_at IS NULL').get(normalized)
    if (existing) throw Object.assign(new Error('duplicate path'), { code: 'project.duplicatePath' })
    const now = new Date().toISOString()
    const row = {
      id: randomUUID(), name: basename(normalized), path: normalized, description: '', tech_stack: '',
      default_agent_id: null, ignore_dirs_json: '[]', created_at: now, updated_at: now,
    }
    this.db.prepare(`INSERT INTO projects(id,name,path,description,tech_stack,default_agent_id,ignore_dirs_json,created_at,updated_at)
      VALUES(@id,@name,@path,@description,@tech_stack,@default_agent_id,@ignore_dirs_json,@created_at,@updated_at)`).run(row)
    return this.dto(row as ProjectRow)
  }

  async update(id: string, patch: ProjectPatch): Promise<ProjectDto> {
    const row = this.getRow(id)
    if (!row) throw Object.assign(new Error('project not found'), { code: 'project.notFound' })
    const next = {
      name: patch.name ?? row.name,
      description: patch.description ?? row.description,
      tech_stack: patch.techStack ?? row.tech_stack,
      default_agent_id: patch.defaultAgentId === undefined ? row.default_agent_id : patch.defaultAgentId,
      ignore_dirs_json: patch.ignoreDirs === undefined ? row.ignore_dirs_json : JSON.stringify(patch.ignoreDirs),
      updated_at: new Date().toISOString(),
    }
    this.db.prepare(`UPDATE projects SET name=@name,description=@description,tech_stack=@tech_stack,default_agent_id=@default_agent_id,
      ignore_dirs_json=@ignore_dirs_json,updated_at=@updated_at WHERE id=@id`).run({ ...next, id })
    return this.dto({ ...row, ...next } as ProjectRow)
  }

  async remove(id: string): Promise<{ id: string }> {
    if (!this.getRow(id)) throw Object.assign(new Error('project not found'), { code: 'project.notFound' })
    this.db.prepare('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?').run(new Date().toISOString(), new Date().toISOString(), id)
    return { id }
  }

  async checkPaths(): Promise<ProjectDto[]> { return this.list() }

  async detectGit(id: string): Promise<{ branch: string | null }> {
    const row = this.getRow(id)
    if (!row) throw Object.assign(new Error('project not found'), { code: 'project.notFound' })
    return { branch: await detectGitBranch(row.path) }
  }
}

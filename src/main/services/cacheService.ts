import { access, lstat, mkdir, readdir, rename, rm, unlink, cp } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { CacheCategory, CacheCleanResult, CacheDirResult, CacheSettings, CacheStatsDto } from '../../shared/types'

export const CACHE_CATEGORIES: CacheCategory[] = ['logs', 'sessions', 'responses', 'artifacts']
const zero = (): CacheCleanResult => ({ freedBytes: 0, freedFiles: 0 })
const inside = (root: string, path: string) => { const rel = relative(root, path); return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)) }

export class CacheService {
  constructor(private config: { dataDir: string; getSettings: () => CacheSettings; now?: () => Date }) {}
  getRoot() { return resolve(this.config.getSettings().dir || join(this.config.dataDir, 'cache')) }
  private now() { return this.config.now?.() ?? new Date() }
  private async rejectLinkedParents(path: string) {
    let current = resolve(path)
    while (true) {
      try { if ((await lstat(current)).isSymbolicLink()) throw new Error('linked cache path') }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      const parent = dirname(current)
      if (parent === current) return
      current = parent
    }
  }

  private async inspect(path: string): Promise<CacheCleanResult> {
    let info
    try { info = await lstat(path) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return zero(); throw error }
    if (info.isSymbolicLink()) return zero()
    if (info.isFile()) return { freedBytes: info.size, freedFiles: 1 }
    if (!info.isDirectory()) return zero()
    let result = zero()
    for (const entry of await readdir(path)) {
      const child = await this.inspect(join(path, entry)); result.freedBytes += child.freedBytes; result.freedFiles += child.freedFiles
    }
    return result
  }

  async scan(): Promise<CacheStatsDto> {
    const root = this.getRoot(), categories = [] as CacheStatsDto['categories']
    for (const key of CACHE_CATEGORIES) {
      const path = join(root, key)
      let tally = zero()
      try { tally = await this.inspect(path) } catch { /* scan skips inaccessible entries */ }
      categories.push({ key, bytes: tally.freedBytes, files: tally.freedFiles })
    }
    return { dir: root, totalBytes: categories.reduce((sum, item) => sum + item.bytes, 0), totalFiles: categories.reduce((sum, item) => sum + item.files, 0), categories, scannedAt: this.now().toISOString() }
  }

  async clean(categories: CacheCategory[] | 'all'): Promise<CacheCleanResult> {
    const root = this.getRoot(), result = zero(), selected = categories === 'all' ? CACHE_CATEGORIES : [...new Set(categories)]
    try {
      let rootInfo
      try { rootInfo = await lstat(root) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result; throw error }
      if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('invalid cache root')
      for (const key of selected) {
        if (!CACHE_CATEGORIES.includes(key)) throw new Error('invalid category')
        const dir = join(root, key)
        if (!inside(root, dir)) throw new Error('path escaped cache root')
        let info
        try { info = await lstat(dir) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error }
        if (info.isSymbolicLink()) { await unlink(dir); result.freedFiles++; continue }
        if (!info.isDirectory()) continue
        for (const entry of await readdir(dir)) {
          const target = join(dir, entry), found = await this.inspect(target)
          await rm(target, { recursive: true, force: false })
          result.freedBytes += found.freedBytes; result.freedFiles += found.freedFiles
        }
      }
      return result
    } catch { throw Object.assign(new Error('cache clean failed'), { code: 'cache.cleanFailed' }) }
  }

  async setDir(input: { dir: string; migrate: boolean; cleanOld: boolean }): Promise<CacheDirResult> {
    const oldDir = this.getRoot(), nextDir = resolve(input.dir)
    if (!isAbsolute(input.dir) || !input.dir.trim() || nextDir === oldDir || inside(oldDir, nextDir) || inside(nextDir, oldDir)) throw Object.assign(new Error('invalid cache directory'), { code: 'cache.invalidDir' })
    try {
      await this.rejectLinkedParents(nextDir)
      try { const info = await lstat(nextDir); if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('invalid target') }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await mkdir(nextDir, { recursive: true }) }
      await access(nextDir, constants.W_OK)
      let migratedBytes = 0
      if (input.migrate) {
        for (const key of CACHE_CATEGORIES) {
          const source = join(oldDir, key), target = join(nextDir, key)
          let info
          try { info = await lstat(source) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error }
          if (info.isSymbolicLink()) continue
          await mkdir(target, { recursive: true })
          for (const name of await readdir(source)) {
            const from = join(source, name), to = join(target, name), found = await this.inspect(from)
            try { await rename(from, to) } catch (error) {
              if (!['EXDEV', 'EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
              if ((error as NodeJS.ErrnoException).code === 'EXDEV') { await cp(from, to, { recursive: true, errorOnExist: true, force: false, dereference: false }); await rm(from, { recursive: true }) }
              else continue
            }
            migratedBytes += found.freedBytes
          }
        }
      }
      if (input.cleanOld) {
        for (const key of CACHE_CATEGORIES) {
          const dir = join(oldDir, key)
          try { for (const item of await readdir(dir)) await rm(join(dir, item), { recursive: true, force: true }) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
        }
      }
      return { dir: nextDir, oldDir, migratedBytes, cleanedOld: input.cleanOld }
    } catch (error) {
      if ((error as { code?: string }).code === 'cache.invalidDir') throw error
      throw Object.assign(new Error('cache directory update failed'), { code: 'cache.invalidDir' })
    }
  }

  async cleanLegacyLogs(): Promise<void> {
    if (this.config.getSettings().dir) return
    const legacy = join(this.config.dataDir, 'logs'), target = join(this.getRoot(), 'logs')
    if (resolve(legacy) === resolve(target)) return
    try { if (!(await lstat(legacy)).isDirectory()) return } catch { return }
    await mkdir(target, { recursive: true })
    for (const name of await readdir(legacy)) {
      const from = join(legacy, name), to = join(target, name)
      try { await rename(from, to) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EXDEV') { await cp(from, to, { recursive: true, force: false, errorOnExist: true, dereference: false }); await rm(from, { recursive: true }) }
        else if (['EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) continue
        else throw error
      }
    }
  }
  async prepare() {
    const root = this.getRoot()
    try { const info = await lstat(root); if (!info.isDirectory() || info.isSymbolicLink()) throw Object.assign(new Error('invalid cache root'), { code: 'cache.invalidDir' }) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await mkdir(root, { recursive: true }) }
    for (const key of CACHE_CATEGORIES) {
      const dir = join(root, key)
      try { const info = await lstat(dir); if (!info.isDirectory() || info.isSymbolicLink()) continue }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await mkdir(dir) }
    }
    await this.cleanLegacyLogs()
  }

  async autoClean(): Promise<CacheCleanResult> {
    const settings = this.config.getSettings(), result = zero()
    if (!settings.auto) return result
    try {
      const cutoff = +this.now() - settings.keepDays * 86400000, files: { path: string; mtime: number; size: number }[] = []
      const walk = async (dir: string) => {
        let names: string[]
        try { const rootInfo = await lstat(dir); if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) return; names = await readdir(dir) } catch { return }
        for (const name of names) {
          const path = join(dir, name); let info
          try { info = await lstat(path) } catch { continue }
          if (info.isSymbolicLink()) continue
          if (info.isDirectory()) await walk(path)
          else if (info.isFile()) files.push({ path, mtime: info.mtimeMs, size: info.size })
        }
      }
      for (const key of CACHE_CATEGORIES) await walk(join(this.getRoot(), key))
      for (const file of files.filter(file => file.mtime < cutoff)) { await unlink(file.path); result.freedBytes += file.size; result.freedFiles++; file.size = 0 }
      let total = files.reduce((sum, file) => sum + file.size, 0)
      for (const file of files.filter(item => item.size).sort((a, b) => a.mtime - b.mtime)) {
        if (total <= settings.maxBytes) break
        await unlink(file.path); total -= file.size; result.freedBytes += file.size; result.freedFiles++
      }
      return result
    } catch (error) { console.warn('[cache] automatic cleanup failed', error); return result }
  }
}

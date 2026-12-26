import { ipcMain } from 'electron'
import { z } from 'zod'
import type Database from 'better-sqlite3'
import { M2_IPC_CHANNELS } from '../../shared/constants'
import { projectPatchSchema } from '../../shared/schemas'
import type { ApiResult } from '../../shared/types'
import { errorCode, fail, ok } from '../services/apiResult'
import { ProjectService } from '../services/projectService'

export function registerProjectsIpc(db: Database.Database): void {
  const service = new ProjectService(db)
  ipcMain.handle(M2_IPC_CHANNELS.readme, (_event, id: unknown) => {
    const parsed = z.string().trim().min(1).safeParse(id)
    return parsed.success ? ok(service.readReadme(parsed.data)) : fail('project.notFound')
  })
  const handle = async <T>(work: () => Promise<T>): Promise<ApiResult<T>> => { try { return ok(await work()) } catch (error) { return fail(errorCode(error, 'project.pathInvalid'), error instanceof Error ? error.message : undefined) } }
  ipcMain.handle(M2_IPC_CHANNELS.projectsList, () => handle(() => service.list()))
  ipcMain.handle(M2_IPC_CHANNELS.projectsAdd, (_event, path: unknown) => handle(() => service.add(typeof path === 'string' ? path : '')))
  ipcMain.handle(M2_IPC_CHANNELS.projectsUpdate, (_event, id: unknown, patch: unknown) => handle(async () => {
    if (typeof id !== 'string') throw Object.assign(new Error('invalid id'), { code: 'project.notFound' })
    return service.update(id, projectPatchSchema.parse(patch))
  }))
  ipcMain.handle(M2_IPC_CHANNELS.projectsRemove, (_event, id: unknown) => handle(() => service.remove(String(id))))
  ipcMain.handle(M2_IPC_CHANNELS.projectsCheckPaths, () => handle(() => service.checkPaths()))
  ipcMain.handle(M2_IPC_CHANNELS.projectsDetectGit, (_event, id: unknown) => handle(() => service.detectGit(String(id))))
}

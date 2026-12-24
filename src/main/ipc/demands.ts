import { app, ipcMain, webContents } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import type Database from 'better-sqlite3'
import { M3_CHANNELS as channels, M3_EVENTS } from '../../shared/constants'
import { demandInputSchema, logOptionsSchema } from '../../shared/schemas'
import { notifyDemandUpdate } from '../services/notificationService'
import { getDataDir } from '../db'
import { fail, ok } from '../services/apiResult'
import { DemandService } from '../services/demandService'
import { DemandError } from '../services/demandMachine'
import { settingsService } from '../services/settingsService'
import { i18nService } from '../services/i18nService'
import { getCacheDir } from '../services/cachePaths'
import { registerPermissionsIpc } from './permissions'

function broadcast(channel: string, payload: unknown) {
  for (const contents of webContents.getAllWebContents()) {
    if (!contents.isDestroyed()) contents.send(channel, payload)
  }
}

export function registerDemandsIpc(db: Database.Database) {
  const root = app.getAppPath()
  const service = new DemandService(db, {
    dataDir: getDataDir(),
    cacheDir: getCacheDir,
    hook: join(app.isPackaged ? process.resourcesPath : join(root, 'resources'), 'hooks', 'permission-bridge.mjs'),
    fake: join(root, 'tests', 'fake-agent', 'fake-agent.mjs'),
    locale: () => i18nService.getLocale(), runtime: () => settingsService.getRuntime(),
    updated: (d, prev = null) => {
      broadcast(M3_EVENTS.updated, d)
      notifyDemandUpdate(prev, d)
    },
    permission: p => broadcast(M3_EVENTS.permission, p),
    log: payload => broadcast(M3_EVENTS.log, payload),
  })
  const handle = (channel: string, work: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try { return ok(await work(...args)) }
      catch (error) { return error instanceof DemandError ? fail(error.code, undefined, error.params) : fail('unknown') }
    })
  }
  const id = (input: unknown) => z.string().min(1).parse(input)
  handle(channels.create, input => {
    const parsed = demandInputSchema.safeParse(input)
    if (!parsed.success) {
      if (parsed.error.issues.some(issue => issue.path[0] === 'images')) throw new DemandError('demand.invalidImage')
      throw parsed.error
    }
    return service.create(parsed.data)
  })
  handle(channels.list, () => service.list())
  handle(channels.get, key => service.get(id(key)))
  handle(channels.getAttachment, key => service.getAttachment(id(key)))
  for (const action of ['approvePlan', 'rejectPlan', 'retry', 'accept', 'rejectAcceptance'] as const) {
    handle(channels[action], (key, reason) => service.action(id(key), action, typeof reason === 'string' ? reason : ''))
  }
  handle(channels.abort, key => service.abort(id(key)))
  handle(channels.cancelQueued, key => service.cancelQueued(id(key)))
  handle(channels.getDiff, key => service.getDiff(id(key)))
  handle(channels.getLogs, (key, opts) => service.getLogs(id(key), logOptionsSchema.parse(opts)))
  handle(channels.rollback, key => service.rollback(id(key)))
  registerPermissionsIpc(service.broker)
  return service
}

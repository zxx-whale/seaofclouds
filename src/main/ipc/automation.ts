import { app, ipcMain, webContents } from 'electron'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { z } from 'zod'
import { M5_CHANNELS as channels, M5_EVENT } from '../../shared/constants'
import { automationIdSchema as id, scheduledJobInputSchema, flowTemplateInputSchema, flowRunInputSchema } from '../../shared/schemas'
import type { AutomationEvent } from '../../shared/types'
import { getDataDir } from '../db'
import { ok, fail } from '../services/apiResult'
import { AutomationError } from '../services/automation/docRunner'
import { AutomationScheduler } from '../services/automation/scheduler'
import { FlowService } from '../services/automation/flowService'
import { i18nService } from '../services/i18nService'
import { settingsService } from '../services/settingsService'
import { notifyFlowConfirm } from '../services/notificationService'
import { getCacheDir } from '../services/cachePaths'

export function registerAutomationIpc(db: Database.Database, statusChanged: () => void) {
  const root = app.getAppPath()
  const config = {
    dataDir: getDataDir(),
    cacheDir: getCacheDir,
    hook: join(app.isPackaged ? process.resourcesPath : join(root, 'resources'), 'hooks', 'permission-bridge.mjs'),
    fake: join(root, 'tests', 'fake-agent', 'fake-agent.mjs'),
    locale: () => i18nService.getLocale(),
    runtime: () => settingsService.getRuntime(),
    emit(event: AutomationEvent) {
      for (const contents of webContents.getAllWebContents()) {
        if (!contents.isDestroyed()) contents.send(M5_EVENT, event)
      }
    },
  }
  const scheduler = new AutomationScheduler(db, { ...config, statusChanged })
  const flows = new FlowService(db, { ...config, notify: notifyFlowConfirm })

  function handle<T extends unknown[]>(channel: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, work: (...args: T) => unknown) {
    ipcMain.handle(channel, async (_event, ...args) => {
      try { return ok(await work(...schema.parse(args))) }
      catch (error) {
        if (error instanceof AutomationError) return fail(error.code, error.detail)
        if (error instanceof z.ZodError) {
          const rule = channel === channels.jobSave && error.issues.every(i => i.path[1] === 'rule')
          return fail(rule ? 'automation.invalidRule' : 'automation.invalidInput')
        }
        return fail('unknown')
      }
    })
  }
  const none = z.tuple([])
  const key = z.tuple([id])
  const flag = z.tuple([z.boolean()])
  const choice = z.tuple([id, z.boolean()])
  handle(channels.jobsList, none, () => scheduler.listJobs())
  handle(channels.jobSave, z.tuple([scheduledJobInputSchema] as const), input => scheduler.saveJob(input))
  handle(channels.jobRemove, key, id => scheduler.removeJob(id))
  handle(channels.jobSetEnabled, choice, (id, enabled) => scheduler.setJobEnabled(id, enabled))
  handle(channels.jobRuns, key, id => scheduler.getJobRuns(id))
  handle(channels.missedGet, none, () => scheduler.getMissed())
  handle(channels.missedResolve, flag, run => scheduler.resolveMissed(run))
  handle(channels.templatesList, none, () => flows.listTemplates())
  handle(channels.templateSave, z.tuple([flowTemplateInputSchema] as const), input => flows.saveTemplate(input))
  handle(channels.templateRemove, key, id => flows.removeTemplate(id))
  handle(channels.flowRun, z.tuple([flowRunInputSchema] as const), input => flows.runFlow(input))
  handle(channels.flowList, none, () => flows.listFlowRuns())
  handle(channels.flowConfirm, choice, (id, allow) => flows.confirmFlow(id, allow))
  handle(channels.flowResume, key, id => flows.resumeFlow(id))
  handle(channels.status, none, () => scheduler.getStatus())
  handle(channels.pauseAll, flag, paused => scheduler.setPaused(paused))
  return { scheduler, flows }
}

import { Notification } from 'electron'
import { translate } from '../../shared/i18n'
import type { DemandDto } from '../../shared/types'
import { getTray } from '../tray'
import { i18nService } from './i18nService'
import { settingsService } from './settingsService'

const sent = new Set<string>()

function sendNotification(title: string, body: string) {
  if (Notification.isSupported()) new Notification({ title, body }).show()
  else getTray()?.displayBalloon({ title, content: body })
}

export function notifyFlowConfirm(name: string) {
  try {
    const locale = i18nService.getLocale()
    sendNotification(translate(locale, 'notification.flowConfirm.title'),
      translate(locale, 'notification.flowConfirm.body', { name }))
  } catch {
    console.warn('[notification] Desktop notifications unavailable')
  }
}

export function resetNotificationState() {
  sent.clear()
}

function notificationKind(d: DemandDto | null) {
  if (d?.status === 'SUCCESS') return 'success'
  if (d?.status === 'FAILED') return 'failed'
  if (d?.status === 'AWAITING_ACCEPTANCE' && d.stage !== 'VERIFYING') return 'awaiting'
  return null
}

const messages = {
  success: { setting: 'onSuccess', title: 'notification.success.title', body: 'notification.success.body' },
  failed: { setting: 'onFailure', title: 'notification.failed.title', body: 'notification.failed.body' },
  awaiting: { setting: 'onAwaitingAcceptance', title: 'notification.awaiting.title', body: 'notification.awaiting.body' },
} as const

export function notifyDemandUpdate(prev: DemandDto | null, next: DemandDto) {
  const kind = notificationKind(next)
  if (!kind || notificationKind(prev) === kind) return
  const key = JSON.stringify([next.id, next.status, next.updatedAt])
  if (sent.has(key)) return
  try {
    const message = messages[kind]
    if (!settingsService.snapshot().notifications[message.setting]) return
    const locale = i18nService.getLocale()
    const title = translate(locale, message.title)
    const body = translate(locale, message.body, { title: next.title })
    sendNotification(title, body)
    sent.add(key)
  } catch {
    // 桌面通知不可用时不能使已完成的任务变为失败。
    console.warn('[notification] Desktop notifications unavailable')
  }
}

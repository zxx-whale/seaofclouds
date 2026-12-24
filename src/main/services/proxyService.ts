import { session } from 'electron'
import type { NetworkSettings } from '../../shared/types'

export class ProxyConfigError extends Error {
  readonly code = 'network.invalidProxy' as const
  constructor(message = 'Invalid proxy configuration') { super(message); this.name = 'ProxyConfigError' }
}

function validHost(host: string): boolean {
  if (!host || /\s|[/?#]/.test(host) || host.includes('://')) return false
  if (/^\[[0-9a-f:]+\]$/i.test(host)) return true
  if (/^[0-9a-f:]+$/i.test(host) && host.includes(':')) return true
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) return host.split('.').every(part => Number(part) <= 255)
  return /^(?=.{1,253}$)(?!-)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?!-)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(host)
}

function proxyHost(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) return host
  return host.includes(':') ? `[${host}]` : host
}

export function proxyConfigFor(settings: NetworkSettings): { mode: 'system' } | { proxyRules: string } {
  if (settings.mode === 'system') return { mode: 'system' }
  if (!validHost(settings.host) || !Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
    throw new ProxyConfigError()
  }
  const host = proxyHost(settings.host.trim())
  return { proxyRules: `http=${host}:${settings.port};https=${host}:${settings.port}` }
}

export async function applyProxy(settings: NetworkSettings, sessionImpl: Pick<Electron.Session, 'setProxy' | 'closeAllConnections'> = session.defaultSession): Promise<void> {
  await sessionImpl.setProxy(proxyConfigFor(settings))
  await sessionImpl.closeAllConnections()
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
}


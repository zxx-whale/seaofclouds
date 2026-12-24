import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type Database from 'better-sqlite3'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { contextBridge, ipcMain, ipcRenderer } from 'electron'
import type { SeaOfCloudsApi } from '../../src/preload/api'
import { registerAgentsIpc } from '../../src/main/ipc/agents'
import { registerProvidersIpc } from '../../src/main/ipc/providers'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql } from '../../src/main/db/migrationSql'
import { dshAdapter, emptyCapabilities, hermesAdapter, workBuddyPaths } from '../../src/main/services/agentAdapters'
import { AgentRegistry } from '../../src/main/services/agentRegistry'
import { extractModels, normalizeModelsUrl, readModels, selectedModels } from '../../src/main/services/providerModels'
import { ProviderService } from '../../src/main/services/providerService'
import { LLM_PROTOCOLS, providerPresets } from '../../src/shared/providerPresets'
import { agentPermissionsSchema, providerInputSchema, providerSlugSchema, providerTestInputSchema } from '../../src/shared/schemas'

// 只使用合成测试数据，隔离 Electron 的密钥存储和原生 SQLite ABI。
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: { invoke: vi.fn() },
  ipcMain: { handle: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (key: string) => Buffer.from(key),
    decryptString: (buffer: Buffer) => buffer.toString(),
  },
}))

function memoryDatabase() {
  const db = new DatabaseSync(':memory:')
  db.exec(initialMigrationSql + m3MigrationSql + m4MigrationSql)
  // 服务使用 better-sqlite3 的 transaction(fn)() 调用形式。
  return Object.assign(db, {
    transaction: (work: () => void) => () => {
      db.exec('BEGIN')
      try { work(); db.exec('COMMIT') } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }) as unknown as Database.Database
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('M2.1 IPC', () => {
  it('checks permissions and env names at the boundary, without echoing invalid input', async () => {
    const db = memoryDatabase()
    try {
      registerAgentsIpc(db)
      registerProvidersIpc(db)
      const invoke = (channel: string, ...args: unknown[]) => {
        const pair = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)
        if (!pair) throw new Error('Missing handler ' + channel)
        return pair[1]({} as Electron.IpcMainInvokeEvent, ...args)
      }
      vi.mocked(ipcRenderer.invoke).mockImplementation(async (channel, ...args) => invoke(channel, ...args))
      await import('../../src/preload/index')
      const [name, api] = vi.mocked(contextBridge.exposeInMainWorld).mock.calls[0] as [string, SeaOfCloudsApi]
      expect(name).toBe('api')
      const path = fileURLToPath(import.meta.url)
      vi.stubEnv('SOF_WORKBUDDY_PATH', path)
      const agent = await api.agents.addManual(path)
      if (!agent.ok) throw new Error(agent.error.code)
      expect(agent.data.roles).toEqual(['execute'])
      expect(await api.agents.setRoles(agent.data.id, ['verify', 'verify'])).toMatchObject({ ok: true, data: { roles: ['verify'] } })
      expect(await invoke('agents:setRoles', agent.data.id, ['invalid'])).toEqual({ ok: false, error: { code: 'unknown' } })
      expect(await api.agents.list()).toMatchObject({ data: [{ roles: ['verify'] }] })
      const permissions = { ...emptyCapabilities(), structuredOutput: true }
      expect(await api.agents.setPermissions(agent.data.id, permissions)).toMatchObject({ ok: true, data: { capabilities: permissions } })
      expect(await api.agents.list()).toMatchObject({ ok: true, data: [{ capabilities: permissions }] })
      vi.stubEnv('SOF_TEST_ENV', 'private-value')
      vi.stubEnv('SOF_TEST_MISSING', undefined)
      expect(await api.providers.envAvailable(['SOF_TEST_ENV', 'SOF_TEST_MISSING'])).toEqual({
        ok: true, data: { SOF_TEST_ENV: true, SOF_TEST_MISSING: false },
      })
      expect(await invoke('providers:envAvailable', ['bad=name'])).toMatchObject({ ok: false })
      expect(await invoke('agents:setPermissions', 'absent', { readonlyPlan: true })).toMatchObject({ ok: false, error: { code: 'unknown' } })
      expect(await invoke('agents:setPermissions', 'absent', emptyCapabilities())).toMatchObject({ ok: false, error: { code: 'agent.notFound' } })
      const invalid = await invoke('providers:save', { ...base, protocol: 'private-value', apiKey: 'private-value' })
      expect(invalid).toEqual({ ok: false, error: { code: 'unknown' } })
    } finally { db.close() }
  })
})

describe('M2.1 Agent', () => {
  it('仅 Hermes 延长探测超时，其他适配器沿用默认值', () => {
    expect(hermesAdapter.probeTimeoutMs).toBe(15000)
    expect(dshAdapter.probeTimeoutMs).toBeUndefined()
  })

  it('reads prerelease and Hermes versions after Python warnings', () => {
    expect(dshAdapter.parseVersion('0.1.1-rc.2')).toBe('0.1.1-rc.2')
    expect(hermesAdapter.parseVersion('Warning: Python 3.14.0')).toBeNull()
    expect(hermesAdapter.parseVersion('Warning: Python 3.14.0\nHermes Agent v1.2.3 (build 500)')).toBe('1.2.3')
  })

  it('checks WorkBuddy installation folders, PATH and the optional override in order', () => {
    expect(workBuddyPaths(['from-path'], { ProgramFiles: 'pf', LOCALAPPDATA: 'local', SOF_WORKBUDDY_PATH: 'override' }))
      .toEqual([join('pf', 'WorkBuddy', 'WorkBuddy.exe'), join('local', 'Programs', 'WorkBuddy', 'WorkBuddy.exe'),
        'D:\\software\\WorkBuddy\\WorkBuddy.exe', 'from-path', 'override'])
  })

  it('keeps edited permissions across manual registration, tests and reloading, without running a GUI', async () => {
    const db = memoryDatabase()
    try {
      // 指向本测试源文件，它不是有效的 CLI；成功只能来自文件检查。
      const path = fileURLToPath(import.meta.url)
      vi.stubEnv('SOF_WORKBUDDY_PATH', path)
      const agents = new AgentRegistry(db)
      const first = await agents.addManual(path)
      expect(first).toMatchObject({ kind: 'workbuddy', version: null, capabilities: emptyCapabilities() })
      const edited = { ...emptyCapabilities(), permissionHook: true, readonlyPlan: true }
      expect(agentPermissionsSchema.safeParse({ ...edited, readonlyPlan: 1 }).success).toBe(false)
      expect(agentPermissionsSchema.safeParse({ streamingJson: true }).success).toBe(false)
      expect(agents.setPermissions(first.id, edited).capabilities).toEqual(edited)
      agents.setRoles(first.id, [])
      expect(await agents.addManual(path)).toMatchObject({ capabilities: edited, roles: [] })
      expect(await agents.test(first.id)).toMatchObject({ ok: true, capabilities: edited })
      expect(new AgentRegistry(db).list()).toMatchObject([{ id: first.id, roles: [], capabilities: edited, lastTestStatus: 'SUCCESS' }])
      db.prepare('UPDATE agents SET executable_path=?').run(path + '.absent')
      expect(await agents.test(first.id)).toMatchObject({ ok: false, error: { code: 'agent.testFailed', suggestion: 'path' } })
      expect(agents.list()[0]).toMatchObject({ capabilities: edited, lastTestStatus: 'FAILED' })
    } finally { db.close() }
  })
})

const base = { name: 'Gateway', kind: 'custom', protocol: 'openai-compatible', baseUrl: 'https://example.test' }

describe('M2.1 Provider', () => {
  it('exposes four protocols and eleven presets', () => {
    expect(LLM_PROTOCOLS).toHaveLength(4)
    expect(providerPresets.map((preset) => preset.id)).toEqual([
      'deepseek', 'dashscope', 'zhipu', 'moonshot', 'openai', 'anthropic', 'google', 'xai', 'mistral', 'openrouter', 'custom',
    ])
    expect(providerPresets.filter((item) => item.kind === 'cloud').every((item) => item.envKey && item.protocol)).toBe(true)
    expect(providerTestInputSchema.safeParse({ ...base, protocol: 'other' }).success).toBe(false)
    expect(providerInputSchema.safeParse({ ...base, baseUrl: 'https://example.test/?key=unsafe' }).success).toBe(false)
  })

  it('validates slugs and keeps UUID updates compatible', () => {
    for (const id of ['a', 'gateway-2', 'abc--']) expect(providerSlugSchema.safeParse(id).success).toBe(true)
    for (const id of ['', '1a', 'a_b', '-id', 'Ab', 'id ', 'a/b']) expect(providerInputSchema.safeParse({ ...base, id }).success).toBe(false)
    const db = memoryDatabase()
    try {
      const service = new ProviderService(db)
      const dto = service.save({ ...base, model: 'legacy' })
      expect(providerInputSchema.safeParse({ ...base, id: dto.id }).success).toBe(true)
      expect(service.save({ ...base, id: dto.id, models: ['a', 'b'] }).model).toBe('a')
      expect(() => service.save({ ...base, id: '1invalid' })).toThrow()
      expect(service.list()).toHaveLength(1)
    } finally { db.close() }
  })

  it('round-trips model arrays in SQLite and preserves a masked secret on slug update', () => {
    const db = memoryDatabase()
    try {
      const service = new ProviderService(db)
      const input = { ...base, id: 'gateway-1', models: ['a', 'b'], model: 'ignored' }
      const saved = service.save({ ...input, apiKey: 'secret-example' })
      expect(saved).toMatchObject({ id: input.id, model: 'a', models: ['a', 'b'], maskedKey: 'sec****mple' })
      expect(db.prepare('SELECT model FROM providers').get()).toMatchObject({ model: '["a","b"]' })
      expect(service.save({ ...input, models: [], apiKey: '' })).toMatchObject({ model: '', models: [], hasKey: true, maskedKey: saved.maskedKey })
      db.prepare('UPDATE providers SET model=?').run('legacy')
      expect(service.list()).toMatchObject([{ model: 'legacy', models: ['legacy'] }])
      expect(readModels('123')).toEqual(['123'])
      expect(readModels('')).toEqual([])
      expect(readModels('["a",null,5," b "]')).toEqual(['a', 'b'])
      expect(selectedModels({ model: 'legacy', models: [] })).toEqual([])
    } finally { db.close() }
  })

  it('normalizes versioned routes and parses Gemini names', () => {
    expect(normalizeModelsUrl('https://host/v1/', 'anthropic-messages')).toBe('https://host/v1/models')
    expect(normalizeModelsUrl('https://host/v1beta/', 'google-gemini')).toBe('https://host/v1beta/models')
    expect(extractModels({ models: [{ name: 'models/gemini' }, { name: 'other' }, {}, null] }, 'google-gemini')).toEqual(['gemini', 'other'])
  })

  it('reports only environment booleans and uses the preset key only on the matching endpoint', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sample-env-key')
    vi.stubEnv('SOF_EMPTY_TEST', '')
    const service = new ProviderService({} as Database.Database)
    expect(service.envAvailable(['ANTHROPIC_API_KEY', 'SOF_EMPTY_TEST'])).toEqual({ ANTHROPIC_API_KEY: true, SOF_EMPTY_TEST: false })
    const fetchMock = vi.fn(async () => new Response('{"data":[]}'))
    vi.stubGlobal('fetch', fetchMock)
    const input = { ...base, presetId: 'anthropic', protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' }
    expect(await service.test(input)).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: expect.objectContaining({ 'x-api-key': 'sample-env-key' }) }))
    fetchMock.mockClear()
    await service.test({ ...input, baseUrl: 'https://api.anthropic.com.example.test' })
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('sample-env-key')
  })

  it('does not pass a reflected API key back as a model name', async () => {
    const service = new ProviderService({} as Database.Database)
    vi.stubGlobal('fetch', async () => Response.json({ data: [{ id: 'echo-sample-secret' }] }))
    await expect(service.fetchModels({ ...base, apiKey: 'sample-secret' })).rejects.toMatchObject({
      code: 'provider.fetchModelsFailed', message: 'Invalid model response',
    })
  })

  it.each(LLM_PROTOCOLS)('checks %s request, model selection and safe failures', async (protocol) => {
    const key = 'sample/secret+123'
    const google = protocol === 'google-gemini'
    const paths = { 'openai-compatible': '/models', 'anthropic-messages': '/v1/models', 'google-gemini': '/v1beta/models', 'openai-responses': '/models' }
    const requests: Request[] = []
    let status = 200
    let ids = ['a', 'b']
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      requests.push(new Request(url, init))
      const data = google ? { models: ids.map((id) => ({ name: 'models/' + id })) } : { data: ids.map((id) => ({ id })) }
      const error = { message: 'Denied ' + key + ' ' + encodeURIComponent(key) + ' Bearer other-value' }
      return Response.json(status === 200 ? data : { error }, { status })
    })
    const input = { protocol, apiKey: key, baseUrl: 'https://gateway.example', models: ['a', 'b'] }
    const service = new ProviderService({} as Database.Database)
    expect(await service.fetchModels(input)).toEqual(ids)
    const [request] = requests
    expect(request.url).toBe(input.baseUrl + paths[protocol])
    expect(request.method).toBe('GET')
    expect(request.redirect).toBe('error')
    const headers = Object.fromEntries(request.headers)
    if (google) expect(headers['x-goog-api-key']).toBe(key)
    else if (protocol === 'anthropic-messages') expect(headers).toMatchObject({ 'x-api-key': key, 'anthropic-version': '2023-06-01' })
    else expect(headers.authorization).toBe('Bearer ' + key)
    expect(headers['api-key']).toBeUndefined()
    expect(await service.test(input)).toEqual({ ok: true })
    ids = ['a']
    expect(await service.test(input)).toMatchObject({ ok: false, error: { code: 'provider.testFailed' } })
    ids = []
    expect(await service.test(input)).toEqual({ ok: true })
    status = 401
    const detail = 'Denied **** **** Bearer ****'
    expect(await service.test(input)).toEqual({ ok: false, error: { code: 'provider.testFailed', detail } })
    await expect(service.fetchModels(input)).rejects.toMatchObject({ code: 'provider.fetchModelsFailed', message: detail })
    vi.stubGlobal('fetch', async () => { throw new Error('Invalid header ' + key) })
    expect(await service.test(input)).toMatchObject({ ok: false, error: { detail: 'Request failed' } })
  })
})

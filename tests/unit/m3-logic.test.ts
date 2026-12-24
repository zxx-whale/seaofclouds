import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { initialState, transition as go } from '../../src/main/services/demandMachine'
import { DemandQueue, queueAhead } from '../../src/main/services/queue'
import { firstObject, parsePlan } from '../../src/main/services/planParser'
import { parseReport } from '../../src/main/services/reportParser'
import { buildPrompt } from '../../src/main/services/prompts'
import { classifyRisk } from '../../src/main/services/permissionBroker'
import { cliArgs } from '../../src/main/services/agentAdapters/demandCli'
import { AttemptLog, readLogs } from '../../src/main/services/demandLog'
import { baseline, collectChanges, diffText, rollback } from '../../src/main/services/gitService'
import { initialMigrationSql, m3MigrationSql, m4MigrationSql } from '../../src/main/db/migrationSql'

describe('离线 hook 进程', () => {
  // 在隔离的 Node 子进程替换 HTTP 传输，运行资源脚本本身，校验 stdin、鉴权、stdout 和退出码。
  it.each([['allow', 0], ['deny', 2], ['invalid', 2], ['error', 2]] as const)('%s', (mode, status) => {
    const mock = `
      const http = require('node:http')
      const { EventEmitter } = require('node:events')
      const { Readable } = require('node:stream')
      http.request = (url, options, reply) => {
        const req = new EventEmitter()
        req.end = body => {
          const data = JSON.parse(body)
          if (url !== 'http://127.0.0.1:12345' || options.method !== 'POST'
            || options.headers.Authorization !== 'Bearer synthetic'
            || data.tool !== 'Bash' || data.input.command !== 'echo abc') process.exit(9)
          const mode = process.env.TEST_MODE
          if (mode === 'error') return req.emit('error', new Error('private'))
          const response = Readable.from([mode === 'invalid' ? 'invalid' : JSON.stringify({ allowed: mode === 'allow' })])
          response.statusCode = 200
          reply(response)
        }
        return req
      }
      require('node:module').syncBuiltinESMExports()
      import(require('node:url').pathToFileURL(process.env.SOF_PERMISSION_HOOK).href)
    `
    const result = spawnSync(process.execPath, ['-e', mock], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo abc' } }),
      encoding: 'utf8', windowsHide: true, timeout: 5000,
      env: { ...process.env, TEST_MODE: mode, SOF_PERMISSION_HOOK: resolve('resources/hooks/permission-bridge.mjs'),
        SOF_PERMISSION_URL: 'http://127.0.0.1:12345', SOF_PERMISSION_TOKEN: 'synthetic' },
    })
    expect(result.status).toBe(status)
    if (!status) expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('allow')
    else expect(result.stdout).toBe('')
    expect(result.stderr).not.toMatch(/private|synthetic/)
  })
})

const planning = initialState()
const review = go(planning, 'planReady')
const queued = go(review, 'approvePlan')
const running = go(queued, 'start')
const verifying = go(running, 'executed')
const accepting = go(verifying, 'verifyReady')

describe('M3 状态机', () => {
  it('逐阶段校验来源和终态', () => {
    expect(go(go(planning, 'waitPlan'), 'startPlan')).toEqual(planning)
    expect(go(queued, 'cancelQueued')).toBeNull()
    expect(go(accepting, 'accept')).toMatchObject({ status: 'SUCCESS', stage: 'DONE' })
    expect(go(running, 'abort')).toMatchObject({ status: 'ABORTED', execRetryCount: 0 })
    expect(go(planning, 'planFailed').failureCode).toBe('PLAN_GEN_FAILED')
    expect(() => go(verifying, 'accept')).toThrow('demand.invalidState')
    expect(() => go(review, 'abort')).toThrow()
    expect(() => go(running, 'cancelQueued')).toThrow()
    expect(() => go(go(planning, 'planFailed'), 'retry')).toThrow()
    for (const state of [planning, running, verifying]) {
      expect(go(state, 'crash')).toMatchObject({ failureCode: 'APP_CRASH', execRetryCount: 1 })
    }
  })
  it('方案驳回独立封顶', () => {
    let state = review
    for (let i = 1; i <= 3; i++) {
      state = go(state, 'rejectPlan')
      expect(state.planRejectCount).toBe(i)
      if (i < 3) state = go(state, 'planReady')
    }
    expect(state).toMatchObject({ failureCode: 'PLAN_REJECT_LIMIT', execRetryCount: 0 })
    expect(() => go(state, 'retry')).toThrow('demand.planRejectLimit')
  })
  it('执行失败、超时和验收否决合计三次', () => {
    const first = go(running, 'timeout')
    expect(first.failureCode).toBe('TIMEOUT')
    const second = go(go(go(first, 'retry'), 'start'), 'failed')
    expect(second).toMatchObject({ execRetryCount: 2, failureCode: 'EXEC_FAILED' })
    expect(go({ ...running, execRetryCount: 2 }, 'failed').failureCode).toBe('EXEC_LIMIT')
    expect(go(accepting, 'rejectAcceptance')).toMatchObject({ stage: 'PLANNING', execRetryCount: 1 })
    const last = go({ ...accepting, execRetryCount: 2 }, 'rejectAcceptance')
    expect(last).toMatchObject({ failureCode: 'VERIFY_LIMIT', execRetryCount: 3 })
    expect(() => go(last, 'retry')).toThrow('demand.retryLimit')
  })
})

it('FIFO、实时排位、同项目互斥和释放调度', () => {
  const jobs = ['A', 'A', 'B'].map((projectPath, i) => ({ ...queued, id: String(i), projectPath, createdAt: String(i) })).reverse()
  const queue = new DemandQueue(() => 2)
  const ids: string[] = []
  expect(queueAhead(jobs).get('2')).toBe(2)
  queue.dispatch(jobs, j => ids.push(j.id))
  expect(ids).toEqual(['0', '2'])
  queue.release('A')
  queue.dispatch(jobs.slice(0, 2), j => ids.push(j.id))
  expect(ids).toEqual(['0', '2', '1'])
})

describe('结构化输出与双语', () => {
  const plan = { summary: '示例 }', content_md: 'abc', steps: [{ title: 'test' }], acceptance: ['A'], risks: [] }
  const report = { overall: 'PASS', items: [{ criterionId: '1', result: 'PASS', evidence: 'checked' }] }
  it('提取首个对象，校验步骤、标准及证据', () => {
    const raw = JSON.stringify(plan)
    expect(firstObject('prefix ' + raw + '{}')).toEqual(plan)
    const parsed = parsePlan('```json\n' + raw + '\n```')
    expect(parsed.acceptance).toEqual([{ id: '1', text: 'A' }])
    expect(parseReport('```json\n' + JSON.stringify(report) + '\n```', parsed.acceptance).overall).toBe('PASS')
    expect(() => parsePlan('{}')).toThrow()
    expect(() => parseReport('not json')).toThrow()
    expect(() => parseReport('{"overall":"PASS","items":[]}')).toThrow()
    expect(() => parseReport(JSON.stringify(report), [{ id: '2', text: 'B' }])).toThrow()
    expect(() => parseReport(JSON.stringify({ ...report, overall: 'FAIL' }))).toThrow()
  })
  it('各阶段使用指定语言，保留原文和命令，执行不静默放行', () => {
    for (const phase of ['plan', 'execute', 'verify'] as const) {
      const data = { requirement: '原文 pnpm test', feedback: '改进' }
      expect(buildPrompt(phase, 'zh-CN', data)).toContain('[OUTPUT_LOCALE=zh-CN]')
      const output = buildPrompt(phase, 'en-US', data)
      expect(output).toContain('Use English')
      expect(output).toContain(data.requirement)
      expect(output).toContain(data.feedback)
      const argv = cliArgs(phase, 'hook.json')
      expect(argv[argv.indexOf('--tools') + 1].includes('Bash')).toBe(phase === 'execute')
      expect(argv).toContain('dontAsk')
      expect(argv).not.toContain('--dangerously-skip-permissions')
    }
  })
})

it('识别所有风险类别和只读工具', () => {
  const root = resolve('.')
  expect(classifyRisk(root, 'Bash', { command: 'rm a' })).toBe('delete')
  expect(classifyRisk(root, 'PowerShell', { command: 'Get-Date' })).toBe('systemCommand')
  expect(classifyRisk(root, 'Write', { file_path: 'package.json' })).toBe('overwrite')
  expect(classifyRisk(root, 'Write', { file_path: '../file' })).toBe('outsideProject')
  expect(classifyRisk(root, 'Other', {})).toBe('unknown')
  expect(classifyRisk(root, 'Read', {})).toBeNull()
})

it('内嵌迁移和文件一致', () => {
  for (const [file, sql] of [['001_initial', initialMigrationSql], ['002_m3_i18n', m3MigrationSql], ['003_m4_roles_settings', m4MigrationSql]]) {
    expect(readFileSync('src/main/db/migrations/' + file + '.sql', 'utf8').replaceAll('\r', '').trim()).toBe(sql.trim())
  }
})

it('日志分页跨越 UTF-8 块边界，敏感输出脱敏', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'sof-log-')), 'attempt.ndjson')
  const log = new AttemptLog(path, 'attempt', () => {})
  log.cli('中'.repeat(30000))
  log.cli('Bearer fake-key')
  log.app('aborted')
  log.flush()
  expect(readLogs(path, { beforeSeq: 3, limit: 1 })[0].text).toBe('Bearer ****')
  expect(readLogs(path)[0].text).toHaveLength(30000)
})

it('Git 回滚只恢复本次变更，拒绝覆盖之后的用户编辑', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sof-git-'))
  execFileSync('git', ['init', '-q', root])
  const user = join(root, '原文件.txt')
  const extra = join(root, 'keep')
  const added = join(root, 'new file.txt')
  writeFileSync(user, 'before\n')
  writeFileSync(extra, 'user data')
  const before = (await baseline(root)).ref!
  writeFileSync(user, 'after\n')
  writeFileSync(added, 'added\n')
  const { files, after } = await collectChanges(root, before)
  expect(files).toHaveLength(2)
  expect(files.find(f => f.path === '原文件.txt')).toMatchObject({ changeType: 'MODIFIED', additions: 1, deletions: 1 })
  expect(await diffText(root, before, after)).toContain('+added')
  writeFileSync(added, 'later')
  await expect(rollback(root, files, before, after)).rejects.toThrow()
  expect(readFileSync(user, 'utf8')).toBe('after\n')
  writeFileSync(added, 'added\n')
  await rollback(root, files, before, after)
  expect(readFileSync(user, 'utf8').trim()).toBe('before')
  expect(readFileSync(extra, 'utf8')).toBe('user data')
  expect(existsSync(added)).toBe(false)
}, 20000)

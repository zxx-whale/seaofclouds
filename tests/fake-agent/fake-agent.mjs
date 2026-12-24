#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('--version')) {
  console.log(args.includes('--version') ? 'fake-agent 1.0.0' : '--output-format stream-json --json-schema --read-only --permission-mode --settings')
  process.exit(0)
}
let prompt = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) prompt += chunk
const zh = prompt.startsWith('[OUTPUT_LOCALE=zh-CN]')
const phase = prompt.split('\n')[1]
const context = JSON.parse(prompt.trimEnd().split('\n').at(-1))
const scenario = context.requirement
const say = text => console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }))
const finish = value => console.log(JSON.stringify({
  type: 'result', is_error: false, result: typeof value === 'string' ? value : JSON.stringify(value),
  usage: { input_tokens: 10, output_tokens: 5 }, model: 'fake-agent',
}))
const path = resolve('e2e-note.txt')
const note = zh ? '云海测试记录' : 'Sea of Clouds test note'
const marker = note + ' ' + (context.plan?.id ?? '')
if (phase === '[PHASE=doc]') {
  const input = [scenario, context.instruction].join('\n')
  if (args.includes('--settings') || args[args.indexOf('--tools') + 1] !== 'Read,Glob,Grep') process.exit(8)
  if (input.includes('[DOC_SLOW]')) await sleep(3000)
  if (input.includes('[DOC_FAIL]') || (context.instruction?.includes('[DOC_FAIL_ONCE]') && (context.attempt ?? 1) <= 1)) {
    console.error('fake document failed')
    process.exit(7)
  }
  finish(['# ' + context.title, prompt.split('\n')[0], scenario, context.stepTitle, 'attempt=' + context.attempt].join('\n\n'))
} else if (phase === '[PHASE=plan]') {
  if (scenario.includes('[bad-plan]') || (scenario.includes('[repair]') && !context.invalidOutput)) finish('invalid plan')
  else finish({
    title: zh ? '写入测试记录' : 'Write a test note',
    summary: context.feedback || note, content_md: zh ? '按方案写入记录。' : 'Write a note as planned.',
    steps: [{ title: zh ? '写入文件' : 'Write the file', detail: 'e2e-note.txt' }],
    acceptance: [{ id: 'note', text: zh ? '文件包含本次记录' : 'The file contains this note' }],
    risks: [zh ? '写入文件需要确认' : 'Writing the file requires confirmation'],
  })
} else if (phase === '[PHASE=execute]') {
  say(zh ? '准备执行' : 'Preparing to execute')
  if (scenario.includes('[timeout]')) await sleep(30000)
  await sleep(150)
  if (scenario.includes('[fail]')) {
    console.error('raw-stderr-test sk-synthetic-test')
    process.exit(7)
  }
  const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'))
  const hook = settings.hooks.PreToolUse[0].hooks[0]
  if (!hook.command || !process.env.SOF_PERMISSION_HOOK) process.exit(8)
  const result = spawnSync(process.execPath, [process.env.SOF_PERMISSION_HOOK], {
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path, content: marker } }),
    encoding: 'utf8', windowsHide: true, timeout: 315000,
  })
  if (result.status === 0 && JSON.parse(result.stdout).hookSpecificOutput.permissionDecision === 'allow') {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) process.exit(9)
    appendFileSync(path, marker + '\n')
    say(zh ? '已写入 e2e-note.txt' : 'Wrote e2e-note.txt')
  } else if (result.status === 2) say(zh ? '已跳过写入' : 'Skipped writing')
  else process.exit(10)
  await sleep(scenario.includes('[slow]') ? 15000 : 250)
  finish(zh ? '执行结束' : 'Execution finished')
} else if (phase === '[PHASE=verify]') {
  const pass = existsSync(path) && !lstatSync(path).isSymbolicLink() && readFileSync(path, 'utf8').includes(marker)
  const result = pass && !scenario.includes('[verify-fail]') ? 'PASS' : 'FAIL'
  finish({ overall: result, items: [{ criterionId: 'note', result, evidence: 'e2e-note.txt ' + result }] })
} else process.exit(11)

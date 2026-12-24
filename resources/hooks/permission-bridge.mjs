import { request } from 'node:http'

// CLI 仅在收到主进程明确批准后才允许继续。连接异常和无效响应同样阻断。
try {
  const url = process.env.SOF_PERMISSION_URL
  const token = process.env.SOF_PERMISSION_TOKEN
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || !token) throw new Error()
  let raw = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) raw += chunk
  const data = JSON.parse(raw)
  const body = JSON.stringify({ tool: data.tool_name ?? data.tool, input: data.tool_input ?? data.input })
  const response = await new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(310000),
    }, resolve)
    req.on('error', reject)
    req.end(body)
  })
  let text = ''
  for await (const chunk of response) text += chunk
  if (response.statusCode !== 200 || JSON.parse(text).allowed !== true) throw new Error()
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } }))
} catch {
  console.error('Denied by user or unavailable permission service. Skip this operation.')
  process.exitCode = 2
}

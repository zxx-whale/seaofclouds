import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export async function detectGitBranch(projectPath: string): Promise<string | null> {
  try {
    const result = await execFileAsync('git', ['-C', projectPath, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 16 * 1024,
    })
    const branch = String(result.stdout).trim()
    return branch || null
  } catch {
    return null
  }
}

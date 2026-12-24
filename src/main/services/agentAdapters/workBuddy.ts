import { join } from 'node:path'
import { emptyCapabilities, type AgentAdapter } from './types'

export const workBuddyAdapter: AgentAdapter = {
  kind: 'workbuddy', name: 'WorkBuddy', commands: ['workbuddy'],
  parseVersion: () => null,
  parseCapabilities: emptyCapabilities,
}

/** 桌面版仅按文件定位，安装目录优先于 PATH 和可选的指定路径。 */
export function workBuddyPaths(pathCandidates: string[], env = process.env): string[] {
  const paths: string[] = []
  if (env.ProgramFiles) paths.push(join(env.ProgramFiles, 'WorkBuddy', 'WorkBuddy.exe'))
  if (env.LOCALAPPDATA) paths.push(join(env.LOCALAPPDATA, 'Programs', 'WorkBuddy', 'WorkBuddy.exe'))
  paths.push('D:\\software\\WorkBuddy\\WorkBuddy.exe', ...pathCandidates)
  if (env.SOF_WORKBUDDY_PATH) paths.push(env.SOF_WORKBUDDY_PATH)
  return paths
}

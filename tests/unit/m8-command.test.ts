import { describe, expect, it } from 'vitest'
import { buildCommands, filterCommands, type CommandItem } from '../../src/renderer/src/lib/commands'

const LABELS: Record<string, string> = {
  '/workflow': '需求流程',
  '/automation': '自动化',
  '/projects': 'Projects',
  '/knowledge': '知识库',
  '/agents': 'Agents',
  '/cache': '缓存',
  '/settings': '设置',
}
const labelOf = (item: CommandItem) => LABELS[item.path] ?? ''

describe('command palette 过滤', () => {
  it('构建的命令覆盖全部路由', () => {
    const items = buildCommands()
    expect(items.map((item) => item.path)).toEqual([
      '/workflow', '/automation', '/projects', '/knowledge', '/agents', '/cache', '/settings',
    ])
  })

  it('空查询返回全部（最多 8 条）', () => {
    expect(filterCommands('', buildCommands(), labelOf)).toHaveLength(7)
    expect(filterCommands('   ', buildCommands(), labelOf)).toHaveLength(7)
  })

  it('英文大小写不敏感', () => {
    const result = filterCommands('PROJ', buildCommands(), labelOf)
    expect(result.map((item) => item.path)).toEqual(['/projects'])
  })

  it('中文子串命中', () => {
    const result = filterCommands('流程', buildCommands(), labelOf)
    expect(result.map((item) => item.path)).toEqual(['/workflow'])
    expect(filterCommands('知识', buildCommands(), labelOf).map(item => item.path)).toEqual(['/knowledge'])
  })

  it('多个词需全部命中', () => {
    const items = [
      { id: 'a', path: '/a', labelKey: 'nav.projects' as const },
      { id: 'b', path: '/b', labelKey: 'nav.settings' as const },
    ]
    const labels = (item: CommandItem) => (item.path === '/a' ? 'Project Settings' : 'Settings')
    expect(filterCommands('project set', items, labels).map((item) => item.path)).toEqual(['/a'])
    expect(filterCommands('project agents', items, labels)).toEqual([])
  })

  it('无匹配返回空数组', () => {
    expect(filterCommands('不存在的页面', buildCommands(), labelOf)).toEqual([])
  })
})

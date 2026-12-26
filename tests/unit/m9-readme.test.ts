import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { isInsideDir, parseReadme } from '../../src/main/services/readmeParser'
import { ProjectService } from '../../src/main/services/projectService'

const dirs: string[] = []
function temp() { const dir = mkdtempSync(join(tmpdir(), 'sof-m9-readme-')); dirs.push(dir); return dir }
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

describe('M9 README 解析', () => {
  it('frontmatter 字符串、数组与缩进列表，兼容 BOM 和 CRLF', () => {
    expect(parseReadme('\uFEFF---\r\ndescription: "项目介绍"\r\ntech_stack: React, Electron\r\n---\r\n# 标题'))
      .toEqual({ description: '项目介绍', techStack: 'React, Electron' })
    expect(parseReadme('---\ndescription: 示例\ntech_stack:\n  - React\n  - TypeScript\n---\n'))
      .toEqual({ description: '示例', techStack: 'React, TypeScript' })
    expect(parseReadme('---\ntech_stack: [React, Vite]\n---\n# 项目\n\n介绍')).toEqual({ description: '介绍', techStack: 'React, Vite' })
  })
  it('提取首段，跳过图片、徽章、引用与代码，技术栈去重并检查边界', () => {
    const readme = '# Demo\n\n![badge](x)\n[![badge](x)](y)\n> 引用\n\n~~~ts\ncode\n~~~\n\n**描述** [链接](x)\n第二行。\n\n后段 React React Node.js TypeScript Google JavaScript'
    expect(parseReadme(readme)).toEqual({ description: '描述 链接 第二行。', techStack: 'React, TypeScript, JavaScript, Node.js' })
    expect(parseReadme('Google NodeXjs')).toEqual({ description: 'Google NodeXjs', techStack: '' })
    expect(Array.from(parseReadme('# X\n\n' + '云'.repeat(400)).description)).toHaveLength(300)
    expect(parseReadme('')).toEqual({ description: '', techStack: '' })
  })
  it('按目录边界拒绝相邻目录与上级目录', () => {
    const root = resolve('project')
    expect(isInsideDir(root, join(root, 'README.md'))).toBe(true)
    expect(isInsideDir(root, join(root, '..', 'README.md'))).toBe(false)
    expect(isInsideDir(root, root + '-other/README.md')).toBe(false)
  })
})

describe('M9 README 本地读取', () => {
  function service(root: string) {
    return new ProjectService({ prepare: () => ({ get: (id: string) => id === 'p' ? { id, path: root } : undefined }) } as unknown as Database.Database)
  }
  it('只读取已登记项目根目录大小写不敏感的 readme.md', () => {
    const root = temp()
    const reader = service(root)
    expect(reader.readReadme('p').status).toBe('missing')
    writeFileSync(join(root, 'README.txt'), '# 不读取')
    mkdirSync(join(root, 'sub'))
    writeFileSync(join(root, 'sub', 'README.md'), '# 不递归')
    expect(reader.readReadme('p').status).toBe('missing')
    writeFileSync(join(root, 'ReadMe.Md'), '# 示例\n\n本地项目，使用 React。')
    expect(reader.readReadme('p')).toEqual({ status: 'ok', description: '本地项目，使用 React。', techStack: 'React' })
    expect(reader.readReadme('missing').status).toBe('failed')
  })
  it('256KB 可读，超限拒绝，目录和符号链接拒绝', () => {
    const root = temp()
    const path = join(root, 'README.md')
    writeFileSync(path, Buffer.alloc(256 * 1024, 32))
    expect(service(root).readReadme('p').status).toBe('ok')
    writeFileSync(path, Buffer.alloc(256 * 1024 + 1, 32))
    expect(service(root).readReadme('p').status).toBe('tooLarge')
    rmSync(path)
    mkdirSync(path)
    expect(service(root).readReadme('p').status).toBe('failed')
    rmSync(path, { recursive: true })
    // Windows 文件链接可能需要管理员权限，目录 junction 也能覆盖越界链接拒绝。
    symlinkSync(temp(), path, process.platform === 'win32' ? 'junction' : 'dir')
    expect(service(root).readReadme('p').status).toBe('failed')
  })
})

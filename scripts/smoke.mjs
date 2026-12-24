import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const dataDir = mkdtempSync(join(tmpdir(), 'seaofclouds-smoke-'))
mkdirSync(dataDir, { recursive: true })

const buildOutputs = [
  join(root, 'out', 'main', 'index.js'),
  join(root, 'out', 'preload', 'index.cjs'),
  join(root, 'out', 'renderer', 'index.html'),
]

if (buildOutputs.some((filePath) => !existsSync(filePath))) {
  const build = spawnSync('pnpm', ['build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (build.status !== 0) process.exit(build.status ?? 1)
}

const result = spawnSync('pnpm', ['exec', 'electron', '.', '--smoke', `--user-data-dir=${join(dataDir, 'user-data')}`], {
  cwd: root,
  env: { ...process.env, SMOKE: '1', SOF_DATA_DIR: dataDir },
  encoding: 'utf8',
  shell: process.platform === 'win32',
})
process.stdout.write(result.stdout ?? '')
process.stderr.write(result.stderr ?? '')
if (result.status !== 0) process.exit(result.status ?? 1)
if (!existsSync(join(dataDir, 'seaofclouds.db'))) process.exit(1)
if (!existsSync(join(dataDir, 'config', 'app.json'))) process.exit(1)
if (!String(result.stdout).includes('[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1')) process.exit(1)

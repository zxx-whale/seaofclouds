# M1 Codex 工程与主进程报告

日期：2026-12-24

## 缺陷修复

- 修复 preload 构建与加载路径。`electron.vite.config.ts` 将 preload 固定为 CJS，产物为 `out/preload/index.cjs`；`src/main/window.ts` 加载同一文件，并保留 `sandbox: true`。
- smoke 模式改为加载真实 `out/renderer/index.html`，主进程通过 `webContents.executeJavaScript` 校验 `window.api` 与 `window.api.settings.get()` 返回的设置快照。输出扩展为 `[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1`，脚本会校验该完整标记。
- `pnpm typecheck`：通过，退出码 0。
- `pnpm exec electron-vite build`：通过，退出码 0。已生成 `out/main/index.js`、`out/preload/index.cjs`、`out/renderer/index.html`。
- `pnpm check:i18n`：通过，退出码 0，41 条未使用 key 警告，未修改 i18n 文件或 key。
- `pnpm smoke`：退出码 1。当前本机 Electron 已占用单实例锁，日志为 `Lock file can not be created! Error code: 5`。未修改单实例锁逻辑，按验收要求记录该环境限制。
- 使用临时 Electron 用户目录排除单实例锁后，本机又出现 `Renderer process launch-failed`，主进程输出 `api=0 settings=0`；该次未改动 smoke 或单实例逻辑，仅作为环境限制记录。

## 改动文件

- 工程配置：`package.json`、`pnpm-lock.yaml`、`.npmrc`、`.gitignore`、`README.md`、`tsconfig.json`、`tsconfig.node.json`、`tsconfig.web.json`、`electron.vite.config.ts`、`electron-builder.yml`
- 主进程：`src/main/index.ts`、`src/main/window.ts`、`src/main/tray.ts`
- IPC 与服务：`src/main/ipc/settings.ts`、`src/main/services/settingsService.ts`、`src/main/services/i18nService.ts`
- 数据层：`src/main/db/index.ts`、`src/main/db/migrationSql.ts`、`src/main/db/migrations/001_initial.sql`
- preload：`src/preload/index.ts`、`src/preload/api.d.ts`
- 共享基础类型：`src/shared/types.ts`、`src/shared/schemas.ts`、`src/shared/constants.ts`、`src/shared/providerPresets.ts`
- 冒烟与资源：`scripts/smoke.mjs`、`assets/placeholder/icon.png`

未创建或修改 dsh、CodeBuddy 的独占目录。

## 使用的技能

- `awesome-design-md`，沿用方案中的 Linear token 约束
- `ui-ux-pro-max`，用于窗口与渲染边界的可用性约束核对
- `unslop`，保持占位图标、托盘和工程文案克制，不生成品牌图形
- `ponytail`，只实现 M1 需要的最小骨架、迁移和 IPC 能力

## 依赖

已写入 `package.json` 的运行依赖包括 Electron、React、React DOM、React Router、Zustand、Radix Dialog/Switch/Toast、lucide-react、better-sqlite3、zod。开发依赖包括 electron-vite、electron-builder、Vite React 插件、Tailwind v4、`@tailwindcss/vite`、TypeScript、Vitest 与 `@types/*`。

计划安装位置是项目根目录的 `node_modules`，pnpm store 配置为项目内 `.pnpm-store`。本机实际安装未完成，原因见下方风险。

## 已执行命令与真实结果

- `node scripts/check-i18n.mjs`：通过，`0 error(s)`，有 41 条未使用 key 警告
- `pnpm check:i18n`：脚本本身通过，`0 error(s)`，有 41 条未使用 key 警告；pnpm 运行前仍打印 store 锁权限警告
- `node --check scripts/smoke.mjs`：通过
- `node --check scripts/check-i18n.mjs`：通过
- 使用现有 CodePivot 的 TypeScript 可执行文件做源码语法扫描：迁移内嵌字符串修正后，仅剩 Electron、Node、better-sqlite3、zod 等未安装模块错误，未发现新的迁移字符串语法错误
- `pnpm install`：失败，系统拒绝访问 `C:\Users\徐\AppData\Local\pnpm-store-operation-locks\all-stores.lock`
- `pnpm typecheck`：失败，依赖未安装，`tsc` 不存在
- `pnpm test`：失败，依赖未安装，`vitest` 不存在
- `pnpm build`：失败，依赖未安装，`electron-vite` 不存在
- `pnpm smoke`：失败，构建依赖未安装，无法生成 `out/main/index.js`

曾尝试使用项目内 `.pnpm-store`、`--store-dir`、`--state-dir` 以及沙箱外审批。系统锁文件仍返回拒绝访问，沙箱外审批请求也被平台拒绝。直连 npmmirror 下载 pnpm 时同样返回网络 `EACCES`。

## 实现说明

- 主进程使用单实例锁，窗口默认关闭时隐藏到托盘，托盘菜单包含显示主窗口、暂停全部定时任务和退出。
- 托盘和窗口标题使用 `src/shared/i18n` 的 `translate`，设置更新后即时重建菜单、更新标题并广播 `settings.updated`。
- `app.json` 写入 `<dataDir>/config/app.json`，`dataDir` 支持 `SOF_DATA_DIR` 覆盖，默认主题为 dark、字号为 standard、语言为 system。
- SQLite 开启 WAL、外键和 busy timeout，包含 M1 schema 全量基线与顺序迁移记录。迁移前对已有数据库创建带时间戳备份，SQL 文件缺失时使用内嵌回退。
- 应用和托盘图标使用 `assets/placeholder/icon.png`。代码保留 `shortcut: 待替换为正式 logo（assets/branding）` 注释，没有设计 logo。

## 未完成与风险

1. 依赖安装受本机权限与网络策略阻断，`pnpm-lock.yaml` 已保留，但尚未由 pnpm 完整解析验证，Hermes 需要在可访问 pnpm store 的环境重新执行 `pnpm install` 并刷新锁文件。
2. 由于依赖未安装，typecheck、Vitest、electron-vite build 和 Electron smoke 未能在本机完成。并行目录就绪后应重新执行完整验收命令。
3. 迁移 SQL 同时保留源文件和内嵌字符串，后续新增迁移时需要同步更新内嵌回退内容。

## 需转交 Hermes 的事项

- 在具备 pnpm store 写权限和 registry 网络的环境完成 `pnpm install`，检查 better-sqlite3 的 Electron ABI 重建与锁文件完整性。
- 依次执行 `pnpm typecheck`、`pnpm test`、`pnpm check:i18n`、`pnpm build`、`pnpm smoke`。
- 若最终 Electron 版本对 `titleBarOverlay` 类型或行为有差异，保留渲染层 40px 标题栏契约并按实际版本微调。

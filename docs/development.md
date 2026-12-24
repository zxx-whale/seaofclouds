# 开发指南

## 环境要求

- Node.js 20 及以上
- pnpm

项目通过 `.npmrc` 使用 npmmirror 镜像，依赖 store 与缓存固定在项目内（`.pnpm-store`、`.pnpm-home`），不写入全局目录。

## 安装与启动

```bash
pnpm install
pnpm dev
```

## 脚本

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动 Electron 开发模式（electron-vite） |
| `pnpm typecheck` | 校验主进程（`tsconfig.node.json`）与渲染层（`tsconfig.web.json`）类型 |
| `pnpm test` | 运行 Vitest 单元测试（`tests/unit`） |
| `pnpm check:i18n` | 校验中英文文案 key 完整性、占位符一致性与未使用 key |
| `pnpm exec electron-vite build` | 仅构建到 `out/` |
| `pnpm smoke` | 冒烟测试：隔离数据目录启动应用，校验窗口、托盘、数据库、`app.json`、`window.api` 与设置快照 |
| `pnpm build` | 构建并调用 electron-builder 打包到 `release/` |

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `SOF_DATA_DIR` | 覆盖应用数据目录（默认 `app.getPath('userData')/data`），开发与测试使用 |
| `SOF_FAKE_AGENT` | 设为 `1` 时用 `tests/fake-agent` 替代真实 CLI Agent |
| `SOF_PERMISSION_HOOK` | 权限审批 hook 脚本路径（测试使用） |
| `SOF_WORKBUDDY_PATH` | 指定 WorkBuddy 可执行文件路径（用于检测） |
| `CSC_LINK` / `CSC_KEY_PASSWORD` | Windows 代码签名证书与密码，仅打包时通过环境变量提供 |

## 调试

- 主进程日志输出到终端，渲染层可在 `pnpm dev` 窗口中打开 DevTools。
- 界面级问题可用 CDP 连接 Electron 渲染进程做端到端验证；`pnpm smoke` 打印 `[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1` 表示主流程正常。
- 单元测试使用临时目录与内存/临时 SQLite，不影响真实数据；测试夹具位于 `tests/fake-agent`。

## 国际化

- 文案键集中于 `src/shared/i18n/locales/zh-CN.json` 与 `en-US.json`，扁平 key、占位符 `{{name}}`。
- 新增文案必须同时补齐中英文，并运行 `pnpm check:i18n`。

## 打包与发布

```bash
pnpm build
```

- 使用 `electron-builder.yml`：Windows NSIS 安装包，多语言安装器（简体中文 / 英文），输出目录 `release/`。
- 权限审批脚本 `resources/hooks/permission-bridge.mjs` 通过 `extraResources` 复制到安装目录（打包后位于 `resourcesPath/hooks`）。
- 代码签名：默认 `forceCodeSigning: false`，发布时通过 `CSC_LINK` / `CSC_KEY_PASSWORD` 注入证书。
- 自动更新：`publish.provider: generic`，`publish.url` 为占位地址，发布前替换为真实更新源；应用内可在「设置 → 版本更新」覆盖更新源。更新流程为检查 → 用户确认下载 → 进度 → 下载完成后由用户确认安装。
- 开发环境（未打包）不执行自动更新检查，状态显示为 `disabled/dev`。

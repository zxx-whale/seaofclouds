# M7b 验收报告（Hermes）

- 日期：2026-12-25
- 依据：`G:/001___学习相关/01_程序设计/02_项目实战/云海/M7/M7b-契约.md`
- 分工：Codex（主进程/shared/preload/测试/electron-builder.yml）+ CodeBuddy（渲染层/i18n）；Hermes 复核修复与验收。
- 依赖：`electron-updater@6.8.11`（精确版本，随 M7a 提交安装）。

## 命令级证据（Hermes 复跑）
| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | exit 0 |
| `pnpm test` | 14 文件、**151 用例全过**（既有 146 + `m7b-logic` 5 例） |
| `pnpm check:i18n` | 863 keys、0 error、36 warning，`Result: OK` |
| `pnpm exec electron-vite build` | exit 0 |
| `pnpm smoke` | `[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1`，exit 0 |

## Hermes 复核修正
- Codex 为避免旧配置 snapshot 精确匹配失败，将缺失 M7b 字段时的 `network/updates` 设为**非枚举属性**；这在 Electron IPC 结构化克隆中会被丢弃，导致旧配置首次启动渲染层拿不到 `network/updates`。Hermes 移除该 hack（snapshot 始终含完整可枚举字段），并更新 `m4-logic` 期望快照补齐 `network/updates` 默认值。

## CDP 实测（`verify-m7b.mjs`，12/12 通过）
- 设置页渲染「网络」「版本更新」分组；当前版本 `当前版本 0.1.0`、自动检查更新、更新源地址、系统代理/自定义。
- 网络：切自定义显示地址/端口输入；`127.0.0.1` + `7890` 保存为 `settings.network = { mode:'custom', host:'127.0.0.1', port:7890 }`；`window.api.network.resolveProxy('https://example.com')` 返回含 `127.0.0.1:7890`（Chromium 实际代理解析生效）；端口 `70000` 被拒并显示 inline 错误、设置保持 7890；切回系统后 `resolveProxy` 不再含该代理。
- 版本更新：点击「检查更新」→ 未打包环境 `updates.getState()` 为 `disabled/dev`，界面显示「开发环境不检查更新」；更新源非法 `ftp://…` 显示 inline 错误且不保存；合法 `https://updates.example.com/seaofclouds` 保存成功；`autoCheck` 开关切换持久化 `false`。
- 英文界面切换后显示 `Network` / `Updates` / `Current version 0.1.0`。
- 渲染层异常 0。

## 未验证 / 风险
- `electron-updater` 真实检查/下载/安装与 NSIS 安装包构建、代码签名未验证（本机无打包签名证书与真实更新源）；状态机（checking/available/not-available/progress/downloaded/error、guard、脱敏）由 `m7b-logic` mock 覆盖。
- `electron-builder.yml`：`publish` 为 `https://updates.example.com/seaofclouds` 占位，发布前需替换；签名通过 `CSC_LINK` / `CSC_KEY_PASSWORD` 环境变量提供（未内置证书）；未运行完整 `electron-builder` 打包。
- 主进程模型列表/余额查询已改用 Electron `net.fetch`（代理生效），旧 `fetchImpl` 测试注入保留；本机未用真实外网服务复测代理对第三方请求的效果（以 `resolveProxy` 生效为准）。
- 报告：`docs/m7b-report-codex.md`、`docs/m7b-report-codebuddy.md`。

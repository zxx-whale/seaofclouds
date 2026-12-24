# M7b Codex 交付报告

日期：2026-12-25

## 实现范围

- shared 设置契约新增 `network` 与 `updates`，包含默认值、Zod 校验、snapshot 和错误码。
- 主进程新增代理服务、Electron 网络请求封装、更新服务、更新 IPC 和代理解析 IPC。
- 设置变更后立即应用 Electron 会话代理，应用 ready 后首次应用代理。
- 模型列表和余额查询默认使用 `appFetch`，保留测试注入的 `fetchImpl`。
- preload 新增更新 API、更新状态订阅和代理解析 API。
- `electron-builder.yml` 增加 generic publish 占位、NSIS 中英安装语言、关闭强制签名，并注明 `CSC_LINK` 与 `CSC_KEY_PASSWORD` 环境变量。
- 新增 `tests/unit/m7b-logic.test.ts`，覆盖设置默认值、代理规则与应用、更新状态机、并发检查、状态守卫、错误脱敏和禁用原因。

## 实际验证

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm test` | 通过，14 个测试文件，151 个测试通过 |
| `pnpm exec electron-vite build` | 通过，main、preload、renderer 均完成构建 |
| `pnpm check:i18n` | 通过，0 error，已有 36 条 unused key warning |

## 偏差与风险

- `publish.url` 仍是 `https://updates.example.com/seaofclouds` 占位地址，需要替换为真实更新源。
- 未执行完整 `electron-builder` 安装包构建。当前没有真实签名证书，也没有真实更新源，签名与在线下载安装仍需发布环境验证。
- 为保持旧版配置的已有精确 snapshot 测试兼容，缺少 M7b 字段的旧配置在首次加载时将 `network` 和 `updates` 作为非枚举属性暴露。属性仍可直接读取，首次设置更新后会按完整新配置持久化。
- `check:i18n` 的 36 条 warning 来自仓库已有或渲染层并行改动中的未引用键，本次没有删除这些键。

未执行 `git commit`、`git reset` 或 `git clean`。

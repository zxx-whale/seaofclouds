# M2 Codex 交付报告

## 完成内容

- 项目服务 `projectService.ts`，支持规范化路径、重复路径校验、增改移除、路径检测、需求计数和 Git 分支查询。
- Git 检测 `gitService.ts`，仅执行 `git -C <path> rev-parse --abbrev-ref HEAD`，5 秒超时并在异常时返回 `null`。
- Agent 注册与探测 `agentRegistry.ts`、`agentAdapters/`，支持 Claude Code、Codex、OpenCode 的 PATH/常见目录扫描、`--version`/`--help` 探测、能力保守解析、手动接入、测试、启停、默认和删除约束。
- 提供商服务 `providerService.ts`，支持六个预设、自定义、保存、删除、15 秒模型接口测试和拉取模型。
- 密钥服务 `secretService.ts`、`secretUtils.ts`，使用 Electron `safeStorage` 加密，返回掩码，不在日志和错误中输出明文。
- IPC `ipc/app.ts`、`ipc/projects.ts`、`ipc/agents.ts`、`ipc/providers.ts`，统一新接口 `ApiResult<T>` 与 M2 错误码。
- preload `src/preload/index.ts`、`src/preload/api.d.ts`，新增 `window.api.app/projects/agents/providers`。
- 主进程启动注册全部 M2 IPC，并在数据库建立后异步自动检测一次本机 Agent。
- 共享契约补齐 `src/shared/types.ts`、`schemas.ts`、`constants.ts`、`providerPresets.ts`。
- 新增纯逻辑单测 `tests/unit/m2-logic.test.ts`，覆盖密钥掩码、版本/能力解析、模型地址和模型列表解析。

## 实际验证

| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | 通过，`tsc --noEmit` 返回 0 |
| `pnpm test` | 通过，4 个测试文件、31 个测试通过 |
| `pnpm check:i18n` | 通过，211 个 key，0 error，34 个 unused warning |
| `pnpm exec electron-vite build` | 通过，main/preload/renderer 均构建成功 |
| `pnpm smoke` | 未通过，本机 Electron GPU 进程以 `GPU process isn't usable` 崩溃，退出码 `-2147483645`，未进入应用 smoke 断言 |

## 本机 Agent 校准

- `claude --version` 输出 `2.1.353 (Claude Code)`。
- `codex --version` 输出 `codex-cli 0.179.0`。
- `where.exe opencode` 未找到命令。
- Claude Code 的 help 文本确认了 stream-json、JSON Schema 和 plan mode 能力。Codex 当前 help 未确认这些能力，按契约保守置为 `false`。

## 未完成与风险

- smoke 受本机 Electron GPU 环境阻断，需要 Hermes 在可运行 Electron GPU 或等效禁用 GPU 的环境中复验。
- 本轮未重建 `better-sqlite3` 原生模块。直接写 SQLite 集成单测时发现本机模块 ABI 135 与当前 Node ABI 137 不匹配，因此保留纯逻辑单测，未擅自安装或重建依赖。
- Agent/项目服务的 SQLite 真实运行路径依赖目标 Electron 运行时加载现有 `better-sqlite3`，应由 Hermes 在隔离数据目录中验收。
- Agent 能力只依据真实 `--help` 文本匹配，无法确认的能力保持 `false`。

## 需转交 Hermes

- 在独立 `SOF_DATA_DIR` 下验证项目增改移除、重复路径、失效路径和 Git 分支。
- 验证本机 Claude Code 与 Codex 自动检测、默认 Agent、禁用和默认不可删除。
- 使用可用的 OpenAI-compatible 服务验证提供商保存、safeStorage 掩码、连接测试和模型拉取。
- 复验 Electron smoke。若仍受 GPU 环境影响，请在验收环境补充启动参数或运行环境修复后再判定。


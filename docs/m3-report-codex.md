# 云海 M3 主进程交付报告

2026-12-24 · Codex · Windows / PowerShell · Node v24.16.0

## 结论

主进程、共享 DTO、preload、假 Agent、单测已落地。类型检查、66 项测试、三端构建通过。Electron 冒烟、真实回环 HTTP 审批、真实 Claude 模型执行和安装包验证仍待验收。没有新增依赖，没有修改渲染层或语言包，没有提交、重置或清理 Git 工作区。

## 文件与实现

| 文件 | 作用 |
| --- | --- |
| `src/main/db/index.ts`、`migrationSql.ts`、`migrations/002_m3_i18n.sql` | 数字版本排序、已有库升级前用 VACUUM INTO 备份、逐版事务、001 和 002 内嵌回退。已有 failure_reason 迁至 LEGACY 和 failure_detail |
| `src/shared/{constants,schemas,types}.ts`、`src/preload/{api.d.ts,index.ts}` | 共享 DTO、参数校验、错误码、通道、13 个需求方法、权限响应与 3 个可退订的事件 |
| `src/main/index.ts`、`src/main/ipc/{demands,permissions}.ts` | 注册 IPC、事件广播、启动恢复、窗口加载后补发未决审批、退出清理 |
| `src/main/services/{demandMachine,queue,demandService,demandStore,demandRunner}.ts` | 7 状态、独立计数、项目互斥、全局 FIFO、快照、版本、尝试、报告、用量与恢复 |
| `src/main/services/{prompts,planParser,reportParser,demandLog,settingsService}.ts` | 中英提示词、JSON 提取与校验、逐项匹配、一次格式修复、75 ms 日志批次、倒序分页、运行时配置 |
| `src/main/services/{agentRegistry,agentAdapters/demandCli,permissionBroker}.ts`、`resources/hooks/permission-bridge.mjs`、`electron-builder.yml` | CLI 探测和执行、stdin、stream-json、权限分类、本机临时 HTTP 服务、逐执行随机令牌、打包到 resources/hooks |
| `src/main/services/gitService.ts` | 分支、HEAD、隔离索引快照、文件清单、patch 与按路径回滚。非 Git 项目比较文件元数据 |
| `tests/fake-agent/fake-agent.{cmd,mjs}`、`tests/unit/m3-{logic,flow,ipc}.test.ts` | 假 Agent、纯逻辑、服务流程、迁移、子进程、hook 与 preload 测试 |
| `package.json`、`tsconfig.node.json`、`tsconfig.web.json` | 原根配置 files 为空。typecheck 现在分别检查主进程、M3 测试及渲染端，包含语言包 JSON，使用现有 React 类型 |

## 运行约定

- 方案开始时读取当前界面语言。执行、重试与验收沿用方案语言。驳回或否决原因写入旧方案，新方案生成时带入。重新规划仍需用户批准。执行失败与验收否决累计 3 次封顶，方案驳回独立计数。
- 无槽位时，等待生成方案和等待执行均显示 QUEUED。前者 currentPlanId 为空，重启后只会进入规划。等待用户确认不占槽位。应用启动清理遗留 RUNNING、PLANNING、VERIFYING 及未决权限。
- 数据目录使用 SOF_DATA_DIR 或应用 userData 下的 data。日志在 `logs/demands/<demandId>/<attemptId>.ndjson`。规划不新建 attempts 行，使用需求 ID 作为规划日志 ID，支持 `demands.getLogs(demandId)`。执行及验收用实际 attemptId。日志默认取最近 2000 行，beforeSeq 不含边界。原始 stderr 不转发，CLI 失败保留退出码。格式失败保留脱敏后的输出。
- `config/app.json` 的可选 runtime.agentConcurrency 默认 1，timeouts 下 planMs、executeMs、verifyMs、permissionConfirmMs 默认分别为 600000、3600000、900000、300000。权限拒绝或超时走退出码 2。执行结束清理临时 hook 配置和本次服务。
- 真实适配仅开放支持 stream-json 与 permissionHook 的 claude-code，其他 Agent 返回 demand.permissionUnsupported。假 Agent 由路径或名称包含 fake-agent 或 SOF_FAKE_AGENT=1 识别。开发环境手动选择 `tests/fake-agent/fake-agent.cmd`，探测走 shim，任务直接运行同目录 mjs，以便持有并中止子进程。
- 假 Agent 默认发起一次 Write 审批。允许时向项目 e2e-note.txt 追加带方案 ID 的记录，拒绝时跳过，验收按该记录给出 PASS 或 FAIL。需求里可用 `[repair]`、`[bad-plan]`、`[fail]`、`[timeout]`、`[slow]`、`[verify-fail]` 分别验证一次修复、持续格式错误、执行失败、执行前延时 30 秒、写入后延时 15 秒、验收失败。测试超时时需将执行超时设为短于延时的值。
- Git 用临时索引与 write-tree 比较执行前后的工作树，保持用户索引不变。patch 放在 `diffs/<attemptId>.patch`，同名 .ref 记录结束树。回滚取最近一次执行记录，只还原本次变更路径。HEAD 变化或目标有后续编辑时拒绝回滚。非 Git 仅列出变更，无 patch、无回滚。

## 验证记录

以下为最后一轮真实输出摘录。之前类型检查暴露的 vite/client 解析问题和并行渲染端缺失键、detailLoading 问题在本轮均未复现。

```text
pnpm typecheck
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
TYPECHECK_EXIT=0

pnpm test
 RUN  v3.2.7 F:/dev/dev_project/seaofclouds
 ✓ tests/unit/m3-ipc.test.ts (1 test) 12ms
 ✓ tests/unit/m3-logic.test.ts (14 tests) 4279ms
 ✓ tests/unit/m3-flow.test.ts (6 tests) 15487ms
 Test Files  8 passed (8)
      Tests  66 passed (66)
   Duration  18.01s (transform 1.32s, setup 0ms, collect 4.44s, tests 19.99s, environment 2ms, prepare 4.48s)
TEST_EXIT=0

pnpm exec electron-vite build
out/main/index.js  158.96 kB
✓ built in 479ms
out/preload/index.cjs  5.72 kB
✓ built in 30ms
../../out/renderer/index.html                     0.52 kB
../../out/renderer/assets/index-D9MMmiEP.css     58.50 kB
../../out/renderer/assets/index-DdPE_cOF.js   1,158.28 kB
✓ built in 5.24s
BUILD_EXIT=0

pnpm check:i18n
i18n check: 426 keys, 0 error(s), 31 warning(s)
Result: OK
I18N_EXIT=0
DIFF_CHECK_EXIT=0
```

- 本机 `claude --version` 输出 `2.1.353 (Claude Code)`。已核对 `claude --help` 的 print、stream-json、verbose、tools、allowedTools、dontAsk、settings、strict-mcp-config 等参数。没有向真实模型发送项目内容，也没有验证真实模型能否完整执行。
- SQLite 测试用 Node 内置 DatabaseSync 和事务适配，验证旧库备份、幂等迁移及流程持久化。临时 Git 仓库验证新增、修改、冲突拦截与恢复。假 Agent 的规划、验收、非零退出和执行超时使用真实子进程。成功写入、拒绝、审批超时与中止流程默认通过进程内执行替身调用真实审批逻辑。另有 4 项离线测试执行实际 hook 脚本，模拟 HTTP 响应，检查鉴权、允许、拒绝、无效内容和连接失败。
- 真实 HTTP 初测中有 2 个流程未收到审批请求。独立回环探测返回 EACCES。沙箱外测试授权返回 `Rejected("approval request failed")`。在允许回环的环境可用下方 PowerShell 命令运行同一组流程，显式关闭进程内执行替身。

```powershell
$env:SOF_TEST_LOOPBACK = '1'
pnpm exec vitest run tests/unit/m3-flow.test.ts
```

## 未验证与风险

- `pnpm smoke` 的 Electron 启动授权被拒，工具只返回 `Rejected("approval request failed")`，未启动 Electron。现有脚本使用独立 SOF_DATA_DIR 和 user-data-dir。真实窗口、托盘、better-sqlite3 原生模块、打包后的安装目录和权限对话框仍需 Hermes 验收。
- 沙箱内 taskkill 对本次测试创建的进程树返回拒绝访问，沙箱外单项复测也未获授权。直接运行假 Agent 入口后的真实超时测试已通过。Windows 下真实 CLI 的多层子进程清理仍需验证，系统拒绝 taskkill 时只能兜底终止直接子进程。
- Git 快照会为未忽略的文件生成本地 Git 对象。没有创建提交或分支，未引用的树可能被后续 Git 垃圾回收清除。超大仓库受单条 Git 命令 10 秒和 32 MiB 输出上限约束。非 Git 清单根据大小与修改时间判断，忽略目录及符号链接不跟踪。
- 语言包检查仍有 31 条警告，未修改 CodeBuddy 管辖文件。

## CodeBuddy 对接清单

以下键已在中文语言包中核对，两种语言的整体检查无错误。保留现有命名。

| 前缀 | 后缀 |
| --- | --- |
| `errors.demand.` | projectRequired、requirementRequired、rejectReasonRequired、denyReasonRequired、notFound、invalidState、pathMissing、agentUnavailable、permissionUnsupported、planRejectLimit、retryLimit、rollbackUnsupported、rollbackFailed、planGenFailed |
| `errors.permission.` | notFound |
| `errors.` | PLAN_REJECT_LIMIT、PLAN_GEN_FAILED、EXEC_FAILED、EXEC_LIMIT、VERIFY_LIMIT、TIMEOUT、APP_CRASH、LEGACY |
| `permission.risk.` | delete、overwrite、systemCommand、outsideProject、unknown |
| `demand.log.` | planStarted、planReady、executeStarted、executeFinished、executeFailed、verifyStarted、verifyReady、aborted、permissionAllowed、permissionDenied、permissionTimeout、rollbackDone、rollbackUnsupported、queued |

事件为 `demand.updated`、`demand.log`、`permission.requested`。系统日志按 code 和 args 即时翻译，CLI 文本按原文显示。可重试需同时满足 FAILED、currentPlanId 非空、执行重试未满 3 次且失败码属于 EXEC_FAILED、TIMEOUT、APP_CRASH。取消排队后从列表移除，调用方刷新列表。

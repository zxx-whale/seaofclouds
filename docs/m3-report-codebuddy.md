# M3 回传报告（CodeBuddy：渲染层页面/组件/store/样式/i18n locale）

日期：2026-12-24
范围：WorkflowPage、DemandsPage、PermissionDialog、demand/permission store、M3 IPC 封装与错误码映射、demand 组件、base.css、中英 locale。

## 改动文件

- `src/renderer/src/lib/ipc.ts`
  - 新增 M3 DTO 兼容类型（DemandDto/DemandDetail/PlanDto/AcceptanceReportDto/AttemptDto/LogLine/PermissionDto 等，字段对齐 `docs/.m3-contract.md` §4；与 Codex 落盘后的 `shared/types.ts` 结构一致）。
  - 新增 `demands.*` / `permissions.respond` / `onDemandUpdated` / `onDemandLog` / `onPermissionRequested` 封装；事件订阅在通道缺失时安全降级为空监听。
  - `ERROR_KEY_BY_CODE` 补齐全部新错误码：`demand.projectRequired/requirementRequired/rejectReasonRequired/denyReasonRequired/notFound/invalidState/pathMissing/agentUnavailable/permissionUnsupported/planRejectLimit/retryLimit/rollbackUnsupported/rollbackFailed/planGenFailed`、`permission.notFound` → `errors.<code>`。
- `src/renderer/src/lib/demand.ts`（新增）
  - 状态/阶段/失败码/风险类型/变更类型/尝试类型与状态的显式 key 映射（不拼 key）；`canRetryDemand` 与主进程状态机一致（FAILED + `TIMEOUT/APP_CRASH/EXEC_FAILED` + 执行/方案计数未封顶 + 有当前方案）；队列/规划判断；`DEMAND_LOG_CODE_KEY`（14 个 `demand.log.*` 白名单）；日志 step 进度解析（`args.step/stepIndex`，无则由首步骤静态推进）。
- `src/renderer/src/stores/demandStore.ts`（新增）
  - demands 列表、详情缓存与 detailError、按 attemptId 的日志缓存（seq 去重合并、live 上限 2000、加载更早每页 500、显式加载更早后上限 4000）、`demand.updated` 实时替换并刷新已缓存详情、`demand.log` 批量追加、全部需求操作（create/list/get/approve/reject/abort/retry/cancelQueued/accept/rejectAcceptance/getDiff/rollback）。
- `src/renderer/src/stores/permissionStore.ts`（新增）
  - 全局权限请求队列与响应状态；模块加载时即订阅 `onPermissionRequested`，避免窗口 `did-finish-load` 时主进程 `replay()` 早于 React 挂载而漏弹窗；响应 `permission.notFound` 自动出队。
- `src/renderer/src/components/ui/Dialog.tsx`
  - 新增可选 `onOpenAutoFocus`，用于 PermissionDialog 默认聚焦「拒绝」。
- `src/renderer/src/components/demand/`（新增）
  - `StatusLabel.tsx`：7 状态圆点 + 文字，灰/强调点/绿/红/次级配色；PLANNING/VERIFYING 追加阶段文案。
  - `LocaleBadge.tsx`：`plan.locale/report.locale` 与当前界面语言不一致时显示“English/简体中文”，title 提示“此内容生成于 …”。
  - `CollapsiblePanel.tsx`：可折叠面板（aria-expanded/aria-controls，默认展开）。
  - `PlanPanel.tsx`：方案版本/摘要/正文（与摘要不重复时）/步骤/验收标准/风险、驳回理由、LocaleBadge、底部操作插槽。
  - `LogPanel.tsx`：默认展开可折叠；`role="log"` 且不设 aria-live；等宽 13px、最大高 360px；最新在底部、自动跟随；用户上滚暂停并显示「跳到最新」；「加载更早」；app 行按当前语言用 `DEMAND_LOG_CODE_KEY` + `t(code,args)` 重译，cli 行原样；错误提示不吞错。
  - `ReportPanel.tsx`：总体结果与逐条 PASS/FAIL（图标 + 文字，未通过整项标红）、criterionId 回查方案验收文本、证据、LocaleBadge。
  - `DiffPanel.tsx`：Git 变更文件列表（新增/修改绿、删除红、重命名说明、二进制标记、增删统计）、patch 行着色、非 Git 顶部「仅变更清单，不支持回滚」说明、有改动且未回滚时显示「回滚」+ 二次确认 Dialog + 已回滚时间；加载/错误可见。
  - `DemandRow.tsx`：历史行默认收纳需求内容（标题/箭头展开）；标题 + 状态紧跟 + 失败红字「失败：原因」；项目名 + 24h 时间；「已重试 x/3」及分开的「方案驳回 n/3」「执行重试 m/3」；右侧按钮左→右为查看方案/细节回溯/验收报告；同行仅一个面板，查看方案自动收起需求内容；展开显示完整标题、失败信息、需求内容、重试记录（attempt 时间线）、方案/Diff/报告；排队位置 + 取消排队；满足条件显示「再次执行」。
  - `PermissionDialog.tsx`：风险类型红点 + 文案、操作内容、命令（有则显示）、影响路径列表、执行 Agent、`mm:ss` 倒计时（至 expiresAt，归零自动拒绝一次）、默认焦点「拒绝」、Esc/关闭等同拒绝、响应 `permissions.respond`、错误就地显示。
  - `FailureDetails.tsx`：失败原因（`errors.<failureCode>` 或回退）、`failureDetail` 原始详情、失败步骤、失败时间。
  - `ReasonDialog.tsx`：驳回方案/否决验收共用必填理由弹窗，空值提示脑图原文。
- `src/renderer/src/pages/workflow/WorkflowPage.tsx`（重写）
  - 需求下发表单：项目下拉仅受管项目、路径失效项禁用并标注；Agent 下拉仅启用项，按项目 `defaultAgentId` → 全局默认 → 首个启用项取值并可切换；200px 文本域；Ctrl+Enter 提交（`isComposing`/keyCode 229 不触发）；无项目/无需求分别提示 `demand.validation.projectRequired` / `requirementRequired`（字段下方 aria-invalid/aria-describedby + role=alert），提交按钮始终可点；成功后清空文本并展示活跃需求；错误 Toast + 行内 ErrorNotice 不吞错。
  - 活跃需求列表：本次会话跟踪到的需求在进入 FAILED/SUCCESS/ABORTED 后仍保留卡片以展示终态提示；新需求实时出现。
- `src/renderer/src/pages/workflow/ActiveDemandPanel.tsx`（新增）
  - 按状态渲染：PENDING/PLANNING 加载；QUEUED 队列位置 + 取消排队；PLAN_REVIEW PlanPanel + 同意并执行/驳回（必填理由）；RUNNING 海平线 2px 进度轨（transform scaleX 静态推进、无循环动画）+ 当前步骤/步骤计数 + 中止二次确认 + LogPanel；AWAITING_ACCEPTANCE VERIFYING 报告生成中 / ACCEPT_WAITING 验收面板 + 通过/否决（必填理由）；FAILED 失败详情 + 可重试时「再次执行」；ABORTED/SUCCESS 状态提示（含保留改动、不自动提交 Git）。
- `src/renderer/src/pages/demands/DemandsPage.tsx`（重写）
  - 历史列表（按创建时间倒序）、刷新、加载/错误 Toast、空状态使用新 `demand.history.*` 文案，行组件为 `DemandRow`。
- `src/renderer/src/app/App.tsx`、`src/renderer/src/app/AppShell.tsx`
  - App 启动需求事件订阅（`demandStore.start()` 清理返回值）；PermissionDialog 全局挂载在 App（I18nProvider 内，早于设置加载完成）。
- `src/renderer/src/styles/base.css`
  - 追加 M3 样式：表单/下拉/keycap、活跃需求卡、海平线进度轨、状态标签/LocaleBadge、Plan/Report/Diff/Log 面板、历史行与展开面板、权限弹窗、失败提示；全部使用语义 token、无渐变/发光；英文换行/收缩（min-width:0、flex-wrap、overflow-wrap）；保留既有 `prefers-reduced-motion` 与 responsive 规则。
- `src/shared/i18n/locales/zh-CN.json`、`en-US.json`
  - 保留全部旧 key，新增 176 个 M3 key（总 426），中英 key/占位符/复数一致。未触碰 `src/shared/i18n/index.ts`、`types.ts`、`format.ts`。

## 新增 i18n key（按命名空间）

- `workflow.*`：表单标题/项目/Agent/需求标签与占位、路径失效项、空项目提示、提交/提交中、Ctrl+Enter keycap 与提交提示、活跃需求标题、空状态。
- `demand.status.withStage`、`demand.stage.*`（planning/queued/executing/verifying/acceptWaiting/done）。
- `demand.queue.cancel`、`demand.queue.cancelled`（复用既有 `demand.queue.ahead` + `.one/.other`）。
- `demand.retry.planRejects`、`demand.retry.execRetries`、`demand.retry.records`、`demand.attempt.kind.*`、`demand.attempt.status.*`（复用既有 `demand.retry.count`、`demand.retry.limitReached`、`demand.plan.rejectLimitReached`）。
- `demand.plan.*`：title/version/summary/steps/acceptance/risks/content/rejectReason/approve/reject/rejectDialog.*/empty。
- `demand.execute.*`：planning/running/currentStep/stepProgress/abort/abortDialog.*/abortedNotice/errorDetail/failureStep/failedAt/successNotice。
- `demand.acceptance.*`：title/verifying/pass/reject/rejectDialog.*/overall.*/item.*/evidenceLabel/empty/pending。
- `demand.history.*`：empty.*/requirement/expand/collapse/failedPrefix/attemptMeta/noAttempts。
- `demand.action.*`：viewPlan/viewPlanAria/trace/traceAria/report/reportAria/retry/rollback/rollbackDialog.*/rollbackDone/rollbackSuccess。
- `permission.*`：title/description/risk.{delete,overwrite,systemCommand,outsideProject,unknown}/operation/command/paths/agent/countdown/countdownExpired/deny/allow/none。
- `diff.*`：title/nonGitNotice/empty/files/patch/patchEmpty/binary/change.{added,modified,deleted,renamed}/additions/deletions/renamedFrom。
- `log.*`：title/jumpLatest/loadEarlier/loadingEarlier/empty。
- `demand.log.*`（契约 §4 全部 14 个）：planStarted、planReady、executeStarted、executeFinished、executeFailed、verifyStarted、verifyReady、aborted、permissionAllowed、permissionDenied、permissionTimeout、rollbackDone、rollbackUnsupported、queued。
- `localeBadge.*`：zhCN/enUS/hint。
- `errors.demand.*`：契约 §3 全部新错误码对应 key（projectRequired、requirementRequired、rejectReasonRequired、denyReasonRequired、notFound、invalidState、pathMissing、agentUnavailable、permissionUnsupported、planRejectLimit、retryLimit、rollbackUnsupported、rollbackFailed、planGenFailed）+ failureUnknown。
- `errors.permission.notFound`。
- 失败码：`errors.PLAN_REJECT_LIMIT`、`errors.PLAN_GEN_FAILED`、`errors.EXEC_FAILED`、`errors.EXEC_LIMIT`、`errors.EXEC_TIMEOUT`、`errors.VERIFY_LIMIT`、`errors.APP_CRASH`、`errors.TIMEOUT`、`errors.LEGACY`。

缺失说明：无缺失；契约要求的 key 全部存在。`check:i18n` 的 31 条 warning 均为“未被引用的 key”（包含历史保留 key 如 `placeholder.*`、`demand.retry.limitReached`、`errors.app.initFailed` 等，以及 M2 遗留未用 key），无裸中文告警。

## 自测命令与真实结果

- `pnpm typecheck` → 通过（无输出错误；`TYPECHECK_OK`）。
- `pnpm check:i18n` → `i18n check: 426 keys, 0 error(s), 31 warning(s)` / `Result: OK`；无 `Hardcoded Chinese` 警告。
- `pnpm test` → `Test Files 8 passed (8)`, `Tests 66 passed (66)`（含 Codex 的 m3-logic/m3-flow/m3-ipc 与 i18n/format/localeResolver）。
- `pnpm exec electron-vite build` → 构建通过（main/preload/renderer 全部产出成功；renderer bundle `out/renderer/assets/index-*.js`、`index-*.css`）。

## 风险与说明

- **海平线进度轨**：主进程当前 app 日志不携带步骤参数（`AttemptLog.app()` 无 args），前端优先解析 app 日志的 `args.step/stepIndex`，无参数时回退为原方案首步骤的静态比例推进（不循环动画）。若后续主进程在日志 args 中补充当前步骤，界面无需改动即可按步骤推进。
- **Progress/Permission 时序**：PermissionDialog 通过 `permissionStore` 在模块加载时即订阅并缓冲权限请求，规避主进程 `did-finish-load` 后 `replay()` 早于 React 首帧挂载的竞态；同时支持多个请求排队串行确认。
- **DTO 双份定义**：`lib/ipc.ts` 为并行开发保留本地 M3 DTO 兼容类型（已与 Codex 落盘的 `shared/types.ts` 字段核对一致）；后续若共享类型调整字段，需要同步本地类型或改为直接复用 `shared/types`。
- **重试按钮条件**：`canRetryDemand` 已对齐 `demandMachine.ts`（仅 `TIMEOUT/APP_CRASH/EXEC_FAILED` 且执行次数 <3、方案驳回 <3、有当前方案可重试）。
- **回滚按钮条件**：DiffPanel 在 Git 且有文件变更且尚未回滚时显示「回滚」；主进程对 RUNNING 等状态会返回 `demand.invalidState`，前端通过 Toast + 弹窗内 ErrorNotice 呈现，不吞错。
- **日志存储**：live 日志按 seq 去重并限制最近 2000 行；用户显式「加载更早」时暂停跟随、保留滚动位置并最多保留 4000 行，避免新日志冲掉刚加载的历史行（代码中已留 `shortcut:` 注释）。
- 未修改 `package.json`、`src/main/**`、`src/preload/**`、`src/shared/` 其它文件、`scripts/**`、`tests/**`、方案/脑图/`.m3-*`；未执行任何 git commit/reset/clean，未安装依赖。

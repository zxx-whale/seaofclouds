# M5 渲染层 + i18n 报告（CodeBuddy）

日期：2026-12-24  
范围：`docs/.m5-contract.md` §1.1 类型使用、§1.2 IPC 封装（渲染侧）、§3 渲染层全部、§4 相关验收支撑。  
并行方：Codex（主进程/preload/shared/迁移/scheduler/执行器/测试/依赖），未触碰其文件。

## 1. 交付文件

### 新增
- `src/renderer/src/lib/automation.ts`
  - 规则摘要、Job/Flow/Step 状态文案与色调映射、`formatRunDuration`、`automationErrorText`、`statusToneClass`。
- `src/renderer/src/stores/automationStore.ts`
  - `jobs / jobRuns / templates / flowRuns / missed / status` 状态与加载/刷新动作。
  - `start()` 订阅 `window.api.onAutomationUpdated`，按 `scope` 刷新：`jobs→listJobs+getStatus`、`jobRuns→已缓存 job 的 runs`、`templates→listTemplates`、`flows→listFlowRuns`、`missed→getMissed`、`status→getStatus`；并在 App 挂载时拉取 `missed/status`。
  - 保存/删除/启停任务、保存/删除模板、运行/确认/续跑流程、解决错过补跑等动作。
- `src/renderer/src/components/automation/MissedRunsPrompt.tsx`
  - `missed.count > 0` 时不可关闭的 Radix Dialog：标题 `automation.missed.title`、正文复用 `automation.missedRuns`（`{{count}}`）、错过任务名列表、「跳过」「补跑」→ `resolveMissed(false/true)`，执行中禁用，失败 Toast。
- `src/renderer/src/pages/automation/AutomationPage.tsx`
  - 顶部暂停提示条（`status.pausedAll` → 「已暂停全部定时任务」）。
  - `SegmentedControl` 两 Tab：定时任务 / 流程任务。
  - 定时任务列表 + 新建/编辑/删除/执行记录入口、启用开关、下次执行时间（运行中显示「执行中…」）。
  - 流程模板列表 + 运行/编辑/删除入口；下方挂载流程运行面板。
- `src/renderer/src/pages/automation/JobDialog.tsx`
  - 定时任务表单：名称、项目/Agent 下拉（项目路径失效禁用并提示；Agent 仅启用）、需求/指令、规则 Segmented（每天/每周/每月/自定义 Cron，时间/星期多选/每月日/Cron 输入）、产出目录只读 + `pickFolder()`、产出语言 Segmented（新建默认当前界面语言）、内联校验（`.field-error role=alert`）、提交失败 Toast/ErrorNotice。
- `src/renderer/src/pages/automation/JobRunsDialog.tsx`
  - 打开时拉取 `getAutomationJobRuns(jobId)`；展示触发类型/时间、状态、耗时、产出路径、错误；`SKIPPED` 与 `errorCode==='automation.skipped'` 显示 `automation.skipped`；空状态「暂无执行记录」。
- `src/renderer/src/pages/automation/FlowTemplateDialog.tsx`
  - 模板表单：名称、说明、项目/Agent、默认产出目录（可选，选择/清除）、产出语言；步骤编辑器（标题/指令/人工确认 Switch/上移/下移/删除/添加步骤），上移下移调换顺序保存，新步骤不传 `id`，至少 1 步且逐项校验。
- `src/renderer/src/pages/automation/RunFlowDialog.tsx`
  - 显示模板名/步骤数/默认产出语言；可选用户指令；输出目录必填（默认模板 `outputDir`，可 `pickFolder()`）；开始运行成功后关闭并高亮展开新运行。
- `src/renderer/src/pages/automation/FlowRunsPanel.tsx`
  - 流程运行列表：状态、开始时间、耗时、输出路径；`WAITING_CONFIRM` 显示「待确认：步骤标题」+「确认继续」「拒绝」；`FAILED` 显示「从失败步骤续跑」；点击展开步骤详情（序号/标题/状态/人工确认标签/多次尝试/步骤输出可展开滚动/失败错误）。
- `docs/m5-report-codebuddy.md`（本文件）。

### 修改（仅限 CodeBuddy 独占可写范围）
- `src/renderer/src/lib/ipc.ts`
  - 复用/再导出 `src/shared/types.ts` 中 Codex 新增的 M5 DTO 类型。
  - 新增 `M5Bridge` 兼容访问与 `window.api.automation.*` 封装（`listAutomationJobs` 等 16 个方法）、`onAutomationUpdated`。
  - 补齐 `automation.*` 错误码 → `errors.automation.*` 映射，并补充 `TIMEOUT/APP_CRASH/EXEC_FAILED/EXEC_TIMEOUT` 映射。
- `src/renderer/src/app/Sidebar.tsx`：工作流组新增「自动化」→ `/automation`（`Clock` 图标，`nav.automation`）。
- `src/renderer/src/app/routes.ts`：新增 `/automation` 路由标题 `nav.automation`。
- `src/renderer/src/app/router.tsx`：在 `AppShell` 内挂载 `AutomationPage`。
- `src/renderer/src/app/App.tsx`：启动 `automationStore.start()`；挂载全局 `MissedRunsPrompt`（与 `PermissionDialog` 同级，位于 `ToastProvider` 内）。
- `src/renderer/src/styles/base.css`：追加 M5 自动化样式（暂停提示条、星期选择、路径选择、运行记录、步骤编辑器、流程运行卡片/步骤输出、错过弹窗列表、`status-label--warning`），复用现有 Linear token 与既有组件类。
- `src/shared/i18n/locales/zh-CN.json` / `en-US.json`
  - 新增 `nav.automation`、`notification.flowConfirm.title/body`（`{{name}}`）、全部 11 个 `errors.automation.*`、`automation.*` 页面文案（任务、表单、校验、执行记录、规则/星期摘要、模板编辑、运行流程、流程运行、步骤状态/输出、错过补跑）。
  - 复用既有 `automation.missedRuns`、`automation.skipped`、`tray.pauseAllSchedules`、`localeBadge.*`、`workflow.project.missing` 等；未删除或改名任何旧 key。

## 2. 自测真实输出

### `pnpm typecheck`
```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
TYPECHECK_EXIT=0
```
（0 TS 错误；`src/shared/types.ts` 的 M5 类型在并行期间已由 Codex 落盘，渲染层按其 import/再导出。）

### `pnpm check:i18n`
```text
i18n check: 720 keys, 0 error(s), 40 warning(s)
Result: OK
I18N_EXIT=0
```
- error 为 0：中英 key 集合一致、占位符一致、无空值、无裸中文告警。
- warning 为既有未引用旧 key 与 `notification.flowConfirm.title/body`（由主进程使用，本侧暂未引用）；本次新增的自动化页面 key 均已引用（`automation.flowRuns.toggleAria` 用作展开按钮 `title`）。

### `pnpm exec electron-vite build`（附加验证打包）
```text
out/main/index.js     209.67 kB  built in 582ms
out/preload/index.cjs   6.00 kB  built in 41ms
out/renderer/assets/index-Cz7VfOAj.css 74.98 kB
out/renderer/assets/index-Bp-DYp0A.js  1,315.45 kB
EXIT=0
```
（渲染层 TSX/CSS 打包通过；该次构建时 Codex 的 preload/main 自动化接线尚未完成。）

## 3. 依赖、缺口与风险

1. **运行期依赖 Codex preload/main IPC 接线**：截至本报告生成时，`src/preload/index.ts` / `src/preload/api.d.ts` 尚未出现 `automation` 与 `onAutomationUpdated`，`src/main/ipc/automation.ts` 与 scheduler/flowService IPC 尚未落盘。渲染层已按契约 §1.2 的 `window.api.automation.*` 与顶层 `window.api.onAutomationUpdated(cb)` 签名实现，并用可选 bridge 访问以保证并行期编译通过；若 Codex 最终接线路径或方法名与契约不同，需要联调调整 `lib/ipc.ts`。
2. **通知文案**：`notification.flowConfirm.title/body` 已写入双语文案（`{{name}}` 占位符），待主进程流程确认通知使用。
3. **行为依赖后端**：规则校验/非法 Cron、Agent 可用性、输出目录可写性、`output_locale` 持久化、30 条记录清理、错过补跑顺序、人工确认/续跑状态机均由 Codex 主进程实现；渲染层按 DTO/`ApiResult` 展示并映射错误码。
4. **事件刷新**：主进程每次状态变化广播 `automation.updated`；渲染层按 scope 全量刷新对应列表（`jobs` 同时刷新 jobs/status）。若后端事件缺失，本地操作仍即时更新 store，但外部触发（定时到点/托盘暂停/流程后台推进）将依赖事件到达。
5. **边界**：未新增依赖；未改动 `src/main/**`、`src/preload/**`、`src/shared/types.ts` 等契约外文件（仅编辑允许的双语 locale）；未执行 `git commit/reset/clean`；未运行/改动 tests（Codex 负责）。时间显示复用 `formatDateTime(locale, …)`（24 小时）。

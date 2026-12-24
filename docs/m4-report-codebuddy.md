# M2 增补 + M4 渲染层 / i18n 报告（CodeBuddy）

日期：2026-12-24。依据：`docs/.m4-contract.md`、`docs/.m3-contract.md` §1。仅改动独占可写范围。

## 1. 改动文件

- `src/shared/i18n/locales/zh-CN.json`、`en-US.json`
- `src/renderer/src/lib/ipc.ts`（`SettingsPatch`、`AgentRole`、`DemandDifficulty`、`exportDiagnostics`、`setAgentRoles`、`roleMissing` 错误码与角色参数本地化、`DemandDto.difficulty/estimatedTokens`）
- `src/renderer/src/lib/demand.ts`（`demand.roleMissing` 失败码映射）
- `src/renderer/src/components/demand/FailureDetails.tsx`（`demand.roleMissing` 角色参数本地化）
- `src/renderer/src/stores/agentStore.ts`（`setRoles` 乐观更新 + 失败回滚）
- `src/renderer/src/stores/settingsStore.ts`（`update(patch: SettingsPatch)`）
- `src/renderer/src/pages/agents/LocalAgentsPanel.tsx`（移除逐 Agent 能力开关；行标题角色标签；工具栏「权限设置」+ Radix Dialog 多选角色；仅提交变化 Agent）
- `src/renderer/src/pages/agents/ProvidersPanel.tsx`（4 协议映射、移除 azure 预设/协议引用）
- `src/renderer/src/pages/workflow/WorkflowPage.tsx`（难度 Segmented + 实时 `estimateTokens` 预估；仅 enabled 且 `hasRole(execute)` 的 Agent；无执行 Agent 时提示并禁用提交；提交带 `difficulty`）
- `src/renderer/src/pages/projects/ProjectsPage.tsx`（列表、重命名/配置/移除确认框不再展示绝对路径；保留路径失效标识与全部 IPC）
- `src/renderer/src/pages/settings/SettingsPage.tsx`（外观 + 通知 / 运行 / 超时 / 诊断 五组卡片；数字输入失焦/回车校验与失败回滚；日志级别 Segmented；导出诊断包）
- `src/renderer/src/pages/onboarding/OnboardingPage.tsx`（新增：4 步引导、右上角语言切换、步骤指示、项目选择、Agent 检测、模型步可跳过/完成）
- `src/renderer/src/app/AppShell.tsx`（`snapshot && !snapshot.onboardingDone` 重定向 `/onboarding`）
- `src/renderer/src/app/router.tsx`（`/onboarding` 位于 AppShell 之外）
- `src/renderer/src/styles/base.css`（角色标签/对话框、难度预估行、设置分节与数字输入、引导页样式；沿用 Linear token，含 reduced-motion 兼容）

`demandStore.create` 入参类型为 `CreateDemandInput`（来自 `lib/ipc.ts`），已包含 `difficulty?: DemandDifficulty` 并原样透传 `createDemand`，无需额外修改 `demandStore.ts`。

## 2. 契约核对

- shared 导入与契约 §1.1 一致：`AGENT_ROLES/AgentRole`、`hasRole`（`shared/agentRoles.ts`）；`DemandDifficulty`、`estimateTokens`（`shared/tokens.ts`）；`SettingsPatch`、`SettingsSnapshot.notifications/runtime/timeouts/onboardingDone`（`shared/types.ts`）。实现完成时 Codex 文件已落盘，签名一致。
- `window.api` 新方法（`agents.setRoles`、`app.exportDiagnostics`、`settings.update(SettingsPatch)`）在 `lib/ipc.ts` 通过扩展断言封装，兼容 preload 类型尚未更新时的并行开发；`src/preload/api.d.ts` 由 Codex 更新，我方未触碰。
- i18n 删除 key 仅限 `providers.protocol.azureOpenai`、`providers.preset.azure`；`providers.protocol.googleGemini` 改为 `Gemini API`，新增 `providers.protocol.openaiResponses`。
- `shortcut:` 技能策略：不新增 skill 限制字段与权限拦截，仅在权限设置对话框展示 `agents.roles.note`（当前不存在 skill 权限门，默认全员可用；未来引入 skill 权限时再升级为独立配置）。

## 3. 自测真实输出

### 3.1 `pnpm check:i18n`

```
i18n check: 519 keys, 0 error(s), 46 warning(s)
Result: OK
```

- 46 个 warning 均为既有/主进程待引用 key（如 `notification.*` 待 Codex `notificationService` 落地后引用、旧预留 key 等），无 error、无渲染层裸中文告警。

### 3.2 web（渲染层）类型检查

执行 `pnpm exec tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo`：

```
WEB_EXIT=0
```

### 3.3 `pnpm typecheck`（连带 node 工程）

```
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
src/main/services/providerModels.ts(20,12): error TS2367: This comparison appears to be unintentional because the types '"openai-compatible" | "openai-responses" | "anthropic-messages" | "google-gemini"' and '"azure-openai"' have no overlap.
src/main/services/providerModels.ts(27,10): error TS2678: Type '"azure-openai"' is not comparable to type '"openai-compatible" | "openai-responses" | "anthropic-messages" | "google-gemini"'.
src/main/services/providerModels.ts(55,10): error TS2678: Type '"azure-openai"' is not comparable to type '"openai-compatible" | "openai-responses" | "anthropic-messages" | "google-gemini"'.
src/main/services/settingsService.ts(63,5): error TS2739: Type '{ settings: AppSettings; resolvedLocale: Locale; resolvedTheme: "light" | "dark"; }' is missing the following properties from type 'SettingsSnapshot': notifications, runtime, timeouts, onboardingDone, appVersion
```

以上 4 条均位于 Codex 独占可写的 `src/main/**`（并行开发中间态：`providerModels` 仍含 `azure-openai` 分支、`settingsService` 快照尚未扩展），按契约未越界修改；因 `&&` 短路，修复后 web 检查将随 `pnpm typecheck` 一并执行（已单独验证 web 为 0 错误）。

## 4. 依赖 Codex / 风险

- 依赖 Codex：`src/main/**` 上述类型缺口、`src/preload/**` 新 API 暴露（`agents.setRoles` / `app.exportDiagnostics` / `settings.update` 嵌套 patch 与 `SettingsSnapshot` 全字段）及 `notification.*` 文案引用。
- UI 依据契约假定 `AgentDto.roles` 与 `SettingsSnapshot.notifications/runtime/timeouts` 始终存在；SettingsPage 对缺失分组做了默认值兜底，WorkflowPage 对 `roles` 非数组做了防御性过滤，LocalAgentsPanel 对空 roles 安全展示。
- 数字输入采用失焦/回车提交，失焦非法值恢复旧值并 Toast；`autoStart`/`closeToTray`/通知/超时/日志级别等实际副作用由 Codex 主进程实现，渲染层仅验证调用与快照刷新。
- 按契约 §0：不安装 Playwright、不执行真实 Claude Code 手工闭环；真实系统通知/开机自启需 Hermes 在隔离环境验证调用与持久化。

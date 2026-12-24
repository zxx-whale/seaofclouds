# M2 渲染层报告（CodeBuddy）

日期：2026-12-24
范围：`src/renderer/**`、`src/shared/i18n/locales/zh-CN.json`、`src/shared/i18n/locales/en-US.json`、`docs/m2-report-codebuddy.md`。未触碰 `package.json`、`src/main/**`、`src/preload/**`、`src/shared` 其它文件、`scripts/**`、`tests/**`、方案/脑图/`.m2-*` 文件；未执行任何 git 写操作；未执行 `pnpm install`。

## 1. 改动文件清单

### 页面与组件
- `src/renderer/src/pages/projects/ProjectsPage.tsx`：空状态 +「添加项目」（`app.pickFolder` → `projects.add`）；列表展示名称、路径、添加时间（`formatDateTime`）、关联需求数、Git 分支；路径失效行置灰并标注「路径不存在」；重命名弹窗（仅改显示名、必填校验）；配置弹窗（默认 Agent 下拉：全局默认 + 已启用 Agent、项目说明、技术栈、忽略目录增删、Git 分支显示 + 检测分支按钮）；移除二次确认，确认说明复用「仅从列表中移除，不删除本地文件」；进入页面与手动刷新调用 `projects.checkPaths`；错误 Toast 使用错误码文案，表单/Dialogs 内使用 `ErrorNotice` 就近展示。
- `src/renderer/src/pages/agents/AgentsPage.tsx`：顶部分段控件「本地 Agent / 模型提供商」（`SegmentedControl`）。
- `src/renderer/src/pages/agents/LocalAgentsPanel.tsx`：重新检测（`agents.detect`）、手动选择路径（`app.pickFile` → `agents.addManual`，无效路径按 `agent.pathInvalid` 提示「路径无效或不可执行」）；行显示名称、类型（含自定义 fallback）、版本/版本未知、路径、能力标签（工具调用/流式输出/只读方案/权限回调，按 capabilities 布尔值展示 true 项，无则「暂无已验证能力」）、默认标记、启用 Switch、最近测试状态；联通测试（成功版本 / 失败原因 + 建议，`lastTestStatus` 持久化回显）、设为默认、删除二次确认（复用「仅移除管理记录，不卸载本地程序」，默认 Agent 删除由主进程返回 `agent.defaultCannotRemove` 并映射文案）。
- `src/renderer/src/pages/agents/ProvidersPanel.tsx`：已保存提供商列表（编辑、删除二次确认）；表单从共享 `providerPresets` 动态读取预设（含自定义），协议下拉仅 `openai-compatible` 且自定义默认不预选、必选校验；显示名称；地址 placeholder 为 DeepSeek 示例；API Key 密码输入，已存密钥以 `maskedKey` 占位且不回显明文，留空保留旧密钥；模型输入 +「获取可用模型」+ 结果下拉；保存；测试连接（成功显示「连接成功」，失败红字展示服务端 `detail`）；删除二次确认；密钥加密存储说明文案。
- `src/renderer/src/components/ui/ErrorNotice.tsx` + `index.ts`：统一的就近错误提示（错误码本地化 + 附加 `detail`）。
- `src/renderer/src/styles/base.css`：新增 M2 最小样式（工具栏、列表行、置灰失效行、标签、表单网格、内联结果、忽略目录、卡片、内联错误等），沿用现有 Linear token；无渐变/发光/emoji/阴影滥用，不破坏 `prefers-reduced-motion` 与焦点规则。

### IPC / 状态
- `src/renderer/src/lib/ipc.ts`：复用 `src/shared/types.ts` 与 `src/preload/api.d.ts` 的类型；封装 M2 全部 `window.api.app/projects/agents/providers` 方法；`ApiResult<T>` 解包为 `unwrapResult`（失败抛 `ApiError`）；显式错误码 → i18n key 映射（`errors.<code>`，未收录 code 兜底 `errors.unknown`）；提供 `apiErrorMessage` / `apiErrorDetail` / `errorCodeOf` / `errorMessageKey`。
- `src/renderer/src/stores/projectStore.ts`：`projects / loading / error`，`refresh(checkPaths)`、`add`、`update`、`remove`、`detectGit`，操作后刷新并抛出错误供页面 Toast。
- `src/renderer/src/stores/agentStore.ts`：`agents / loading / error`，`load`、`detect`、`addManual`、`test`、`setEnabled`、`setDefault`、`remove`，操作后刷新并保留测试结果刷新后的 `lastTestStatus`。
- `src/renderer/src/stores/providerStore.ts`：`providers / loading / error`，`load`、`save`、`remove`、`test`、`fetchModels`。

### i18n locale
- `src/shared/i18n/locales/zh-CN.json`、`en-US.json`：保留全部现有 key 不改名不删除，新增 126 个 M2 key，两份 key 集合与占位符一致；中文按脑图原句；英文 sentence case、无感叹号。

### 文档
- `docs/m2-report-codebuddy.md`：本报告。

> 说明：工作区中 `src/main/**`、`src/preload/**`、`src/shared/types.ts`、`src/shared/providerPresets.ts`、`scripts/smoke.mjs`、`tests/unit/m2-*.test.ts` 等改动由 Codex 并行产生，我方未触碰。`out/` 为 `electron-vite build` 生成物。

## 2. 新增 i18n key 清单（126 个）

### dialog（2）
- `dialog.pickFolder.title`（选择项目文件夹 / Select project folder）
- `dialog.pickFile.title`（选择本地 Agent 可执行文件 / Select a local agent executable）

### errors（11）
- `errors.project.duplicatePath`（该项目已在管理列表中 / This project is already in the list）
- `errors.project.pathInvalid`（项目路径无效 / The project path is invalid）
- `errors.project.pathNotFound`（路径不存在 / Path not found）
- `errors.project.notFound`（项目不存在或已被移除 / The project no longer exists）
- `errors.agent.pathInvalid`（路径无效或不可执行 / Invalid path or not executable）
- `errors.agent.notFound`（Agent 不存在或已被移除 / The agent no longer exists）
- `errors.agent.defaultCannotRemove`（默认 Agent 不可删除，需先切换默认 Agent / The default agent cannot be removed. Set another agent as default first.）
- `errors.provider.notFound`（模型提供商不存在或已被移除 / The provider no longer exists）
- `errors.provider.testFailed`（连接测试失败 / Connection test failed）
- `errors.provider.fetchModelsFailed`（获取可用模型失败 / Failed to fetch available models）
- `errors.secret.unavailable`（系统安全存储不可用，无法保存密钥 / System secure storage is unavailable. The key cannot be saved.）

### projects（36）
- `projects.add`
- `projects.empty.title`
- `projects.empty.description`
- `projects.add.success`
- `projects.refresh.success`
- `projects.addedAt`
- `projects.demandCount`
- `projects.gitBranchDisplay`
- `projects.rename`
- `projects.renameAria`
- `projects.rename.title`
- `projects.rename.label`
- `projects.rename.required`
- `projects.rename.success`
- `projects.configure`
- `projects.configureAria`
- `projects.config.title`
- `projects.config.description`
- `projects.config.techStack`
- `projects.config.defaultAgent`
- `projects.config.defaultAgent.global`
- `projects.config.ignoreDirs`
- `projects.config.ignoreDirs.empty`
- `projects.config.ignoreDirs.inputLabel`
- `projects.config.ignoreDirs.placeholder`
- `projects.config.ignoreDirs.add`
- `projects.config.ignoreDirs.remove`
- `projects.config.gitBranch`
- `projects.config.gitBranch.none`
- `projects.config.detectGit`
- `projects.config.success`
- `projects.remove.title`
- `projects.remove.action`
- `projects.remove.confirmAction`
- `projects.removeAria`
- `projects.remove.success`

### agents（40）
- `agents.tabs.label`
- `agents.tabs.local`
- `agents.tabs.providers`
- `agents.detect`
- `agents.manual`
- `agents.empty.title`
- `agents.empty.description`
- `agents.detect.success`
- `agents.detect.count`
- `agents.addManual.success`
- `agents.kind.claudeCode`
- `agents.kind.codex`
- `agents.kind.openCode`
- `agents.kind.custom`
- `agents.versionValue`
- `agents.versionUnknown`
- `agents.capabilities.label`
- `agents.capability.toolCall`
- `agents.capability.streaming`
- `agents.capability.readonlyPlan`
- `agents.capability.permissionHook`
- `agents.capabilities.empty`
- `agents.defaultBadge`
- `agents.enabled`
- `agents.enableLabel`
- `agents.enable.success`
- `agents.test.button`
- `agents.test.running`
- `agents.test.success`
- `agents.test.successVersion`
- `agents.test.notTested`
- `agents.test.reason`
- `agents.test.suggestion`
- `agents.suggestion.path`
- `agents.suggestion.env`
- `agents.suggestion.auth`
- `agents.setDefault`
- `agents.defaultSet.success`
- `agents.remove.title`
- `agents.remove.success`

### providers（37）
- `providers.list.title`
- `providers.list.empty`
- `providers.new`
- `providers.form.title.add`
- `providers.form.title.edit`
- `providers.preset.label`
- `providers.preset.deepseek`
- `providers.preset.dashscope`
- `providers.preset.zhipu`
- `providers.preset.moonshot`
- `providers.preset.openai`
- `providers.preset.custom`
- `providers.protocol.label`
- `providers.protocol.placeholder`
- `providers.protocol.openaiCompatible`
- `providers.name.label`
- `providers.baseUrl.label`
- `providers.apiKey.label`
- `providers.apiKey.keepHint`
- `providers.keyMasked`
- `providers.keyStorageNote`
- `providers.model.label`
- `providers.model.placeholder`
- `providers.model.fetchedLabel`
- `providers.model.selectPlaceholder`
- `providers.fetchModels`
- `providers.fetchModels.loading`
- `providers.fetchModels.empty`
- `providers.test.button`
- `providers.test.running`
- `providers.save.success`
- `providers.delete.title`
- `providers.remove.confirm`
- `providers.remove.success`
- `providers.validation.nameRequired`
- `providers.validation.protocolRequired`
- `providers.validation.baseUrlRequired`

复用的现有 key：`common.cancel/save/delete/edit/loading/refresh`、`project.remove.confirm`、`project.path.missing`、`agent.remove.confirm`、`agent.test.failed`、`provider.test.success`、`errors.unknown`。

## 3. 实跑命令与真实结果

| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | 成功，退出码 0（无错误输出） |
| `pnpm check:i18n` | 成功：`i18n check: 211 keys, 0 error(s), 34 warning(s)` / `Result: OK`；警告均为未引用 key（含现有 `placeholder.projects.*`、`placeholder.agents.*` 等历史 key），无裸中文警告 |
| `pnpm exec electron-vite build` | 成功：main / preload / renderer 三段均构建通过（renderer JS 1,030.09 kB，CSS 32.30 kB） |
| `pnpm test` | 31 passed，2 failed。失败仅在 Codex 新增的 `tests/unit/m2-services.test.ts`，原因：`better-sqlite3` 原生模块按 `NODE_MODULE_VERSION 135` 编译，而当前 Node 需要 `137`（环境/依赖 ABI 不匹配），与渲染层代码无关；`i18n.test.ts`、`format.test.ts`、`localeResolver.test.ts`、`m2-logic.test.ts` 全部通过 |

## 4. 未完成 / 风险

1. **未运行实际 Electron UI 验收**：仅做类型检查、i18n 检查、构建与单测；页面交互（添加项目、Agent 检测/测试、提供商保存与测试连接）需 Hermes 启动应用后按验收清单实跑。
2. **`pnpm test` 的 2 个失败**：来自 `tests/unit/m2-services.test.ts` 的 `better-sqlite3` ABI 不匹配（Codex/环境依赖范围），需 Codex 或 Hermes 处理（如按 Electron/当前 Node ABI 重建原生模块，或在兼容 Node 下运行）；未自行改 `package.json` 或安装依赖。
3. **能力标签映射假设**：`structuredOutput → 工具调用`、`streamingJson → 流式输出`、`readonlyPlan → 只读方案`、`permissionHook → 权限回调`；按契约四项布尔与四个标签推断，若后端语义不同需调整 `CAPABILITY_ITEMS`。
4. **测试失败后的建议持久化**：主进程 `AgentDto` 仅持久化 `lastTestStatus/lastTestError`，因此刷新/重启后失败原因可显示，但排查建议仅在本次实时测试结果中显示；若需持久化建议需主进程增加字段（M2 契约 DTO 未包含）。
5. **测试连接失败文案**：失败时红字同时展示本地化错误标题（`errors.provider.testFailed`）与服务端 `detail`；若主进程在 `ProviderTestResult.error.code` 返回其他未收录 code，会落到 `errors.unknown`，但服务端 `detail` 仍保留显示。
6. **默认 Agent 禁用策略**：主进程在禁用默认 Agent 且无其他可用 Agent 时返回 `agent.defaultCannotRemove`（文案为默认 Agent 不可删除）；UI 按错误码映射展示，未额外定制文案。
7. **`placeholder.*` 旧 key**：M2 正式页面改用 `projects.empty.*`、`agents.empty.*`，旧 `placeholder.projects.*` / `placeholder.agents.*` 保留未删、当前未被引用（仅有警告，不影响检查通过）。
8. **新增依赖**：无。

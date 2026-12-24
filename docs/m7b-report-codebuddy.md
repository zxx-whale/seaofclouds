# M7b 渲染层 + i18n 报告（CodeBuddy）

日期：2026-12-25  
范围：`M7b-契约.md` §1 共享契约渲染层侧、§3 渲染层与 i18n、§4 验收对应项。  
并行方：Codex（主进程 / shared / preload / 测试 / electron-builder.yml）。仅修改独占可写范围：`src/renderer/**`、`src/shared/i18n/locales/{zh-CN,en-US}.json`、`docs/m7b-report-codebuddy.md`；未修改 `src/main`、`src/preload`、`src/shared/types.ts`、`package.json`、`tests`；未新增依赖；未执行 `git commit/reset/clean`。

## 1. 交付

### 1.1 `src/renderer/src/lib/ipc.ts`
- 从 `src/shared/types` 导入并转导出 M7b 相关类型：`NetworkSettings`、`ProxyMode`、`UpdateSettings`、`UpdateStateDto`、`UpdateStatus`（执行期间 Codex 已落盘 shared 契约类型，渲染层直接复用共享类型，无本地重复定义）。
- 新增默认值与读取辅助：`DEFAULT_NETWORK_SETTINGS`（`{ mode: 'system', host: '', port: 7890 }`）、`DEFAULT_UPDATES_SETTINGS`（`{ autoCheck: true, feedUrl: '' }`）、`networkSettingsOf(snapshot)`、`updatesSettingsOf(snapshot)`（快照缺失字段时回退默认值）。
- 新增桥接接口与 API：
  - `getUpdateState()` → `window.api.updates.getState()`
  - `checkUpdate()` → `window.api.updates.check()`
  - `downloadUpdate()` → `window.api.updates.download()`
  - `installUpdate()` → `window.api.updates.install()`
  - `onUpdateState(cb)` → 订阅 `window.api.onUpdateState`，返回退订函数；桥接缺失时返回空退订，不抛异常
  - `resolveProxy(url)` → `window.api.network.resolveProxy(url)`，返回 `{ proxy }`
  - 沿用 `unwrapResult`：失败转为 `ApiError`，缺失桥接时报可读错误。
- `ERROR_KEY_BY_CODE` 新增错误码映射：
  - `network.invalidProxy` → `errors.network.invalidProxy`
  - `update.checkFailed` → `errors.update.checkFailed`
  - `update.downloadFailed` → `errors.update.downloadFailed`
  - `update.installFailed` → `errors.update.installFailed`

### 1.2 `src/renderer/src/stores/settingsStore.ts`
- 沿用共享 `SettingsPatch`（已含 `network` / `updates`），无逻辑改动；类型与 `lib/ipc.ts` 对齐。

### 1.3 设置页「网络」分组：新增 `src/renderer/src/components/settings/NetworkSettingsSection.tsx`
- 分组标题 `settings.sections.network`，顶部说明 `settings.network.desc`（「自定义代理对模型连接测试、余额查询等网络请求立即生效」）。
- 代理模式 `SegmentedControl`（`settings.network.mode`）：`system`（`settings.network.system`）/ `custom`（`settings.network.custom`）。
- 自定义模式显示地址与端口两个 `Input`：
  - 代理地址：`settings.network.host`，placeholder `127.0.0.1`；失焦或 Enter 保存。
  - 端口：`settings.network.port`，`inputMode="numeric"`；失焦或 Enter 保存（复用现有 `NumberSetting` 的提交时机，避免逐字符写库；非法不回滚、保留输入并显示 inline 错误）。
- 校验：
  - host 仅接受 hostname 或 IPv4（总长 ≤253、标签 1–63、不含协议/路径/空白；形如 `999.1.1.1` 的非法点分数字拒绝），与契约「仅 hostname/IPv4」一致。
  - 端口为 1–65535 整数。
  - 校验失败在该字段下方显示 inline 错误 `settings.network.invalid`（红色 `.field-error` + `aria-invalid`），不调用 `settings.update`。
  - 切到自定义时若已有值合法立即保存；非法则留在自定义视图显示字段与 inline 错误，等待用户修正后保存。
- 保存：`applyPatch({ network: { mode, host, port } })`（始终提交完整 `NetworkSettings`）；保存成功对地址/端口提交 toast `settings.network.saved`；失败还原输入并 toast `errors.settings.updateFailed` + detail。
- 切回系统：隐藏地址/端口并把本地文本恢复为已保存的 host/port，随后以 `{ mode: 'system', host, port }` 保存；已填写的 host/port 保留在设置中，再切回自定义时回显。
- 保存队列：串行化 blur 提交与模式切换（`pendingRef`），避免「改完地址直接点系统代理」时两次 `settings.update` 竞争或丢失刚输入的 host/port；`busy` 期间禁用输入。

### 1.4 设置页「版本更新」分组：新增 `src/renderer/src/components/settings/UpdatesSection.tsx`
- 分组标题 `settings.sections.updates`。
- 当前版本行：`settings.updates.currentVersion`（`{{version}}` = `snapshot.appVersion`），右侧「检查更新」按钮（`settings.updates.check`；`checkBusy` 或状态为 `checking` 时禁用、图标旋转并显示 `settings.updates.checking`「检查中」）。
- 自动检查更新 `Switch`（`settings.updates.autoCheck` + 说明 `settings.updates.autoCheck.desc`），`onCheckedChange` 即时保存 `{ updates: { autoCheck, feedUrl } }`。
- 更新源地址 `Input`（`settings.updates.feedUrl`，说明 `settings.updates.feedUrl.desc`，placeholder `https://updates.example.com/seaofclouds`）：
  - 失焦/Enter 保存；空串合法；非空要求 `http://`/`https://` URL、≤500 字符、无空白、无用户名/密码、无 query/hash（含结尾 `?`/`#`），与 schema 契约一致。
  - 非法时保留输入并显示 inline 错误 `settings.updates.feedUrl.invalid`；保存失败回滚并 toast。
- 状态区（`aria-live="polite"`，最小高度 48px 防跳动）完整覆盖 `UpdateStateDto`：
  - `disabled`：muted 文案，按 `reason` 映射 `dev` → `settings.updates.disabled.dev`、`no-feed` → `settings.updates.disabled.noFeed`、`invalid-feed` → `settings.updates.disabled.invalidFeed`（缺省按 `dev`）。
  - `idle`：不渲染内容（保留占位高度）。
  - `checking`：`settings.updates.status.checking`（「正在检查更新…」）。
  - `not-available`：`settings.updates.upToDate`（「已是最新版本」）。
  - `available`：`settings.updates.available`（`{{version}}`）+ `releaseNotes` 存在时小字等宽留白块（`pre-wrap`、最大高度 180px 可滚动）+ 主按钮「下载更新」`settings.updates.download`（调 `downloadUpdate()`，失败 toast）。
  - `downloading`：`settings.updates.downloading`（`{{percent}}`，取整并钳制 0–100）+ 进度条 `role="progressbar"`、`aria-valuemin/max/now`、`aria-label`、宽度过渡。
  - `downloaded`：`settings.updates.downloaded` + 主按钮「安装并重启」`settings.updates.install`（调 `installUpdate()`，失败 toast）。
  - `error`：红色 `.settings-update-error` 显示 `settings.updates.error`（`{{message}}` = `state.error` 或 `errors.unknown`）。
- 生命周期：挂载时先订阅 `onUpdateState`，再调用 `getUpdateState()` 初始化（失败静默，不阻塞设置页）；卸载时标记失效并调用退订函数。
- 检查/下载/安装失败统一 toast：标题 `apiErrorMessage(t, err)`（`update.*` 错误码走新增映射），描述 `apiErrorDetail(err)`；下载/安装返回的 `UpdateStateDto` 同步写入本地状态，避免漏事件。

### 1.5 设置页接入：`src/renderer/src/pages/settings/SettingsPage.tsx`
- 引入并渲染 `<NetworkSettingsSection />`、`<UpdatesSection />`，位于「模型与阈值」之后、「缓存」之前；沿用 `settings-card` 分组样式与 `section-title` 标题结构。

### 1.6 样式：`src/renderer/src/styles/base.css`
- 追加 M7b 样式：
  - `.settings-network-fields`：地址/端口两列网格（`minmax(0,1fr) minmax(160px,220px)`，≤560px 单列），错误信息 `overflow-wrap: anywhere`。
  - `.settings-update-status`（`min-height: 48px` 居中列布局）、`.settings-update-block`、`.settings-update-title`、`.settings-update-muted`、`.settings-update-ok`、`.settings-update-notes`、`.settings-update-progress` / `.settings-update-progress-fill`（`--accent`，`width 200ms var(--ease-sea)`）、`.settings-update-error`（`--danger`）。
  - `prefers-reduced-motion: reduce` 时关闭进度条过渡。

### 1.7 i18n（zh-CN / en-US 对齐）
- 新增契约 §3.3 全部 key：
  - 分组：`settings.sections.network`、`settings.sections.updates`。
  - 网络：`settings.network.mode`、`settings.network.system`、`settings.network.custom`、`settings.network.host`、`settings.network.port`、`settings.network.desc`、`settings.network.invalid`、`settings.network.saved`。
  - 更新：`settings.updates.autoCheck`、`settings.updates.autoCheck.desc`、`settings.updates.feedUrl`、`settings.updates.feedUrl.desc`、`settings.updates.feedUrl.invalid`、`settings.updates.currentVersion`（`{{version}}`）、`settings.updates.check`、`settings.updates.checking`、`settings.updates.upToDate`、`settings.updates.disabled.dev`、`settings.updates.disabled.noFeed`、`settings.updates.disabled.invalidFeed`、`settings.updates.available`（`{{version}}`）、`settings.updates.download`、`settings.updates.downloading`（`{{percent}}`）、`settings.updates.downloaded`、`settings.updates.install`、`settings.updates.error`（`{{message}}`）。
  - 错误：`errors.network.invalidProxy`、`errors.update.checkFailed`、`errors.update.downloadFailed`、`errors.update.installFailed`。
- 额外补充 1 个同页 UI key：`settings.updates.status.checking`（「正在检查更新…」/「Checking for updates…」）——契约 §3.3 仅有 `settings.updates.checking`（按钮「检查中」），而 §3.2 要求 `checking` 状态显示「正在检查更新…」，故拆分为两个 key 分别用于按钮与状态区，占位符中英一致。
- 中英 key 数量与占位符一致，新增 UI 无硬编码中文。

## 2. 自测结果（真实输出）

### `pnpm typecheck`
```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
TYPECHECK_EXIT=0
```
- 首次运行时 Codex 的 `src/main/services/httpClient.ts` 尚有 2 个类型错误（非本执行者范围，未改动）；随后 Codex 修复并落盘，最终全量 `pnpm typecheck` 退出码 0。
- 渲染层单独 `pnpm exec tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo`：`WEB_TYPECHECK_EXIT=0`。

### `pnpm check:i18n`
```text
i18n check: 863 keys, 0 error(s), 36 warning(s)
Result: OK
I18N_EXIT=0
```
- 0 error；新增 key 均有引用；无新增 Hardcoded Chinese 警告；36 条 warning 全部为历史未引用 key（与 M7a 结束时数量一致）。

## 3. 缺口 / 说明
- 未运行 `pnpm test` / `electron-vite build` / `pnpm smoke`（属 Hermes 验收范围）；未执行任何 git 提交操作。
- 网络代理输入按契约仅支持 hostname/IPv4（不含 IPv6 字面量 `[::1]`）；`proxyService` 侧对 IPv6 的兼容逻辑保留，但渲染层不提供 IPv6 输入校验。
- 端口保存时机采用失焦/Enter（与现有 `NumberSetting` 一致），未采用逐字符即存；校验失败以 inline 错误呈现并保留草稿，避免 `NumberSetting` 原有的 toast+回滚行为。
- 渲染层不自动在 `feedUrl` 保存后重查更新；设置页状态区在用户点击「检查更新」或收到 `update.state` 事件时刷新（契约 §2.2 注明不自动重查）。
- 刷新页面后 `UpdatesSection` 挂载会先订阅事件再拉取 `updates.getState()`；若主进程更新桥接暂不可用，`catch` 静默忽略，按钮点击失败会以 toast 呈现。

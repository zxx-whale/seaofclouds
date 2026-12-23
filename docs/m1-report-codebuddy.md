# M1 渲染进程 UI 报告（CodeBuddy）

日期：2026-12-24
范围：`src/renderer/**`（不含 `src/renderer/src/i18n/**`）、`docs/m1-ui-keys.json`、本报告。

## 1. 改动文件清单

### 样式与设计系统
- `src/renderer/src/styles/tokens.css`
  - `:root` 写入 Linear 调色板（`--canvas` / `--surface-1..3` / `--ink*` / `--hairline*` / `--accent` / `--accent-hover`）与语义 token。
  - 深色为默认（`color-scheme: dark`）；`:root[data-theme='light']` 按方案 §5.3 浅色 graphite 映射，`--accent-text` 深色 `#828fff` / 浅色 `#5e6ad2`，主按钮 hover 用 `#5e69d1`（不使用 `#828fff` 作白字底）。
  - `html[lang='zh-CN']` / `html[lang='en-US']` 行高与标题字距变量（§8.5）；`html[data-font-size='small'|'standard'|'large']` 控制 `--fs-body`（13/14/16，标题不缩放）。
  - 字体栈按任务要求：`Inter, 'Segoe UI Variable', 'Segoe UI', 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif`。
- `src/renderer/src/styles/base.css`
  - `@import "tailwindcss";` + reset + 全局 `:focus-visible`（2px `--focus-ring`、offset 2，不隐藏 outline）。
  - AppShell 布局（40px 可拖拽标题栏、240px 侧边栏、56px 页面头部、内容区 padding 24/32、max-width 1440）、导航/按钮/表单/分段控件/开关/弹窗/Toast/空状态/状态页样式。
  - 动效：页面内容淡入上移 8px（0.30s `cubic-bezier(0.22,1,0.36,1)`），hover/active 140ms，无 `transition-all`、无渐变/发光/彩色阴影；`prefers-reduced-motion` 下全部禁用并保留静态状态。
  - 触控指针下按钮/导航/图标按钮放大到 40–44px。

### 入口与路由壳
- `src/renderer/index.html`：`lang="zh-CN" data-theme="dark" data-font-size="standard"`；不写 `<title>`，避免覆盖主进程按语言 `setTitle` 的窗口标题。
- `src/renderer/src/main.tsx`：挂载 React，导入 `tokens.css`、`base.css`。
- `src/renderer/src/app/App.tsx`：初始化 `settingsStore`、订阅 `window.api.onSettingsUpdated`，将 `resolvedLocale` 传入 `I18nProvider`，包裹 `ToastProvider`；加载中 / 加载失败（带重试）状态屏。
- `src/renderer/src/app/router.tsx`：`HashRouter` + `AppShell` 布局路由；`/` 与未知路径重定向到 `/workflow`；路由 `/workflow`、`/demands`、`/projects`、`/agents`、`/cache`、`/settings`。
- `src/renderer/src/app/AppShell.tsx`：标题栏拖拽区 + `Sidebar` + `PageHeader` + `Outlet`（按路径 key 重播入场）。
- `src/renderer/src/app/Sidebar.tsx`：品牌文字 `t('app.name')`（无 logo/图形）；分组「工作流」（需求、历史需求）、「管理」（项目、Agent），底部独立「设置」；图标 lucide 16px/1.5 描边；选中态 `surface-2` + hairline + 顶部细高光。
- `src/renderer/src/app/PageHeader.tsx`：`h1` 页面标题。
- `src/renderer/src/app/routes.ts`：路径 → 标题 key 映射（`MessageKey` 类型约束）。
- `src/renderer/src/app/StatusScreens.tsx`：加载屏（spinner + `common.loading`）、错误屏（`errors.settings.loadFailed` + `common.retry`）。

### 页面
- `src/renderer/src/pages/settings/SettingsPage.tsx`：外观分组卡片；第一项「界面语言」（跟随系统/简体中文/English，并显示当前生效 locale），随后「主题」（浅色/深色/跟随系统）、「字体大小」（紧凑/标准/舒适）；选择即调用 `settingsStore.update`，失败 Toast（`errors.settings.updateFailed`）。
- `src/renderer/src/pages/workflow/WorkflowPage.tsx`、`demands/DemandsPage.tsx`、`projects/ProjectsPage.tsx`、`agents/AgentsPage.tsx`、`cache/CachePage.tsx`：M1 占位页，仅 `EmptyState`（lucide 24px 弱化图标 + 标题 + 说明，全部走 i18n）。

### 组件（`src/renderer/src/components/ui/`）
- `Button.tsx`（primary / secondary / ghost / danger，sm 32 / md 36；危险操作红字描边）
- `Input.tsx`（可见 label、error/hint、`aria-invalid` + `aria-describedby`）
- `Select.tsx`（原生 select 可访问实现 + 样式化 chevron）
- `Switch.tsx`（Radix Switch，36×20）
- `SegmentedControl.tsx`（原生 radio + `radiogroup`，键盘方向键可用，focus-visible 焦点环）
- `Dialog.tsx`（Radix Dialog，焦点管理/Esc/返回焦点由 Radix 提供）
- `Toast.tsx`（Radix Toast，右下角、`surface-2` + hairline、错误 6s/普通 4s、悬停暂停、不抢焦点）
- `EmptyState.tsx`
- `index.ts`（统一导出）

### 状态与 IPC 封装
- `src/renderer/src/stores/settingsStore.ts`：`snapshot / loading / error`；`initialize()` 调用 `settings.get`；`applySnapshot()` 同步 DOM（`dataset.theme`、`dataset.fontSize`、`lang`）；`update(patch)` 调用 `settings.update` 并应用返回值。
- `src/renderer/src/lib/ipc.ts`：封装 `window.api.settings.get/update` 与 `window.api.onSettingsUpdated`；复用 `src/shared/types.ts` 的 `AppSettings` / `SettingsSnapshot` 与 `src/shared/constants.ts` 的 `Theme/FontSize/AppLanguage`；`applySettingsSnapshot` 统一写 DOM 属性。
- `src/renderer/src/lib/cn.ts`：className 拼接。
- 未创建 `lib/motion.ts`：M1 仅壳层入场动效，用 CSS 实现（方案 §5.6 允许；GSAP 不在 Codex 当前依赖清单内，避免额外依赖）。其余 store 未预造。

### 文档
- `docs/m1-ui-keys.json`：渲染层用到的全部 41 个 key（含中文/英文建议值与是否必需）。
- `docs/m1-report-codebuddy.md`：本报告。

## 2. 技能依据

- **awesome-design-md / Linear**：按方案 §5.3 的 Linear 真实色板、表面阶梯、hairline、8px 按钮圆角、12px 卡片、16px 弹窗、28/20/16/14/12 字号层级与 4px 网格落地；未使用 Linear 商标或营销大标题。
- **unslop**：海图室/调度台方向——深色近黑画布、单一强调色 `#5e6ad2`、无渐变文字/发光/彩色阴影/emoji、安静空状态、短文案、中文行高 1.6 与标题字距 -0.01em（英文 -0.02em）。
- **ui-ux-pro-max**：焦点环可见、键盘可达（原生 radio/select/button、NavLink）、弹窗与 Toast 用 Radix 可访问行为、错误就近显示、目标尺寸 ≥24（图标按钮热区 40）、`prefers-reduced-motion`、`role="status"/"alert"`。
- **ponytail**：只做 M1 范围；无多余 store/抽象；不引入 i18next、不引入 GSAP；依赖最小化。
- 说明：项目外技能文件（`Agent/skills/**`）在本会话读取被工具权限拒绝，以上规则依据 `docs/实施方案-v2.md` §5、§8.5 中已摘录的 Linear token 与 unslop/ui-ux-pro-max 规则执行。

## 3. 自检结果（静态）

- [x] 只写了 `src/renderer/**`（未触碰 `src/renderer/src/i18n/**`）、`docs/m1-ui-keys.json`、`docs/m1-report-codebuddy.md`；未改 `package.json` / shared / main / preload / tests / 方案文档；未执行 git 写操作。
- [x] 所有用户可见文案走 `t()`；`src/renderer/src/**/*.tsx` 中无硬编码中文（Grep 校验通过）；`aria-label`（关闭按钮）也走 `t('common.close')`。
- [x] 使用的 41 个 key 在写入时已与 `src/shared/i18n/locales/zh-CN.json`、`en-US.json` 核对，全部存在（i18n 执行者已按 `docs/m1-ui-keys.json` 补齐）；`MessageKey` 由 `zh-CN.json` 推导，Sidebar/routes 使用 `MessageKey` 类型约束。
- [x] 接口与契约一致：`I18nProvider({ locale, children })`、`useT(): { t, locale }`（已读取 i18n 执行者生成的 `I18nProvider.tsx` 核对）；`window.api.settings.get/update`、`window.api.onSettingsUpdated(cb) => unsubscribe`；`settings:update` 返回 snapshot 后写入 `document.documentElement.dataset.theme` / `dataset.fontSize` / `lang`。
- [x] 主题/字号/语言切换不刷新页面：设置页变更 → `settings.update` → 主进程广播 + 返回值 → store `applySnapshot` → DOM 属性与 `I18nProvider` locale 同步更新。
- [x] 设计约束：无渐变、无发光、无彩色阴影、无 emoji、无 logo/品牌图形；主按钮 `#5e6ad2` + 白字，hover `#5e69d1`；危险按钮红字描边；焦点环 2px + 2px 偏移；无 `transition-all`；`prefers-reduced-motion` 处理。
- [x] 可访问性：页面 `h1`、设置分组 `h2`、侧边栏 `aside/nav`、真实按钮/链接、可见 label、`aria-invalid`/`aria-describedby`、分段控件原生 radio 方向键、空状态图标 `aria-hidden`、加载 `role="status"`、错误 `role="alert"`。
- [x] 中英文排版：`html[lang]` 切换行高（zh 1.6 / en 1.5）与标题字距（zh -0.01em / en -0.02em）；侧边栏标签单行省略 + `title`；设置行 `flex-wrap` 防英文溢出；空状态文案 `max-width: 420px`。
- [ ] 未运行 `pnpm typecheck` / `pnpm build` / `pnpm dev` / `pnpm check:i18n`：按协作约定不自行安装依赖，且本会话 shell 工具不可用（权限拒绝）；由 Hermes 统一验证。

## 4. 缺失 key / 依赖（需 Hermes 转交）

- **i18n key**：无缺失。`docs/m1-ui-keys.json` 的 41 个 key 已在当前 `zh-CN.json` / `en-US.json` 中全部存在。
- **依赖**（截至本报告写入时 `package.json` 的现状）：
  - 已存在：`react`、`react-dom`、`zustand`、`lucide-react`、`@radix-ui/react-dialog`、`tailwindcss`、`@tailwindcss/vite`。
  - **需要 Codex 补充/确认**：
    - `react-router-dom`（当前 `package.json` 未见；渲染层使用 `HashRouter/Routes/Route/NavLink/Outlet/useLocation`）
    - `@radix-ui/react-switch`（`Switch.tsx`）
    - `@radix-ui/react-toast`（`Toast.tsx`）
  - 不需要 `gsap`（M1 动效为 CSS）。
- **主进程配合事项**：
  - 窗口需使用隐藏标题栏 + `titleBarOverlay`（高度 40px），渲染层顶部预留了 40px `-webkit-app-region: drag` 拖拽区；若主进程最终用系统默认标题栏，需通知我移除该 40px 区域（否则顶部多一条空白）。
  - `index.html` 不含 `<title>`，窗口标题请由主进程按当前语言 `win.setTitle(t('app.windowTitle' / 'app.windowTitle.withPage'))` 设置，并建议 `page-title-updated` 阻止页面标题覆盖。
  - `window.api` 未就绪时渲染层会显示「读取设置失败 + 重试」，不会白屏；preload 需保证 `onSettingsUpdated` 返回取消订阅函数。

## 5. 未验证项与风险

1. **未实跑类型检查/构建**：本会话无法执行 shell，依赖尚未安装。风险点：Radix Toast/Switch 的具体版本类型签名、`react-router-dom` v7 与 React 19 的类型兼容性；若 typecheck 报错，优先检查这三处及 `MessageKey` 对齐。
2. **标题栏假设**：见 §4，依赖 Codex 的 `window.ts` 采用 `titleBarOverlay`。
3. **Toast 退出动效**：当前关闭时立即从列表移除（进入动画正常，退出动画不播）；M1 可接受，M4 若要精确 0.12s 退出可改为保留条目至动画结束。
4. **Dialog 描述告警**：未传 `description` 时 Radix 在开发环境可能输出缺少 Description 的 console 警告（不影响功能）；M1 页面未使用 Dialog。
5. **占位页范围**：`/cache` 已建路由与占位页但未放入侧边栏（严格按方案 §5.2 导航，缓存入口 M7 再出现）。
6. **i18n key 漂移**：若 i18n 执行者后续改名，需同步 `docs/m1-ui-keys.json` 与渲染层引用；当前已对齐。
7. **字体资源**：当前仅设置字体栈，未打包 Inter / Noto Sans SC 字体文件（由后续资源/Codex 处理）；系统无这些字体时回落到 Segoe UI / Microsoft YaHei UI。

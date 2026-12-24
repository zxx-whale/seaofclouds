# M6 渲染层 + i18n 报告（CodeBuddy）

日期：2026-12-24  
范围：`M6-契约.md` §1（按共享契约 import）、§3 渲染层全部、§3.5 i18n、§4 相关验收支撑。  
并行方：Codex（主进程/preload/shared/测试）。未触碰 `src/main`、`src/preload`、`src/shared` 其它文件、`package.json`、`tests`、契约；未执行 `git commit/reset/clean`；未新增依赖（仅使用已安装的 `recharts@3.11.3`、`gsap@3.15.1`）。

## 1. 交付文件

### 新增
- `src/renderer/src/lib/billing.ts`
  - 纯函数：`CHART_COLORS` / `chartColor`（8 色固定调色板，冷暖交替，浅/深主题均可读）、`isBalanceLow(item, threshold)`（`status==='ok' && threshold>0 && balance<threshold`）、`formatBalance(amount, currency)`（两位小数，`CNY→¥ 12.50`、`USD→$ 3.20`，不换算）、`formatCompactTokens`（Y 轴 k/M compact）、`formatShortDate`（`YYYY-MM-DD → MM-DD`）。
- `src/renderer/src/stores/billingStore.ts`（zustand）
  - `summary / summaryLoading / summaryError / days(默认 7) / setDays / loadSummary`；请求序号防竞态。
  - `balance / balanceLoading / balanceError / refreshBalance`（`balanceLoading` 时去重，避免 `BalanceAlert` 与页面重复请求）。
  - `prices / pricesLoading / pricesError / loadPrices / savePrices`。
  - 重新导出 `isBalanceLow` 纯函数。
- `src/renderer/src/components/usage/ChartReveal.tsx`
  - 首次绘制一次性 GSAP `DrawSVGPlugin`：`gsap.fromTo(paths, { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 0.5, stagger: 0.04 })`，用 `gsap.context` 清理；`prefers-reduced-motion: reduce` 直接跳过；插件不可用/异常时不预先隐藏路径（保持可见）。
  - 用 `MutationObserver` 等待 recharts `ResponsiveContainer` 延迟量测后挂载的 `.recharts-line-curve` 路径；`playedRef` 保证只播一次；StrictMode 开发期非完成态卸载会重置以便重挂载时重播。
  - 容器带 `role="img"` 与 `aria-label`（传 `usage.chart.label`）。
- `src/renderer/src/pages/usage/UsagePage.tsx`
  - 顶部 `SegmentedControl` 1/3/7/30（`usage.range.label` / `usage.range.*`），默认 7 天；挂载与切换自动 `loadSummary`；可选刷新按钮（`common.refresh`，加载时禁用+旋转图标）。
  - 汇总行：`usage.total`（`formatNumber`）+ `usage.cost`（`cost.toFixed(2)`，`¥` 前缀在文案中）；`cost === null` 且有数据且存在未计价模型时显示 `usage.unpricedHint`（模型列表）。
  - 空态 `EmptyState`（`usage.empty`）；错误 `ErrorNotice`；首次加载 `common.loading`。
  - recharts `LineChart`：`ResponsiveContainer`、`CartesianGrid`、`XAxis`（`tickFormatter` MM-DD）、`YAxis`（compact k/M、`allowDecimals={false}`）、自定义 `Tooltip`（日期 + 各模型名/tokens，`formatNumber` 格式化）、`Legend`（模型名）；每模型一条 `Line`（`type="monotone"`、`strokeWidth={2}`、`dot={false}`、固定调色板循环）。
  - 图表下方 `<details>`（`usage.table.toggle`）数据表：日期行 × 模型列 + 合计，`tabular-nums`。
- `src/renderer/src/pages/balance/BalancePage.tsx`
  - 进入自动 `refreshBalance()`；右上角刷新按钮加载时禁用并显示 `balance.refreshing`。
  - `ok`：`formatBalance` 两位小数（`¥ 12.50` / `$ 3.20`）；低于阈值（`threshold > 0`）数字 danger 色并显示 `balance.low`（含格式化阈值）。
  - `unsupported`：`provider.balance.unsupported`；`failed`：`balance.failed` + 红字等宽 `error`。
  - 无启用提供商：`EmptyState`（`balance.empty.title/description`）；整体错误：`ErrorNotice`；底部 `balance.updatedAt`（`formatDateTime`）。
- `src/renderer/src/components/balance/BalanceAlert.tsx`
  - 挂载在 `ToastProvider` 内：settings snapshot 就绪后调用一次 `refreshBalance()`；发现低于阈值项时以模块级 `alertShown` 标记保证每次应用启动只弹一次 toast（`balance.alert.title`，描述 `balance.alert.body` 参数 `name/balance/threshold`，variant `error`）。
- `src/renderer/src/components/settings/ModelPricesEditor.tsx`
  - 挂载 `loadPrices()`；行 = 模型名 + 输入/输出/缓存单价（`inputMode="decimal"`）+ 删除按钮（`settings.billing.remove` 含 `{{model}}`）；「添加模型」追加空行；「保存单价」本地校验（模型非空、不区分大小写去重、数字 ≥0；缓存单价留空按 0）→ 失败 toast `settings.billing.invalid`，成功 `savePrices` 后 toast `settings.billing.saved`（接口错误 toast `apiErrorMessage`）；空态 `settings.billing.empty`；单位/说明 `settings.billing.prices.desc`；`dirtyRef` 防止加载回写覆盖用户正在编辑的行。
- `docs/m6-report-codebuddy.md`（本文件）。

### 修改（仅限独占可写范围）
- `src/renderer/src/app/Sidebar.tsx`：在「管理」之后新增分组 `nav.groupUsage`：`用量`（`/usage`，`LineChart`）、`余额`（`/balance`，`Wallet`）；订阅 `billingStore` + `settingsStore`，任一支持厂商余额低于阈值时余额入口加 `nav-item--alert`，`title` 追加 `balance.low`（含阈值）。
- `src/renderer/src/app/routes.ts`：新增 `/usage` → `nav.usage`、`/balance` → `nav.balance`。
- `src/renderer/src/app/router.tsx`：`React.lazy` + `Suspense` 懒加载 `UsagePage` / `BalancePage`，fallback 为 `common.loading`（`RouteFallback` 使用 `useT`）。
- `src/renderer/src/app/App.tsx`：在 `ToastProvider` 内挂载 `<BalanceAlert />`。
- `src/renderer/src/pages/settings/SettingsPage.tsx`：在「超时」后、「诊断」前新增 `settings.sections.billing` 分区：余额阈值 `NumberSetting`（min 0、max `1e9`、unit `settings.billing.unit`，提示 `settings.billing.threshold.desc`，提交 `applyPatch({ balance: { warnThreshold } })`）+ `ModelPricesEditor`（`settings-row--stack`）。
- `src/renderer/src/lib/ipc.ts`：从 `shared/types` 导入并转出 `UsageRangeDays / UsageSummaryDto / ModelPriceDto / BalanceItemDto / BalanceQueryResult`；新增 `getUsageSummary(days)`、`queryBalance()`、`getModelPrices()`、`saveModelPrices(prices)`（沿用 M3/M5 的可选桥接模式访问 `window.api.usage`）；`ERROR_KEY_BY_CODE` 增 `usage.invalidInput / usage.invalidPrices / balance.queryFailed`。
- `src/renderer/src/styles/base.css`：追加 minimal 样式（仅用现有 token）：`.nav-item--alert`（danger 色 + 左侧 2px 细条）、`.is-spinning`（受 `prefers-reduced-motion` 禁用）、`.usage-*`、`.chart-reveal` / `.chart-tooltip*`、`.balance-*`、`.settings-row--stack`、`.model-prices-*`；图例文字用 `--text-secondary` 保持可读（色块仍区分系列）。
- `src/shared/i18n/locales/zh-CN.json` / `en-US.json`：§3.5 全部 key 中英对齐，占位符一致。

## 2. 实现说明 / 契约偏差

- **recharts 3.11.3 动画属性**：v3 的 `Line`/`Tooltip` 类型已移除 `animation` 属性（仅保留 `isAnimationActive`）。因此折线图与 tooltip 使用 `isAnimationActive={false}` 达到契约要求的「关闭 recharts 自身动画」效果（由 `ChartReveal` 的 GSAP DrawSVG 承担唯一入场动效）。
- **DrawSVG 插件导入**：`gsap/DrawSVGPlugin` 运行时仅默认导出，故使用 `import DrawSVGPlugin from 'gsap/DrawSVGPlugin'` 并在模块顶层 `gsap.registerPlugin(DrawSVGPlugin)`（try/catch 不影响可见性）。
- **`ChartReveal` 首绘时序**：`ResponsiveContainer` 首帧可能尚未量测出路径，组件用 `MutationObserver` 等待 `.recharts-line-curve` 出现后播放一次；不预先隐藏任何路径，异常时图表完整可见。
- **货币展示**：`formatBalance` 对 `CNY`/`USD` 等输出 `¥ 12.50` / `$ 3.20`，未知币种回退为 `12.50 CODE`；阈值提示与 toast 均复用同一格式化，不换算币种。
- **并行落盘状态**：开始时 Codex 的 shared/preload 尚未落盘；实现过程中 Codex 已落盘 `shared/types.ts`、`shared/constants.ts`、`preload/index.ts`、`settingsService` 的 M6 部分，故最终 `pnpm typecheck` 无需任何预期缺口，0 错误通过。

## 3. 自测真实输出

### `pnpm check:i18n`
```text
$ node scripts/check-i18n.mjs
i18n check: 763 keys, 0 error(s), 35 warning(s)
Result: OK
```
- 0 error；M6 新增 key 无 unused 警告（过滤 `usage.|balance.|billing|nav.groupUsage|nav.usage|nav.balance|errors.usage|errors.balance` 无输出）；无 Hardcoded Chinese 警告；密钥/占位符中英一致。

### `pnpm typecheck`
```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
TYPECHECK_EXIT=0
```
（0 错误，无输出。）

### 附加验证：`pnpm exec electron-vite build`
```text
out/main/index.js                                  260.05 kB
out/preload/index.cjs                                8.75 kB
out/renderer/index.html                              0.52 kB
out/renderer/assets/index-D76EYbDH.css              82.99 kB
out/renderer/assets/BalancePage-rUPokN4t.js          4.17 kB
out/renderer/assets/UsagePage-DmPOJIje.js        1,169.93 kB
out/renderer/assets/index-DhRh9eIy.js            1,346.13 kB
built in 8.66s
BUILD_EXIT=0
```
- `UsagePage` / `BalancePage` 成功拆分为独立懒加载 chunk。

### 附加验证：`pnpm test`
```text
 Test Files  12 passed (12)
      Tests  128 passed (128)
   Duration  28.91s
TEST_EXIT=0
```
（含 Codex 的 `tests/unit/m6-logic.test.ts` 13 项，全绿。）

## 4. 未做 / 风险提示

- 未运行 `pnpm smoke` / Electron CDP 手动验收（属 Hermes 验收范围）；UI 交互与图表在真实窗口中的观感（图例/tooltip/主题切换/中英切换）待 Hermes 验收确认。
- `UsagePage` 切换范围请求进行中时保留上一范围数据（刷新按钮显示旋转加载态），新数据到达后替换；不额外弹骨架屏以避免图表重复挂载重播动画。

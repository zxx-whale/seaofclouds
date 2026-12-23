# M1 报告 — i18n 核心模块 + 校验脚本 + 单元测试

执行者：CodeBuddy（第二实例，接替 dsh）
日期：2026-12-24
范围：契约 §1 中 dsh 的独占范围（`src/shared/i18n/**`、`src/renderer/src/i18n/**`、`scripts/check-i18n.mjs`、`scripts/make-pseudo-locale.mjs`、`tests/unit/**`、本报告）。未触碰范围外文件。

## 1. 改动文件清单

| 文件 | 说明 |
|---|---|
| `src/shared/i18n/types.ts` | `Locale` / `AppLanguage` / `MessageKey`（`keyof typeof zhCN`）/ `MessageParams`；`en-US` 以 `Record<MessageKey, string>` 做编译期完整性守卫；导出 `messages` 表 |
| `src/shared/i18n/index.ts` | `translate`、`resolveLocale`、`resolveLanguage`；`{{name}}` 插值；`Intl.PluralRules` 复数变体 `.one/.other`；缺失 key：开发 `[[missing:key]]` + `console.error`，生产回退 `zh-CN`、再回退 key 并按 `locale:key` 去重记录一次；缺失参数保留占位符并在开发环境报错；`re-export types` |
| `src/shared/i18n/format.ts` | `formatDateTime`（zh `YYYY-MM-DD HH:mm:ss`、en `Dec 24, 2026 14:05:32`，均 24 小时制）、`formatRelativeTime`（`Intl.PluralRules`/`Intl.RelativeTimeFormat`，<1 分钟走 `time.justNow`，中文数字与单位间补半角空格）、`formatNumber`、`formatDuration`（`1 分 23 秒` / `1m 23s`） |
| `src/shared/i18n/locales/zh-CN.json` | 85 个扁平 key；中文逐字取脑图/方案 §8.2 原文 |
| `src/shared/i18n/locales/en-US.json` | 85 个扁平 key，与 zh-CN 顺序、key、占位符 100% 对齐；人工撰写 sentence case、无感叹号 |
| `src/renderer/src/i18n/I18nProvider.tsx` | React Context；`I18nProvider({ locale, children })`、`useT(): { t, locale }`；同步 `document.documentElement.lang = locale`；无第三方 i18n 库 |
| `scripts/check-i18n.mjs` | 纯 Node（仅 `node:fs/path/url`）：key 双向一致、非字符串/空值、占位符集合一致、复数 `.one/.other` 成对且基础 key 存在、未引用 key（警告，跳过复数变体）、可选扫描 `src/renderer/**/*.tsx` 硬编码中文（警告）；有错误退出码 1；`--strict` 把警告升级为失败，`--no-zh-scan` 跳过中文扫描 |
| `scripts/make-pseudo-locale.mjs` | 从 `en-US.json` 生成 `src/shared/i18n/locales/pseudo-XA.json`（`--out` 可改路径）；保留 `{{placeholder}}` 原样并自检、字母加音标、每 5 个字母重复 2 个（正文约 +40%）、整体包 `⟦...⟧`；输出体积比日志 |
| `tests/unit/i18n.test.ts` | 双语取值与脑图原文逐字校验；插值（数字/字符串、`$&`/`$$`、不二次插值、不转义 HTML）；缺失参数开发报错；复数 `one/other`、`0`、`11`、无变体回退基础 key；缺失 key 开发占位符、生产回退 zh-CN、双缺失回退 key 且去重日志 |
| `tests/unit/format.test.ts` | 中英日期时间（24h、补零、非法日期）、相对时间（刚刚/未来/过去、中文单位空格）、数字千分位与负数、耗时（中英、小时/分/秒/毫秒/0） |
| `tests/unit/localeResolver.test.ts` | `zh*`→zh-CN（含 TW/HK/Hans、大小写）、`en*`→en-US、其他→en-US、系统语言顺序取首个受支持、空输入；`resolveLanguage` 显式设置优先与 system 解析 |
| `docs/m1-report-i18n.md` | 本报告 |

## 2. 使用的技能

- **ponytail（full）**：不引 i18next，自实现最小 `translate` + React Context；只为契约要求的导出写代码，无额外抽象；缺失 key/生产回退/插值等非平凡逻辑配单元测试。
- **unslop（cjk 排版）**：中文全角标点与弯引号、中文与英文/数字间半角空格（`Agent`、`M3`、`{{count}} 条`）、中文相对时间单位空格；英文 sentence case、标签无句号、全篇无感叹号。
- **ui-ux-pro-max**：文案只给短标签与清晰错误反馈（读取设置失败/保存设置失败），不写“欢迎回来”等装饰文案。
- **awesome-design-md**：本模块无 UI 样式，未直接使用（字体栈由渲染层 CodeBuddy/Codex 按方案 §5.3/§8.5 落地）。

## 3. 与协作方的对齐

- `docs/m1-ui-keys.json`（渲染层 CodeBuddy 提供，42 个 required key）：**全部已覆盖**，zh/en 文案逐字一致。
- 已扫描当前 `src/renderer/src/**`、`src/main/**` 的 `t(...)` / `translate(...)` 引用与字面 key 映射表（Sidebar、routes、SettingsPage 选项表、Toast、Dialog、StatusScreens、占位页、tray.ts、window.ts），**引用的 key 全部存在**。
- 主进程实际使用 `tray.show`（方案契约表写法），任务要求为 `tray.showWindow`，两个 key 均已提供；`app.windowTitle` 提供无参数版本（Codex 当前无参调用），另备 `app.windowTitle.withPage` 供后续带 `{ page }` 使用。
- 方案 §8.2 全部示例 key 已一并备好（含「请填写否决原因」「已达重试上限，请重新描述需求」「方案多次未通过，请重新描述需求」等），M2–M6 才用的 key 在 M1 会触发 `check-i18n` 的未引用警告，属预期、不阻断。
- 复数 `demand.queue.ahead.one`：中英都改为无占位符硬编码 1（「排队中，前面还有 1 条」 / `Queued, 1 ahead`），避免与 `.other` 的 `{{count}}` 造成跨语言占位符集合不一致；任务要求“两份 key 100% 一致”，且中文 `Intl.PluralRules('zh-CN')` 只产出 `other`，`.one` 仅作 key 对齐。运行时 `count: 1` 中文仍输出「排队中，前面还有 1 条」。

## 4. 实跑命令与真实结果

| 命令 | 结果 |
|---|---|
| `node --version` | `v24.16.0`（成功） |
| `node scripts/check-i18n.mjs` | **未跑通**：工具权限在非交互模式下拒绝 PowerShell 执行该命令（`Permission to use PowerShell has been denied because this tool requires approval but permission prompts are not available in non-interactive mode`）。多次重试结果相同；`node scripts/make-pseudo-locale.mjs` 同理未执行。 |
| `pnpm test` / vitest | **未执行**：`node_modules` 尚不存在（`Get-ChildItem node_modules` 退出码 1，Codex 仍在安装依赖），且 `pnpm` 命令同样被权限拒绝；未自行 `pnpm install`。 |
| 静态人工核对 | 两份 locale 均 85 key、逐行 key 顺序一致；所有 `{{...}}` 集合一致；`.one/.other` 成对且基础 key 存在；JSON 合法；当前 src 引用 key 全部命中。 |

> 需要 Hermes 在有权限的环境复跑：
> `node scripts/check-i18n.mjs`
> `node scripts/make-pseudo-locale.mjs`
> `pnpm test`（`tests/unit/i18n.test.ts`、`format.test.ts`、`localeResolver.test.ts`）
> 期望：`check-i18n` 输出 `Result: OK`（仅有 M2+ 未引用 key 警告与可能的硬编码中文警告），退出码 0；`make-pseudo-locale` 输出 `pseudo-XA: 85 keys -> .../pseudo-XA.json (body length x~1.4x)`。

## 5. 缺失依赖 / 需转交事项

- **新增依赖**：无（不引入 i18next；`vitest`、`react` 已在 `package.json`）。
- **需 Codex 补 `tsconfig.node.json`**：当前缺少 `"resolveJsonModule": true`（`src/shared/i18n/types.ts` 直接 import 两份 locale JSON，且 `tsconfig.node.json` 的 `include` 含 `src/shared/**/*.ts`），并缺少 `"target": "ES2022"` / `"lib": ["ES2022"]`（`src/shared/i18n` 使用 `Intl.PluralRules`、`Intl.RelativeTimeFormat`、`Map`）。`tsconfig.web.json` 已有 `resolveJsonModule` + DOM/ES2022，无需改。
- **可选**：
  - `package.json` 的 `scripts` 可增 `"dev:pseudo": "node scripts/make-pseudo-locale.mjs"`（方案 §8.6 提到 `pnpm dev:pseudo`；属 Codex 范围）。
  - `.gitignore` 可忽略运行时生成的 `src/shared/i18n/locales/pseudo-XA.json`（属 Codex 范围）。
- **缺失 key**：无。当前 `docs/m1-ui-keys.json` 与已出现的渲染层/主进程代码引用均已覆盖；后续若新增引用，请继续更新 `docs/m1-ui-keys.json` 由 Hermes 汇总。

## 6. 风险与已知限制

1. **本地未实跑**：脚本与单测只做了静态核对，未直接执行（权限限制 + `node_modules` 未就绪）。若 `check-i18n.mjs` 在实跑中暴露边界问题，优先检查 `walk`、未引用 key 的引号匹配正则与 TSX 注释剥离正则。
2. **生产环境缺失 key 判定**：`translate` 判定开发/生产顺序为 `process.env.NODE_ENV` → Vite `import.meta.env.DEV` → `ELECTRON_RENDERER_URL` → Electron `process.versions.electron`（视为生产）→ 默认开发。若打包后的主进程缺少 `NODE_ENV`，会按生产走 zh-CN 回退；若开发时渲染层/主进程环境变量被强制成 `production`，会跳过 `[[missing]]` 占位。
3. **中文相对时间空格**：依赖对 `Intl.RelativeTimeFormat` 输出做 `数字 + 非数字/非空格` 补空格的后处理；若未来 Node/Chromium ICU 输出格式变化（例如已经自带空格），正则在已有空格处不生效，不会重复加空格；“昨天/上周”等无数字输出保持原样。
4. **未引用 key 警告**：M1 仅有壳层/设置，§8.2 预置的 M2–M6 key 会产生警告，按方案约定不阻断；`--strict` 目前也会因这些警告失败，CI 建议用默认模式或等后续里程碑补齐引用后再启用 `--strict`。
5. **伪本地化长度**：按字母每 5 个重复 2 个（约 +40% 字母长度）再加 `⟦⟧` 标记，短文案整体增幅可到约 50%，适合做布局压测，不等同于精确 40% 字符膨胀。

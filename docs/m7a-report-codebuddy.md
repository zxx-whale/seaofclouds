# M7a 渲染层 + i18n 报告（CodeBuddy）

日期：2026-12-25  
范围：`M7a-契约.md` §1.3（渲染层接线）、§2.4（i18n / UI）、§3 对应的渲染层与文案。  
并行方：Codex（主进程 / shared 其它 / preload / 迁移 / 测试）。仅修改独占可写范围：`src/renderer/**`、`src/shared/i18n/format.ts`、`src/shared/i18n/locales/{zh-CN,en-US}.json`、`docs/m7a-report-codebuddy.md`；未修改 `src/main`、`src/preload`、`src/shared/types.ts`、`package.json`、`tests`；未新增依赖；未执行 `git commit/reset/clean`。

## 1. 交付

### 1.1 `src/shared/i18n/format.ts`
- 新增 `formatBytes(locale, bytes)`：1024 进制，单位固定 `B / KB / MB / GB`（zh/en 一致）；`<1024` 显示整数 B，`<10` 的缩放值保留 1 位小数，`≥10` 四舍五入为整数；非法/负数/0 回退 `0 B`；整数部分使用 `formatNumber(locale, …)` 分位。进位边界（如 1048575 B → `1.0 MB`）做了处理。

### 1.2 `src/renderer/src/lib/ipc.ts`
- 本地定义并按契约导出类型：`CacheCategory`、`CacheCategoryDto`、`CacheStatsDto`、`CacheCleanResult`、`CacheDirResult`、`CacheSettings`、`CacheSetDirInput`、`BackupSummary`；常量 `CACHE_CATEGORIES`、`DEFAULT_CACHE_SETTINGS`、`BYTES_PER_GB`；`cacheSettingsOf(snapshot)`（读取 `snapshot.cache`，缺失时回退默认值）。
- 新增 `cache` 命名空间：`cache.scan()`、`cache.clean(categories | 'all')`、`cache.setDir({ dir, migrate, cleanOld })`；`backup` 命名空间：`backup.export()`、`backup.import()`。沿用 M3/M5/M6 的运行时桥接检查（`window.api.cache` / `window.api.backup` 缺失时抛可读错误），避免与 Codex preload 接线时序冲突。
- `ERROR_KEY_BY_CODE` 新增：`cache.invalidDir` → `errors.cache.invalidDir`、`cache.cleanFailed` → `errors.cache.cleanFailed`、`backup.invalidFile` → `errors.backup.invalidFile`、`backup.importFailed` → `errors.backup.importFailed`。
- 说明：执行期间 Codex 已落盘 `src/shared/types.ts` 中的同名 Cache/Backup 类型与 `SettingsSnapshot.cache`；渲染层本地类型与之字段一致，未改动 shared 其它文件。

### 1.3 `src/renderer/src/pages/cache/CachePage.tsx`（重写）
- 顶部：`cache.title` + 总占用 `cache.total`（`formatBytes`，tabular-nums）+ 总文件数 + 「刷新」（`RefreshCw`，扫描中旋转禁用）。
- 四类列表（固定顺序 logs/sessions/responses/artifacts）：图标 + 名称 + 说明 + 占用 + 文件数（tabular-nums）+ 每类「清理」按钮（空类禁用）；「一键清理全部」按钮（空类/扫描中禁用）；空缓存显示 `cache.empty` 提示。
- 清理二次确认：Radix `Dialog`，标题 `cache.cleanConfirm.title`，正文 `cache.cleanConfirm.body`（`{{size}}` 为 `formatBytes` 的目标释放量）；确认调用 `cache.clean`，成功 toast `cache.cleaned`（`{{size}}` = `freedBytes`）并刷新扫描；失败 toast 错误。扫描/清理有并发序号保护。
- 自动清理：复用 `CacheSettingsRows`（开关 `cache.auto`、保留天数 1–3650、占用上限 GB 0.1–10240，保存时 `maxBytes = Math.round(gb * 1024^3)`），变更即 `settings.update({ cache })`，非法值 toast `cache.invalidNumber` 并回滚输入；失败 toast `errors.settings.updateFailed`。未显示未实现信息。
- 缓存目录：显示 `cache:scan` 返回的 `dir`；「修改缓存目录」→ `pickFolder()` → Dialog「旧目录缓存是否迁移」（`cache.migrate.confirm`，按钮 取消/不迁移/迁移）→ 选「不迁移」进入二次 Dialog「是否清理旧缓存？」（`cache.dir.cleanOld.confirm`，按钮 取消/保留/清理）→ `cache.setDir({ dir, migrate, cleanOld })`；成功 toast `cache.dir.updated` 并刷新占用；失败 toast 错误并关闭对话框；取消不调用 `setDir`。

### 1.4 新增 `src/renderer/src/components/cache/CacheSettingsRows.tsx`
- 缓存页与设置页共用的三行设置（自动清理开关、保留天数、占用上限 GB），无 DOM `id`（仅 `aria-label`），两页复用不产生重复 id；输入框 Enter/blur 提交、busy 防重入、值未变不保存。

### 1.5 设置页 `src/renderer/src/pages/settings/SettingsPage.tsx`
- 新增「缓存」分组（`settings.sections.cache`）：自动清理开关 / 保留天数 / 占用上限（`CacheSettingsRows`，与缓存页一致）+ 缓存目录说明与进入 `/cache` 的按钮（不重复 id，目录修改仍在缓存页完成）。
- 新增「备份」分组（`settings.sections.backup`）：说明（`settings.backup.desc`，注明不含 API Key）、「导出配置与需求」「导入备份」按钮。
  - 导出：`backup.export()`；`path === null`（取消）无 toast 无错；成功 toast `settings.backup.exported`（`{{path}}`）；失败 toast 错误。
  - 导入：点击「导入备份」先弹出 Radix `Dialog` 二次确认（`settings.backup.importConfirm.title/body`）；确认后 `backup.import()`；取消返回 `path: null` 时静默关闭；成功 toast `settings.backup.imported`（`{{path}}`）+ 行数摘要（`settings.backup.importedSummary`，`table: count` 列表），随后重新 `getSettings()` 更新 settings store，并并行刷新 provider store（`load()`）与 demand store（`refresh()`）；失败 toast 错误。
- 导入确认 Dialog 位于该分组内，未使用嵌套表单。

### 1.6 路由 / 侧栏 / 样式
- `src/renderer/src/app/Sidebar.tsx`：「管理」组新增「缓存」入口（`Database` 图标，`nav.cache`）。
- `src/renderer/src/app/routes.ts`：`/cache` 的 `titleKey` 改为 `nav.cache`。
- `src/renderer/src/styles/base.css`：追加 M7a 缓存页样式（`.cache-summary`、`.cache-total`、`.cache-category-*`、`.cache-actions-row`、`.cache-dir-*` 等，数值列 `font-variant-numeric: tabular-nums`，路径使用等宽字体）。

### 1.7 i18n（zh-CN / en-US 对齐）
- 新增契约 §2.4 全部 key：
  - 导航/通用：`nav.cache`、`cache.title`、`cache.total`、`cache.refresh`、`cache.empty`、`cache.files`、`cache.clean`、`cache.cleanAll`、`cache.cleanConfirm.title`、`cache.cleanConfirm.body`、`cache.cleaned`、`cache.auto`、`cache.auto.desc`、`cache.keepDays`、`cache.keepDays.desc`、`cache.maxGb`、`cache.maxGb.desc`、`cache.invalidNumber`、`cache.dir.title`、`cache.dir.desc`、`cache.dir.change`、`cache.dir.cleanOld.confirm`、`cache.dir.cleanOld.clean`、`cache.dir.cleanOld.keep`、`cache.dir.updated`。
  - 分类：`cache.category.{logs,sessions,responses,artifacts}` 及各自 `.desc`。
  - 设置页：`settings.sections.cache`、`settings.sections.backup`、`settings.backup.{desc,export,import,exported,imported,importConfirm.title,importConfirm.body}`。
  - 错误：`errors.cache.invalidDir`、`errors.cache.cleanFailed`、`errors.backup.invalidFile`、`errors.backup.importFailed`。
  - 为契约 UI 流程补充的同页文案 key：`cache.keepDays.unit`、`cache.maxGb.unit`、`cache.migrate.action`、`cache.migrate.skip`、`settings.backup.importedSummary`。
- 复用已有 `cache.migrate.confirm`（旧目录缓存是否迁移）。
- 删除无引用 `placeholder.cache.title`、`placeholder.cache.description`（中英各 2 条）。
- 中英 key 数量与占位符完全一致；新增 UI 无硬编码中文。

## 2. 自测结果（真实输出）

### `pnpm check:i18n`
```text
i18n check: 830 keys, 0 error(s), 36 warning(s)
Result: OK
```
- 0 error；新增 key 均已引用；无 Hardcoded Chinese 警告；warnings 均为历史未引用 key（未新增无用 key，删除 `placeholder.cache.*` 后 warning 由 37 降至 36）。

### `pnpm typecheck`（全量）
```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
EXIT=0
```
- 0 错误。执行时 Codex 已落盘 `src/shared/types.ts`、`constants.ts`、`schemas.ts`、`settingsService.ts`、`cacheService.ts`、`cachePaths.ts`，全量 typecheck 通过。

### `npx tsc -p tsconfig.web.json --noEmit`（渲染层单独）
```text
（无输出）
```
- 0 错误。

### 现有单测 `npx vitest run tests/unit/format.test.ts`
```text
Test Files  1 passed (1)
Tests       10 passed (10)
```
- 现有 format 断言未回归；`formatBytes` 未破坏已有导出。

## 3. 缺口 / 说明
- `formatBytes` 单测：契约 §2.4 提到「+ 测试」，但本次任务明确 `tests/` 为禁止写入范围，故未新增 `tests/unit/*` 用例；建议 Codex/Hermes 在 `tests/unit/format.test.ts` 补充 `formatBytes` 断言（当前实现行为：`0→0 B`、`512→512 B`、`1536→1.5 KB`、`2048→2.0 KB`、`10 KB→10 KB`、`1048575 B→1.0 MB`、单位固定 `B/KB/MB/GB`）。
- 检查时 Codex 的 `preload/index.ts` / `preload/api.d.ts` 尚未落盘 `cache` / `backup` 桥接，`main/ipc/cache.ts` 与 `backupService` 也尚未出现在工作区；渲染层通过 `window.api.cache` / `window.api.backup` 运行时检查接入，待 Codex 完成 preload 与 IPC 后即生效（缺失时页面会显示错误提示与 detail，不会崩溃）。
- 占用上限校验按契约采用 0.1–10240 GB 并换算 `maxBytes = Math.round(gb * 1024^3)`；当换算值超过 shared schema 上限 `1e13`（约 9313.2 GB）时由主进程拒绝，页面按 `errors.settings.updateFailed` 提示并回滚输入。
- 未运行 `pnpm test`（全量）/ `pnpm build` / `pnpm smoke`（属 Hermes 验收，且主进程侧仍在并行落盘中）；未执行任何 git 提交。

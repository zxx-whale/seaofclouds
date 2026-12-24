# M7a 验收报告（Hermes）

- 日期：2026-12-25
- 依据：`G:/001___学习相关/01_程序设计/02_项目实战/云海/M7/M7a-契约.md`
- 分工：Codex（主进程/shared/preload/测试）+ CodeBuddy（渲染层/i18n）；Hermes 修复与验收。

## 命令级证据（Hermes 复跑）
| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | exit 0 |
| `pnpm test` | 13 文件、**146 用例全过**（新增 `m7a-logic` 7 例；既有全部不回归） |
| `pnpm check:i18n` | 830 keys、0 error、36 warning，`Result: OK` |
| `pnpm exec electron-vite build` | exit 0 |
| `pnpm smoke` | `[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1`，exit 0 |

## Hermes 修复（Codex 未运行校验、留下编译/测试缺陷）
- `backupService.ts`：`fail` 改为函数声明使 TS 控制流收窄；`db.pragma('table_info')` 改为 `prepare('PRAGMA table_info(...)').all()`（node:sqlite 测试适配）。
- `ipc/m7.ts`：重名 `result` 变量改名。
- `docCli.ts`：`cacheDir` 可能为函数，统一解析。
- `demandService.getLogs`：日志读取改用缓存目录（原用 dataDir 导致执行日志读不到，m3-flow 4 例失败）。
- 测试：m4 snapshot 期望加 `cache` 默认；m3-flow/m5.1 旧路径断言迁到 `cache/sessions`、`cache/logs`；m7a rename 跨卷测试改为 `vi.mock('node:fs/promises')`（ESM 不可 spy）。

## CDP 实测（`verify-m7a.mjs`，14/15 通过，唯一 FAIL 为脚本期望偏差）
- **旧日志迁移**：启动前 `data/logs/legacy.ndjson` → 启动后存在 `data/cache/logs/legacy.ndjson` 且旧目录清空。
- **API**：`cache.scan()` 返回 `dir=data/cache`、四类 `logs 2 文件/110B、sessions 50B、responses 30B、artifacts 20B`、`totalFiles=5`；`clean(['sessions'])` 只清该类（freedFiles 1/50B）；`clean('all')` 清空 4 文件且 total 0。
- **缓存页**：侧栏出现「缓存」；页面显示「总占用 3.0 KB」、四类名称/说明/文件数/大小、一键清理全部、自动清理/保留天数/占用上限/缓存目录/修改缓存目录；行内「清理」→ 确认框写明「将释放 2.0 KB」→ 确认后 toast「已清理，释放 2.0 KB」，artifacts 归零、logs 保留。（唯一 FAIL：脚本期望 logs 2 文件，实际 clean-all 后新增仅 b.log 1 文件，页面数字正确。）
- **设置页**：含「备份」分组、「导出配置与需求」「导入备份」按钮及缓存相关设置。
- **缓存目录**：`cache.setDir({dir: next, migrate:true})` 迁移 `logs/b.log` 到新目录、`settings.cache.dir` 持久化、`scan.dir` 跟随；嵌套目录返回 `cache.invalidDir`；`settings.update({cache:{auto,keepDays:3,maxBytes}})` 持久化成功。
- **自动清理 / 备份**：由 `m7a-logic` 覆盖（按 mtime 超 keepDays 或超 maxBytes 清理；导出不含 `provider_secrets`/ciphertext、导入恢复行并保留本地密钥、事务回滚、gzip 炸弹/大小/schema 拒绝）。备份导出/导入的 Electron 原生文件对话框未在 CDP 自动化（IPC 层调 `dialog`），由单测直接传路径验证。
- 渲染层异常 0。

## 偏差 / 风险
- `responses`、`artifacts` 暂无真实写入方（显示 0 B，预留目录）。
- 备份导入无法与 `app.json`/`models.json` 文件写入组成单一跨资源事务（Codex 报告已注明）。
- 未做 dataDir/logDir 指针迁移（不在 M7a 验收范围）。
- 报告：`docs/m7a-report-codex.md`、`docs/m7a-report-codebuddy.md`。

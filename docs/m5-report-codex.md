# 云海 M5 自动化主进程交付报告

2026-12-24 · Codex

## 结论

代码已接线，验收未通过。原有 77 项测试全部通过，新增 19 项通过 16 项。三项真实 Croner 检查和主进程类型检查因依赖未安装失败。构建成功，但 `out/main/index.js` 仍从外部导入 `croner`，当前环境无法直接启动新主进程。

## 实现范围

- `src/shared/{types,constants,schemas}.ts` 增加契约 DTO、11 个错误码、16 个通道、事件及 Zod 输入校验。preload 提供 `window.api.automation` 和可取消订阅的 `onAutomationUpdated`。
- 迁移 004 按契约建立五张表、两个索引，接入迁移列表和内嵌 SQL。沿用升级前备份和逐版本事务。
- `services/automation/` 下的 cron、store、docRunner、scheduler 和 flowService 负责规则换算、SQLite 读写、文档生成、每五秒调度、跳过或顺序补跑、重试、人工确认、失败续跑和重启恢复。每任务保留 30 条，流程列表取 20 条。等待用户决定的补跑不会被正常调度抢先触发。补跑轮到该任务才推进时间，退出后未执行项仍可识别。
- `prompts.ts`、需求阶段类型和 CLI 适配器区分 doc 与需求执行。文档只允许 Read、Glob、Grep，不创建权限 hook。复用 verifyMs、AttemptLog 和现有脱敏逻辑，检查项目、Agent、绝对输出目录和写权限。文件用 0o600 和 wx 创建，同秒同名在时间戳前加序号以保护已有产出。
- `ipc/automation.ts`、主进程入口、托盘和通知服务接入生命周期、事件广播及暂停状态。暂停状态由当前调度器持有，重启后恢复默认值。删除在途定时任务时按契约允许已启动的只读 CLI 自然结束，可能仍生成文档。
- `tests/fake-agent/fake-agent.mjs` 覆盖文档成功、慢执行、连续失败与首次失败。新增 `tests/unit/m5-logic.test.ts` 并纳入 Node 类型检查。定时调度状态测试使用固定的一分钟间隔，三项规则测试单独加载真实适配器。文档写入、超时、连续三次退出和流程失败续跑均使用真实 fake-agent 子进程。托盘和通知用 Electron mock。
- 未改动渲染层、共享 i18n、契约和 CodeBuddy 报告，未执行 Git 提交或回退操作。

## 依赖与阻塞

`package.json` 声明 `croner@^11.2.0`，`pnpm-lock.yaml` 记录 11.2.0。版本、引擎要求、完整性值取自本机 npm 的 npmmirror 元数据，清单和锁文件由手工补入。计划安装到项目 `node_modules/croner`，store 为项目 `.pnpm-store`，无全局安装。用途为本地时区标准五段 Cron 校验及严格晚于基准时间的下一次触发计算，时间存为 UTC ISO 字符串。

本地无安装包，无法按原定顺序先读安装后的类型定义。封装依据 Croner 11.2.0 上游源码中的 `Cron`、`mode: '5-part'`、`nextRun(from)` 编写。未伪造类型声明或替换生产依赖。还需在允许联网安装的环境中通过 `pnpm add croner` 补装，复核实际类型、锁文件并重跑下列命令和隔离目录 CDP 验收。

安装尝试的错误节选如下。

```text
pnpm add croner
Error: ERR_PNPM_PACKAGE_MANAGER_ADD_RESOLVE_LATEST
Failed to resolve the latest version of croner: Failed to fetch metadata
from https://registry.npmmirror.com/croner: error sending request:
client error (Connect): tcp connect error: 以一种访问权限不允许的方式做
了一个访问套接字的尝试。 (os error 10013)

pnpm add croner --offline
Error: ERR_PNPM_PACKAGE_MANAGER_ADD_RESOLVE_LATEST
Failed to resolve croner@latest in package mirror

pnpm install --frozen-lockfile --ignore-scripts
Error: ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK
Failed to open the store operation lock
拒绝访问。 (os error 5)
```

自动审批拒绝了沙箱外的 `pnpm add croner`、`pnpm install --frozen-lockfile --ignore-scripts`、`pnpm add croner@11.2.0 --ignore-scripts` 和 `pnpm smoke`。均只返回 `Rejected("approval request failed")`，无进一步原因。smoke 没有启动。未执行 Electron 隔离目录 CDP、真实 Claude Code、系统通知真机和真实托盘鼠标操作。

## CodeBuddy 交接

契约 DTO、通道名和错误码无偏差。广播使用 `automation.updated`，载荷为 `{ scope, jobId?, runId? }`。通知使用 `notification.flowConfirm.title`、`notification.flowConfirm.body`，参数为 `{{name}}`。拒绝流程使用 REJECTED 和空错误码，主动跳过补跑使用 SKIPPED 和空错误码，重入跳过使用 `automation.skipped`。未新增额外翻译要求。

## 验证输出

以下为最后一次各命令的终端输出，去除颜色控制字符。类型检查在 Node 阶段停止，单独运行 `pnpm exec tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo` 退出码 0，无输出。`git diff --check` 对本次修改的已跟踪文件返回 0。

### `pnpm typecheck` 退出码 1

```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
src/main/services/automation/cron.ts(1,22): error TS2307: Cannot find module 'croner' or its corresponding type declarations.
[ELIFECYCLE] Command failed with exit code 2.
```

### `pnpm test` 退出码 1

```text
$ vitest run

 RUN  v3.2.7 F:/dev/dev_project/seaofclouds

 ✓ tests/unit/localeResolver.test.ts (7 tests) 7ms
 ✓ tests/unit/i18n.test.ts (11 tests) 14ms
 ✓ tests/unit/format.test.ts (10 tests) 39ms
 ✓ tests/unit/m2-logic.test.ts (3 tests) 9ms
 ✓ tests/unit/m2.1-logic.test.ts (15 tests) 138ms
 ✓ tests/unit/m3-ipc.test.ts (1 test) 15ms
 ✓ tests/unit/m4-logic.test.ts (9 tests) 150ms
 ❯ tests/unit/m5-logic.test.ts (19 tests | 3 failed) 1604ms
   × 真实 Croner > 四类规则归一化，星期去重 45ms
     → Cannot find package 'croner' imported from 'F:/dev/dev_project/seaofclouds/src/main/services/automation/cron.ts'
   × 真实 Croner > 本地时间严格向后，跨日、周、月和闰年 2ms
     → Cannot find package 'croner' imported from 'F:/dev/dev_project/seaofclouds/src/main/services/automation/cron.ts'
   × 真实 Croner > 拒绝非法时间、字段和非标准 Cron 2ms
     → Cannot find package 'croner' imported from 'F:/dev/dev_project/seaofclouds/src/main/services/automation/cron.ts'
   ✓ 004 与内嵌 SQL 一致，重启迁移幂等 27ms
   ✓ 保存校验、软删除显示、编辑语言保持、启停与级联删除 53ms
   ✓ 真实 fake-agent doc 只读、无 hook，产出和日志保留创建语言 171ms
   ✓ 同名文件独占创建、文件名净化、超时 abort 83ms
   ✓ 重复到期只写 SKIPPED，失败尝试三次，错误脱敏限长 26ms
   ✓ 真实 DOC_FAIL 连续三次失败，仅保留一条运行和三次退出记录  440ms
   ✓ 每任务仅存最近 30 条，启动恢复 RUNNING 和缺失的 next_run_at 13ms
   ✓ 错过严格超过 60 秒，先等决定，再按原计划逐个补跑 54ms
   ✓ 补跑期间退出，未轮到的任务重启仍然提示，已开始的标记 appCrash 14ms
   ✓ 跳过错过任务，暂停期间不执行，恢复后只下推时间 14ms
   ✓ 模板调序保留 id，流程快照保留语言，前文截断与合并文档 35ms
   ✓ 等待确认跨重启，允许继续，拒绝时跳过后续步骤 62ms
   ✓ 真实 fake-agent 首次失败，确认过的步骤续跑 attempt+1，不重复前序  435ms
   ✓ 退出中断后重启恢复失败步骤，后续仍为 PENDING，可续跑 92ms
   ✓ 流程列表仅含最近 20 条且带步骤 15ms
   ✓ IPC/preload 通道、Zod 错误、广播订阅、托盘双向同步与通知回退 19ms
 ✓ tests/unit/m3-logic.test.ts (14 tests) 3825ms
   ✓ Git 回滚只恢复本次变更，拒绝覆盖之后的用户编辑  3035ms
 ✓ tests/unit/m3-flow.test.ts (7 tests) 18564ms
   ✓ M3 假 CLI 与权限审批 > 默认回退、审批前重新校验、撤销验收权限和同方案重试  1920ms
   ✓ M3 假 CLI 与权限审批 > 执行超时结束真实子进程并释放槽位  3226ms
   ✓ M3 假 CLI 与权限审批 > 启动恢复遗留规划、执行、验收和审批记录，继续调度排队方案  1342ms
   ✓ M3 假 CLI 与权限审批 > 校验、驳回、批准、验收否决、切换语言、执行与验收、Git 回滚  6900ms
   ✓ M3 假 CLI 与权限审批 > 超时拒绝、不自动回滚、中止后调度下一条和取消排队  1995ms
   ✓ M3 假 CLI 与权限审批 > 执行异常同方案重试封顶、原始 stderr 隔离、格式修复只重试一次  3050ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 3 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/unit/m5-logic.test.ts > 真实 Croner > 四类规则归一化，星期去重
 FAIL  tests/unit/m5-logic.test.ts > 真实 Croner > 本地时间严格向后，跨日、周、月和闰年
 FAIL  tests/unit/m5-logic.test.ts > 真实 Croner > 拒绝非法时间、字段和非标准 Cron
Error: Cannot find package 'croner' imported from 'F:/dev/dev_project/seaofclouds/src/main/services/automation/cron.ts'
 ❯ src/main/services/automation/cron.ts:1:1
      1| import { Cron } from 'croner'
       | ^
      2| import { scheduleRuleSchema } from '../../../shared/schemas'
      3| import type { ScheduleRule } from '../../../shared/types'

Caused by: Error: Failed to load url croner (resolved id: croner) in F:/dev/dev_project/seaofclouds/src/main/services/automation/cron.ts. Does the file exist?
 ❯ loadAndTransform node_modules/.pnpm/vite@7.3.8_@types+node@22.2_1d56714e879c533e3f2330044ce21e88/node_modules/vite/dist/node/chunks/config.js:22907:33

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/3]⎯


 Test Files  1 failed | 9 passed (10)
      Tests  3 failed | 93 passed (96)
   Start at  20:56:24
   Duration  20.67s (transform 1.89s, setup 0ms, collect 6.09s, tests 24.37s, environment 2ms, prepare 4.18s)

[ELIFECYCLE] Test failed. See above for more details.
```

### `pnpm exec electron-vite build` 退出码 0

```text
vite v7.3.8 building ssr environment for production...
transforming...
✓ 59 modules transformed.
rendering chunks...
out/main/index.js  240.92 kB
✓ built in 915ms
vite v7.3.8 building ssr environment for production...
transforming...
✓ 2 modules transformed.
rendering chunks...
out/preload/index.cjs  8.11 kB
✓ built in 36ms
vite v7.3.8 building client environment for production...
transforming...
✓ 1772 modules transformed.
rendering chunks...
../../out/renderer/index.html                     0.52 kB
../../out/renderer/assets/index-Cz7VfOAj.css     74.98 kB
../../out/renderer/assets/index-Bp-DYp0A.js   1,315.45 kB
✓ built in 5.97s
```

### `pnpm check:i18n` 退出码 0，末两行

```text
i18n check: 720 keys, 0 error(s), 38 warning(s)
Result: OK
```

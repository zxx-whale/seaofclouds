# 云海 M6 主进程交付报告

2026-12-24 · Codex · Windows · Node v24.16.0 · pnpm 12.18.0

## 结果

主进程、共享契约、preload 和单测已完成。12 个测试文件共 130 项通过，含 M6 新增 15 项。全量类型检查、M6 测试独立严格类型检查、国际化检查、构建和 Electron 启动冒烟通过。

## 实现与文件

| 文件 | 实现 |
| --- | --- |
| `src/shared/{constants,types,schemas}.ts` | 4 个 M6 通道、用量与余额 DTO、3 个错误码、阈值与单价校验。最多 200 条单价，去空格后不区分大小写去重，缓存单价缺省为 0。 |
| `src/main/services/settingsService.ts` | 阈值默认 20，可设为 0 关闭。部分更新合并原配置，保存后从快照读取。 |
| `src/main/services/usageService.ts` | 按本地日历的 1、3、7、30 天分桶，空日期补零，按总量降序和模型名升序排列。总量只含输入和输出，缓存单列并计费。模型名去空格后精确匹配，只合计有单价的模型，无可计价数据返回 null。单价固定存入数据目录下的 `config/models.json`，拒绝目录联接和符号链接，同目录写完再替换，缺失或损坏返回空列表。 |
| `src/main/services/balanceService.ts` | 仅查询启用项，按 HTTPS origin 选择 DeepSeek、Moonshot、OpenRouter 固定端点，拒绝重定向，单项超时 8 秒。优先使用 SecretService，仅同源预设可回退到环境密钥。保留原币种，失败只返回简短原因，不记录认证头和原始异常。 |
| `src/main/services/demandStore.ts`、`src/main/services/automation/{store,scheduler,flowService}.ts` | 需求与自动化共用用量插入函数，保留需求尝试计数。定时任务或流程步骤成功且有 usage 时，在保存成功状态的同一事务写入，自动化的 demand_id、attempt_id 均为 NULL。 |
| `src/main/ipc/usage.ts`、`src/main/index.ts`、`src/preload/{index.ts,api.d.ts}` | 接入 `window.api.usage` 的 summary、balanceQuery、getModelPrices、saveModelPrices。校验和整体查询异常仅返回约定错误码。 |
| `tests/unit/m6-logic.test.ts`、`tests/unit/m4-logic.test.ts` | 新增日期边界、费用、单价文件与路径、余额解析和失败隔离、自动化重试与续跑、设置持久化、IPC 往返测试。旧配置快照增加默认阈值断言。 |

## 验证边界与注意事项

- 余额测试全部注入模拟请求或使用空提供商列表。未连接 DeepSeek、Moonshot、OpenRouter，未验证真实账号权限、实际响应或系统密钥解密。测试检查了 8000 ms 超时配置，没有等待真实网络超时。
- 自动化新增测试通过注入文档执行结果验证记账，没有调用真实 Claude Code。CLI 未返回 usage 时不记账。Electron 冒烟使用隔离数据目录，图表交互、提醒及中英文切换的 CDP 验收按分工由 Hermes 负责。
- 为区分无提供商与读取列表失败，余额服务在整体失败时附带内部错误标记，IPC 将其转为 `balance.queryFailed`。成功返回的共享 DTO 不变。用量按契约在主进程内聚合最多 30 天的明细，大数据量下尚未做性能压测。
- 首轮类型检查发现并行开发中的 BalanceAlert 导入路径错误，最终复测已消失。`tsconfig.node.json` 未包含 M6 测试，另行执行严格检查。首次独立检查时 PowerShell 把未加引号的类型库参数拆开，加引号后通过。
- 国际化检查仍有 35 条未引用键警告。现有冒烟脚本使用 `shell: true` 触发 Node DEP0190 提示。未改渲染层、共享翻译、依赖或数据库结构，未提交 Git。

## 最终验证输出

### `pnpm typecheck`（退出码 0）

```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
```

### `pnpm exec tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --resolveJsonModule --esModuleInterop --skipLibCheck --types 'node,vitest/globals' tests/unit/m6-logic.test.ts`（退出码 0）

命令未输出诊断。

### `pnpm test`（退出码 0）

```text
$ vitest run

 RUN  v3.2.7 F:/dev/dev_project/seaofclouds

 ✓ tests/unit/localeResolver.test.ts (7 tests) 5ms
 ✓ tests/unit/i18n.test.ts (11 tests) 21ms
 ✓ tests/unit/format.test.ts (10 tests) 47ms
 ✓ tests/unit/m2-logic.test.ts (3 tests) 8ms
 ✓ tests/unit/m3-ipc.test.ts (1 test) 21ms
 ✓ tests/unit/m2.1-logic.test.ts (15 tests) 190ms
 ✓ tests/unit/m4-logic.test.ts (9 tests) 267ms
 ✓ tests/unit/m6-logic.test.ts (15 tests) 774ms
 ✓ tests/unit/m5-logic.test.ts (19 tests) 2171ms
   ✓ 真实 DOC_FAIL 连续三次失败，仅保留一条运行和三次退出记录  689ms
   ✓ 真实 fake-agent 首次失败，确认过的步骤续跑 attempt+1，不重复前序  562ms
 ✓ tests/unit/m3-logic.test.ts (14 tests) 5017ms
   ✓ 离线 hook 进程 > deny  327ms
   ✓ 离线 hook 进程 > invalid  310ms
   ✓ Git 回滚只恢复本次变更，拒绝覆盖之后的用户编辑  3736ms
 ✓ tests/unit/m5.1-logic.test.ts (19 tests) 8601ms
   ✓ 同一轮巡检写回版本、保留失败旧版本，WorkBuddy 仅检查文件存在  563ms
   ✓ 定时任务用 dsh 替身重试三次，逐次记录脱敏后的最后一行  555ms
   ✓ 一次性执行器复用文档超时并回收 Codex 文件  5737ms
 ✓ tests/unit/m3-flow.test.ts (7 tests) 19597ms
   ✓ M3 假 CLI 与权限审批 > 默认回退、审批前重新校验、撤销验收权限和同方案重试  2598ms
   ✓ M3 假 CLI 与权限审批 > 执行超时结束真实子进程并释放槽位  3482ms
   ✓ M3 假 CLI 与权限审批 > 启动恢复遗留规划、执行、验收和审批记录，继续调度排队方案  1255ms
   ✓ M3 假 CLI 与权限审批 > 校验、驳回、批准、验收否决、切换语言、执行与验收、Git 回滚  6898ms
   ✓ M3 假 CLI 与权限审批 > 超时拒绝、不自动回滚、中止后调度下一条和取消排队  2168ms
   ✓ M3 假 CLI 与权限审批 > 执行异常同方案重试封顶、原始 stderr 隔离、格式修复只重试一次  3014ms

 Test Files  12 passed (12)
      Tests  130 passed (130)
   Start at  22:26:13
   Duration  22.53s (transform 3.39s, setup 0ms, collect 9.65s, tests 36.72s, environment 3ms, prepare 7.10s)
```

### `pnpm check:i18n`（退出码 0，摘录汇总）

```text
i18n check: 763 keys, 0 error(s), 35 warning(s)
Result: OK
```

### `pnpm exec electron-vite build`（退出码 0）

```text
vite v7.3.8 building ssr environment for production...
transforming...
✓ 64 modules transformed.
rendering chunks...
out/main/index.js  260.20 kB
✓ built in 608ms
vite v7.3.8 building ssr environment for production...
transforming...
✓ 2 modules transformed.
rendering chunks...
out/preload/index.cjs  8.75 kB
✓ built in 30ms
vite v7.3.8 building client environment for production...
transforming...
✓ 2393 modules transformed.
rendering chunks...
../../out/renderer/index.html                          0.52 kB
../../out/renderer/assets/index-D76EYbDH.css          82.99 kB
../../out/renderer/assets/BalancePage-rUPokN4t.js      4.17 kB
../../out/renderer/assets/UsagePage-DmPOJIje.js    1,169.93 kB
../../out/renderer/assets/index-DhRh9eIy.js        1,346.13 kB
✓ built in 8.46s
```

### `pnpm smoke`（退出码 0）

```text
$ node scripts/smoke.mjs

[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1
(node:27872) [DEP0190] DeprecationWarning: Passing args to a child process with shell option true can lead to security vulnerabilities, as the arguments are not escaped, only concatenated.
(Use `node --trace-deprecation ...` to show where the warning was created)
```

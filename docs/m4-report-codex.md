# 云海 M2 增补与 M4 后端交付

2026-12-24 · Codex

## 改动

- 共享层新增 `agentRoles.ts`、`tokens.ts`，扩展类型、Zod 输入校验、协议预设和 IPC 通道。preload 暴露角色设置、嵌套设置及诊断导出，保留技术权限接口。
- 数据库 003 与打包内嵌 SQL 同步，迁移版本为 3。旧 Agent 按 kind 回填，显式保存空数组表示撤销所有角色，重检保留配置。旧方案和尝试的 Agent ID 为 null，历史需求默认 medium 和 0。Azure 旧记录改为 openai-compatible。
- 创建、重试、驳回重生成、审批与各阶段启动时校验。未指定执行者时按项目默认、全局默认和启用的执行者回退。决策可复用执行者，验收排除执行者和实际方案作者。方案、执行、验收及用量记录写入各自的 Agent ID。执行期间撤销验收角色会阻止验收，恢复后按同一方案重试。
- 估算按去首尾空白后的 Unicode 码点数计算，每字符 2 tokens，叠加难度基数后向上取整到千。默认 medium。OpenAI Responses 与 Chat 通过 Bearer 请求 GET /models，保留 Anthropic 和 Gemini。
- app.json 仍为版本 1。配置缺项合并默认值，旧并发和阶段时长超范围时仅对应项恢复默认值。新增开机自启同步、关闭到托盘、按实时阈值过滤日志、阶段超时、首次引导标记，以及成功、失败、待验收的通知和托盘回退。通知使用状态变化前的需求快照，区分 VERIFYING 和 ACCEPT_WAITING。
- 诊断保存对话框取消返回成功和 null。JSON 按字段白名单生成，以 0o600 创建。仅查询密钥记录是否存在，省略密文、密钥、环境映射、模型、日志、可执行文件路径和需求文本。URL 仅保留来源及常见版本路由，移除认证信息、查询串和自定义路径。分享前仍应核对自定义显示名称和服务域名。
- 测试更新 M2.1、M3，并新增 `tests/unit/m4-logic.test.ts`，纳入 Node 类型检查。仅改动 Codex 归属文件，未安装依赖、修改渲染层或翻译、提交 Git。

## Hermes 自动检测超时修复

根据 Hermes 的 Electron 隔离验收反馈，自动检测遗漏了 Hermes。本机 `hermes --version` 约耗时 7.8 秒，超过原有 5 秒上限后，注册流程跳过该 Agent。`hermes --help` 约耗时 10.2 秒，也会超时。

`AgentAdapter` 新增可选 `probeTimeoutMs`。仅 Hermes 设置为 15000 毫秒，版本与帮助命令各自计时，其他 CLI 保持 5000 毫秒。M2.1 单测新增 Hermes 超时配置和 DSH 沿用默认值的断言。本轮未复测 Electron 隔离环境下的实际检测结果。

## 修复后验收输出

### `pnpm typecheck` 退出码 0

```text
$ tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile .cache/node.tsbuildinfo && tsc -p tsconfig.web.json --noEmit --tsBuildInfoFile .cache/web.tsbuildinfo
```

### `pnpm test` 退出码 0

```text
$ vitest run

 RUN  v3.2.7 F:/dev/dev_project/seaofclouds

 ✓ tests/unit/localeResolver.test.ts (7 tests) 4ms
 ✓ tests/unit/i18n.test.ts (11 tests) 13ms
 ✓ tests/unit/format.test.ts (10 tests) 37ms
 ✓ tests/unit/m2-logic.test.ts (3 tests) 5ms
 ✓ tests/unit/m2.1-logic.test.ts (15 tests) 114ms
 ✓ tests/unit/m3-ipc.test.ts (1 test) 34ms
 ✓ tests/unit/m4-logic.test.ts (9 tests) 165ms
 ✓ tests/unit/m3-logic.test.ts (14 tests) 3913ms
   ✓ Git 回滚只恢复本次变更，拒绝覆盖之后的用户编辑  3141ms
 ✓ tests/unit/m3-flow.test.ts (7 tests) 19110ms
   ✓ M3 假 CLI 与权限审批 > 默认回退、审批前重新校验、撤销验收权限和同方案重试  2002ms
   ✓ M3 假 CLI 与权限审批 > 执行超时结束真实子进程并释放槽位  3262ms
   ✓ M3 假 CLI 与权限审批 > 启动恢复遗留规划、执行、验收和审批记录，继续调度排队方案  1405ms
   ✓ M3 假 CLI 与权限审批 > 校验、驳回、批准、验收否决、切换语言、执行与验收、Git 回滚  7185ms
   ✓ M3 假 CLI 与权限审批 > 超时拒绝、不自动回滚、中止后调度下一条和取消排队  2057ms
   ✓ M3 假 CLI 与权限审批 > 执行异常同方案重试封顶、原始 stderr 隔离、格式修复只重试一次  3045ms

 Test Files  9 passed (9)
      Tests  77 passed (77)
   Start at  20:18:01
   Duration  21.09s (transform 2.13s, setup 0ms, collect 5.47s, tests 23.40s, environment 4ms, prepare 3.96s)
```

### `pnpm exec electron-vite build` 退出码 0

```text
vite v7.3.8 building ssr environment for production...
transforming...
✓ 53 modules transformed.
rendering chunks...
out/main/index.js  182.04 kB
✓ built in 579ms
vite v7.3.8 building ssr environment for production...
transforming...
✓ 2 modules transformed.
rendering chunks...
out/preload/index.cjs  6.00 kB
✓ built in 40ms
vite v7.3.8 building client environment for production...
transforming...
✓ 1763 modules transformed.
rendering chunks...
../../out/renderer/index.html                     0.52 kB
../../out/renderer/assets/index-DXRTSSl2.css     64.76 kB
../../out/renderer/assets/index-BSw2ojN8.js   1,202.68 kB
✓ built in 5.97s
```

## 上轮国际化检查

### `pnpm check:i18n` 退出码 0（末两行）

```text
i18n check: 519 keys, 0 error(s), 40 warning(s)
Result: OK
```

## 未完成的实机验收与限制

- 默认测试使用真实 SQLite 临时库和不同 ID 的三个 fake-agent，常规执行阶段在进程内调用审批逻辑，规划和验收运行子进程。独立的 hook 测试模拟 HTTP 传输，覆盖允许、拒绝和异常。
- 额外设置 `SOF_TEST_LOOPBACK=1` 运行 `pnpm exec vitest run tests/unit/m3-flow.test.ts`，结果为 `Tests  3 failed | 4 passed (7)`。三个审批用例等待请求超时，报 `expected 0 to be greater than 0`。独立本地 HTTP 检查得到 `connect EACCES 127.0.0.1:2702`，当前沙箱拒绝本机回环连接。未更改权限桥或降低断言。
- 上轮在 Codex 沙箱内找到 `hermes.exe`，版本探测返回 `install state is not writable by this user`，无法写入安装锁。版本解析单测通过，本轮已按 Hermes 实测反馈延长超时。实际 CLI 沿用现有 Claude Code 和 fake-agent 适配能力，给 Hermes 分配角色不会新增 CLI 调用能力，缺少适配时仍受 `demand.permissionUnsupported` 限制。
- 自动审批对沙箱外回环复测、`pnpm smoke`、`hermes --version` 均返回 `Rejected("approval request failed")`，无更详细原因。未启动 Electron 冒烟测试。隔离目录 CDP、实际 Hermes 探测和完整 HTTP 链路仍待 Hermes 在有相应权限的环境验收。
- 系统通知、托盘、登录项和保存对话框用 mock 验证，写文件使用临时目录。smoke 模式跳过真实自启同步。按契约未新增 Playwright 或运行真实 Claude Code 闭环。
- `shortcut: deploy role is display/config only until automated dispatch exists`。技能沿用默认可用策略，未来引入独立权限门时再扩展。Responses 当前仅验证模型列表，未调用生成接口。

## CodeBuddy 对接

- 从 shared 导入 `AgentRole`、`DemandDifficulty`、`SettingsPatch`、`SettingsSnapshot` 等类型。角色与估算纯函数分别位于 `agentRoles.ts`、`tokens.ts`。新增 `agents.setRoles(id, roles)`、`app.exportDiagnostics()`，扩展 `settings.update(patch)`、`demands.create(input)`。
- 新错误码 `demand.roleMissing` 映射 `errors.demand.roleMissing`，参数 `{ role: 'decide' | 'execute' | 'verify' }`。阶段内失败读 `failureCode` 与 `failureDetail` 中的角色值，用 `agents.role.*` 翻译。不存在新后端错误码 `demand.noExecutor`。导出取消为 `{ ok: true, data: null }`，失败为 `unknown`。
- 主进程使用 `notification.success.title/body`、`notification.failed.title/body`、`notification.awaiting.title/body`，正文占位符为 `{{title}}`。协议新增 `providers.protocol.openaiResponses`，移除 Azure 协议及预设。其余界面文案按契约 §3.4，由 CodeBuddy 维护。

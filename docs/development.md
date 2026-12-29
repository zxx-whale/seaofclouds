# 开发指南

## 环境要求

- Node.js 20 及以上
- pnpm

项目通过 `.npmrc` 使用 npmmirror 镜像，依赖 store 与缓存固定在项目内（`.pnpm-store`、`.pnpm-home`），不写入全局目录。

## 安装与启动

```bash
pnpm install
pnpm dev
```

## 脚本

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动 Electron 开发模式（electron-vite） |
| `pnpm typecheck` | 校验主进程（`tsconfig.node.json`）与渲染层（`tsconfig.web.json`）类型 |
| `pnpm test` | 运行 Vitest 单元测试（`tests/unit`） |
| `pnpm check:i18n` | 校验中英文文案 key 完整性、占位符一致性与未使用 key |
| `pnpm exec electron-vite build` | 仅构建到 `out/` |
| `pnpm smoke` | 冒烟测试：隔离数据目录启动应用，校验窗口、托盘、数据库、`app.json`、`window.api` 与设置快照 |
| `pnpm build` | 构建并调用 electron-builder 打包到 `release/` |
| `pnpm release` | 构建、打包并上传到 GitHub Releases（草稿） |

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `SOF_DATA_DIR` | 覆盖应用数据目录（默认 `app.getPath('userData')/data`），开发与测试使用 |
| `SOF_FAKE_AGENT` | 设为 `1` 时用 `tests/fake-agent` 替代真实 CLI Agent |
| `SOF_PERMISSION_HOOK` | 权限审批 hook 脚本路径（测试使用） |
| `SOF_WORKBUDDY_PATH` | 指定 WorkBuddy 可执行文件路径（用于检测） |
| `CSC_LINK` / `CSC_KEY_PASSWORD` | Windows 代码签名证书与密码，仅打包时通过环境变量提供 |

## 调试

- 主进程日志输出到终端，渲染层可在 `pnpm dev` 窗口中打开 DevTools。
- 界面级问题可用 CDP 连接 Electron 渲染进程做端到端验证；`pnpm smoke` 打印 `[smoke] window=1 tray=1 db=1 appJson=1 api=1 settings=1` 表示主流程正常。
- 单元测试使用临时目录与内存/临时 SQLite，不影响真实数据；测试夹具位于 `tests/fake-agent`。

## 国际化

- 文案键集中于 `src/shared/i18n/locales/zh-CN.json` 与 `en-US.json`，扁平 key、占位符 `{{name}}`。
- 新增文案必须同时补齐中英文，并运行 `pnpm check:i18n`。

## 打包与发布

```bash
pnpm build     # 仅本地打包到 release/
pnpm release   # 构建 + 打包 + 上传草稿 Release（需要 GH_TOKEN）
```

- 使用 `electron-builder.yml`：Windows NSIS 安装包，多语言安装器（简体中文 / 英文），输出目录 `release/`，产物命名 `seaofclouds-<version>-x64-setup.exe`。
- 权限审批脚本 `resources/hooks/permission-bridge.mjs` 通过 `extraResources` 复制到安装目录（打包后位于 `resourcesPath/hooks`）。
- 分发渠道：GitHub Releases（`publish: { provider: github, owner: zxx-whale, repo: seaofclouds, releaseType: draft }`）。仓库需为公开仓库，否则匿名客户端无法下载更新。electron-builder 会自动生成并上传 `latest.yml` 与 `.blockmap`。
- 发布前准备环境变量：

  ```powershell
  $env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
  $env:GH_TOKEN = "<GitHub PAT，含 repo 权限>"
  ```

  首次打包会下载 NSIS / winCodeSign 资源到 `%LOCALAPPDATA%\electron-builder\Cache`。产物先跑 `release/win-unpacked/seaofclouds.exe` 验活，再装 NSIS 安装包。
- 发布步骤：改 `package.json` 版本号及关于弹窗（`AboutDialog`）使用的 `settings.about.change.*` 更新文案 → `pnpm check:i18n` → `pnpm typecheck` → `pnpm test` → `pnpm exec electron-vite build` → `pnpm smoke` → `pnpm release` → 在 GitHub 核对 Release 资产（exe / `latest.yml` / `*.blockmap`）并手动 Publish 草稿。
- 代码签名：默认 `forceCodeSigning: false`，暂未签名，安装时会触发 SmartScreen 提示；发布时通过 `CSC_LINK` / `CSC_KEY_PASSWORD` 注入证书即可补齐。
- 自动更新：打包时依据 `publish` 生成 `app-update.yml`；应用内「设置 → 版本更新」的 `updates.feedUrl` 非空时会覆盖为自定义 generic 源（可用于镜像）。更新流程为检查 → 用户确认下载 → 进度 → 下载完成后由用户确认安装。
- 开发环境（未打包）不执行自动更新检查，状态显示为 `disabled/dev`。


## 0.3.0 知识库开发核对

`src/main/ipc/knowledge.ts` 校验 13 个通道的参数，`knowledgeService.ts` 遍历目录并在同一事务内更新索引。纯文本切分与增量比较位于 `kbScan.ts`。在 Electron 就绪前注册 `sof-kb` 协议，就绪后将 `kbProtocol.ts` 绑定到与 IPC 共用的知识库服务。变更接口时同步 `src/shared` 和 `src/preload`，渲染端的 `api.d.ts` 直接转出 preload 声明。迁移 008 的 SQL 文件和 `migrationSql.ts` 中的 `m10KbV2Sql` 必须逐字一致。

```bash
pnpm exec vitest run tests/unit/m10-logic.test.ts tests/unit/m10-scan.test.ts tests/unit/m10-view.test.ts
pnpm check:i18n && pnpm typecheck && pnpm test
```

单测使用 Node 的 `node:sqlite`、临时 Markdown 目录和 Electron 替身，覆盖迁移、事务回滚、行号、查询排序、协议越界和窗口事件隔离。手工验证时同时设置 `SOF_DATA_DIR` 和 Electron 的 `--user-data-dir`，分别隔离数据库与内置知识库。添加测试目录后重新索引，检查重复扫描、文件消失和同名恢复。将文档放入内置目录后点击「刷新」，确认列表出现新文档。

构建后运行 `pnpm smoke` 检查实际 preload 与设置 IPC。另从同一条搜索命中连续打开两个窗口，核对 H2 定位、本地图片与目录，分别用 `Ctrl+F`、回车和 `Shift+Enter` 验证查找计数与跳转。关闭阅读窗口后主窗口应继续可用。移除外部源只清理索引，原文件应保持不变。

## 0.2.1 开发核对

本版不新增安装依赖。四套配色选 1，默认雾青，币种仅 ￥ / $ 二选一且不换算。侧栏宽度为 200–320px，默认 240px，折叠后 56px。顶栏包含「应用 / 编辑 / 关于」。

侧栏无分组，按「需求 / 项目 / Agent / 缓存」顺序平铺 4 项，不显示设置或自动化入口。设置的菜单入口为顶栏「应用 → 设置」。需求页包含「需求 / 自动化」两个 tab，需求表单下方显示历史需求列表。设置页的「配色」行通过右箭头进入独立子页，子页中显示四套配色卡并提供返回按钮，与网络子页的进入方式一致。项目配置字段标签为「Agent」，README 预填保留并静默进行。

共享契约与主进程改动可先独立测试。配色测试读取实际 CSS，需待四套深浅令牌落盘后执行，不能把旧 CSS 下的失败视为已通过。

```bash
pnpm exec vitest run tests/unit/m4-logic.test.ts tests/unit/m9-settings.test.ts tests/unit/m9-appearance.test.ts tests/unit/m9-readme.test.ts tests/unit/m9-balance.test.ts
pnpm exec vitest run tests/unit/m9-palette.test.ts
```

`pnpm smoke` 会额外检查默认雾青深色的 DOM 配色、画布颜色与原生窗口背景一致，以及币种、通知、侧栏默认值。它的单行输出格式保持不变。单测使用替身网络响应，真实中转站接口支持程度和界面交互需另行验收。

余额与近 7 天用量支持 OpenAI 兼容 billing 和 Sub2API `GET /v1/usage`，按提供商 URL 同源派生并自动尝试回退。余额仅在 billing 返回无效响应时回退，每日用量在 billing 全部候选失败后回退。Sub2API 的实际扣费优先采用 `actual_cost`，每日缺失日期补 0，不执行 billing 的美分换算。请求仍统一使用 Bearer、8 秒超时、64KB 上限和禁止重定向。`m9-balance.test.ts` 使用模拟响应验证 HTML 200 回退、日期补全、非法值及脱敏，既有 billing 成功路径的七次并发和两组十四次候选请求断言保持不变。

本轮提供的接口验收记录已确认 hualong 支持该 Sub2API 接口。这里的单元测试使用模拟响应，真实站点与界面联调仍由集成验收确认。

0.2.1 安装包命名示例为 `seaofclouds-0.2.1-x64-setup.exe`。本轮开发与自检不运行打包或发布命令。

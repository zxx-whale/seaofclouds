# 架构说明

## 进程边界

- **主进程（`src/main`）**：窗口与托盘、单实例锁、IPC 处理、SQLite（`better-sqlite3`）迁移、设置读写、Agent 进程调度、权限审批、定时任务、缓存与备份。
- **预加载（`src/preload`）**：通过 `contextBridge` 暴露 `window.api`，只转发白名单 IPC 通道，并附带 TypeScript 声明。
- **渲染层（`src/renderer`）** 使用 React 单页应用，Zustand 按域管理状态。侧栏平铺「需求 / 项目 / Agent / 知识库 / 缓存」5 项，无分组。需求页包含「需求 / 自动化」两个 tab，历史需求列表位于需求表单下方，自动化 tab 复用 AutomationPage。另有设置与引导页。
- **共享层（`src/shared`）**：主进程与渲染层共用的 DTO 类型、Zod 校验 schema、i18n 文案与工具函数。

窗口开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，渲染层只能通过 `window.api` 访问主进程能力。

## 主进程模块

| 模块 | 说明 |
| --- | --- |
| `db/` | 数据库连接与按版本顺序执行的迁移 SQL（`migrationSql.ts` 内嵌 + `migrations/*.sql`） |
| `ipc/` | 各域 IPC 通道：`app`、`settings`、`projects`、`agents`、`providers`、`demands`、`automation`、`permissions`、`usage`、`network`、`updates` |
| `services/agentAdapters/` | 本地 CLI Agent 适配：Claude Code、Codex、OpenCode、DSH、Hermes、WorkBuddy；`demandCli.ts` 统一子进程调用与输出解析 |
| `services/agentRegistry.ts` | Agent 检测、能力标记、默认 Agent 与连通性测试 |
| `services/demandMachine.ts`、`demandRunner.ts`、`demandService.ts` | 需求状态机、执行与校验调用、日志、diff、回滚 |
| `services/permissionBroker.ts` | 执行阶段权限审批：本地 HTTP 服务 + 一次性 token + hook 脚本 |
| `services/automation/` | 定时任务调度（`croner`）、流程模板与运行、人工确认、失败续跑、错过补跑 |
| `services/cacheService.ts`、`cachePaths.ts` | 缓存四类统计/清理/自动清理/目录迁移 |
| `services/backupService.ts` | 配置与数据表导出/导入（gzip JSON） |
| `services/providerService.ts`、`secretService.ts`、`balanceService.ts`、`usageService.ts` | 模型提供商、密钥加密存储、用量与余额 |
| `services/settingsService.ts` | 应用配置 `config/app.json` 读写与默认值合并 |
| `services/updater.ts`、`proxyService.ts`、`httpClient.ts` | 自动更新状态机、代理设置、统一请求封装 |
| `services/diagnostics.ts` | 导出脱敏诊断信息 |
| `services/knowledgeService.ts`、`kbScan.ts`、`kbProtocol.ts` | 本地目录与文档索引、Markdown 词条切分、阅读窗口图片协议 |
| `services/i18nService.ts`、`notificationService.ts`、`gitService.ts` 等 | 语言、通知、Git 基线等辅助能力 |

## 目录与数据文件

应用数据由 `getDataDir()` 定位，默认在 `%APPDATA%/seaofclouds/data`。内置知识库单独位于 `<userData>/knowledge`，首次启动时创建并登记。

```text
data/
├─ seaofclouds.db        # SQLite 主库
├─ config/app.json       # 应用设置
├─ config/models.json    # 模型单价
└─ cache/                # 缓存根目录（可在设置中迁移）
   ├─ logs/              # 需求与自动化执行日志、流程步骤日志
   ├─ sessions/          # Agent 临时 hook/输出文件
   ├─ responses/         # 原始响应
   └─ artifacts/         # 产出文件
```

## 数据库表

- 基础数据：`projects`、`agents`、`providers`、`provider_secrets`
- 需求流程：`demands`、`plans`、`attempts`、`acceptance_reports`、`file_changes`、`permission_requests`、`demand_attachments`
- 用量：`usage_records`
- 自动化：`scheduled_jobs`、`job_runs`、`flow_templates`、`flow_runs`、`flow_step_runs`
- 知识库的 `kb_sources` 保存来源真实路径、启用状态、扫描状态和计数。`kb_docs` 记录相对路径、标题、文件元数据、正文 SHA-256 和缺失状态。`kb_sections` 按文档和序号唯一，保存标题、起止行和可检索正文。文档和词条通过外键关联，移除源时级联清理索引。

迁移脚本按版本顺序执行，启动时自动应用到最新版本。

## 需求状态机

`PENDING` → `PLAN_REVIEW` → `RUNNING` → `AWAITING_ACCEPTANCE` → `SUCCESS`

其他分支状态：`FAILED`、`ABORTED`。执行阶段记录 `attempts`（EXECUTE / VERIFY），每次尝试保存日志路径、diff 路径、Git 基线与 token 用量；回滚基于执行前的 Git 基线。

## 自动更新状态机

`idle` → `checking` → `available` → `downloading` → `downloaded`（用户确认后安装）；异常进入 `error`；开发环境、未配置更新源或更新源非法时显示 `disabled`。

发布渠道为 GitHub Releases：打包时 electron-builder 依据 `publish` 生成 `app-update.yml`，由 `electron-updater` 自动读取；设置中的 `updates.feedUrl` 非空时覆盖为自定义 generic 源。

## 数据流（简化）

```text
渲染层 → preload(window.api) → IPC handler → Service → SQLite / 文件
                                              ↓
                                  子进程 CLI Agent（cwd=项目路径）
                                              ↓
                               hook → PermissionBroker → 人工审批
```


## 0.3.0 知识库接口

迁移 008 丢弃未发布的 v1 索引及旧知识源，保留 007 创建的 `provider_secrets` 双外键。旧知识源密文随外键级联清除，模型提供商密文保留。升级不移动、改写或删除 Markdown 文件。若曾使用 v1 测试版，需要重新添加原目录。

| 预加载入口 | 通道与行为 |
| --- | --- |
| `window.api.knowledge.sources` | `kb:sources:{list,add,update,remove,scan}` 管理目录。列出知识源时同步已启用的内置目录，外部目录按需重新索引。 |
| `knowledge.docs.list`、`knowledge.search` | `kb:docs:list` 分页列文档。`kb:search` 用字面量 LIKE 匹配词条标题和正文，标题优先，返回总数和最多 200 条命中。 |
| `knowledge.getDoc`、`knowledge.openReader` | `kb:doc:get` 按文档 ID 读取归一化全文和目录。`kb:doc:openReader` 每次打开独立的 920×780 阅读窗口，可携带词条 ID。 |
| `knowledge.openDir`、`knowledge.openLink` | `kb:knowledge:openDir` 只打开知识源根目录，省略 ID 时打开内置目录。`kb:link:open` 只把 HTTP(S) 外链交给系统浏览器。 |
| `knowledge.find`、`knowledge.findStop` | `kb:find` 与 `kb:find:stop` 在调用窗口执行原生查找和停止查找。 |
| `knowledge.onUpdated`、`knowledge.onFind` | `kb.updated` 通知源或文档变化。`kb.find` 仅向发起查找的窗口回传命中总数和当前序号。两个订阅都返回取消函数。 |

扫描只收录不超过 2 MiB 的 `.md`，跳过 `.obsidian`、`.trash` 和符号链接。去除 BOM 并统一 CRLF 后计算 SHA-256。代码围栏外的行首 H2 开启新词条，H3 留在正文。引言以序号 0 参与检索，有 H2 时单独统计 H2 数，无 H2 的非空文档整篇计一条。事务统一更新文档、词条和来源计数，消失的文档标记 `missing=1` 和 `deleted_at`，同路径恢复后重建索引。

阅读窗口与主窗口共用隔离的 preload，路由为 `#/reader?doc=…&section=…`。图片按 `sof-kb://doc/<docId>/<rel>` 请求，先找文档同目录，再找源根目录。仅允许知识源内的 PNG、JPEG、WebP 和 GIF。非法请求返回 404。正文和图片都从磁盘读取，原文不会交给系统关联程序。

## 0.2.1 共享契约与接口

### 外观与顶栏

`appearance.palette` 支持 `mist-teal`、`pine-brass`、`terracotta`、`plum-orchid`，四套配色选 1，默认雾青。`src/shared/palette.ts` 提供窗口颜色、色卡颜色与名称键。`lib/appearance.ts` 把快照应用到 DOM 的 `data-palette`、`data-theme`、`data-sidebar`、字号和宽度，同时清除旧强调色属性。配色 CSS 由八个深浅块提供 17 个颜色令牌及 `--chart-1..6`，`m9-palette.test.ts` 核对它们与共享常量及对比度。

SettingsPage 通过 `main/network/palette` 三种视图组织设置。主视图外观卡片的「配色」行显示当前配色，点击右箭头进入配色子页，子页渲染 PalettePicker 并提供返回设置按钮，与网络子页的进入方式一致。

`appearance.sidebarWidth` 范围 200–320px、默认 240px，键盘步长 8px。`appearance.sidebarCollapsed` 控制收起，折叠宽度 56px。`window.ts` 通过 `PALETTE_WINDOW_COLORS` 同步原生窗口 `backgroundColor` 与 40px `titleBarOverlay`，设置广播与系统主题变更均触发重算。

顶栏 `TopMenuBar` 包含「应用 / 编辑 / 关于」，分别承载设置、编辑动作和关于弹窗/检查更新/退出。设置的菜单入口统一为「应用 → 设置」，侧栏不再提供设置入口。`app:edit` 只允许 `undo`、`redo`、`cut`、`copy`、`paste`、`delete`、`selectAll` 七个动作，并在发起请求的 `webContents` 上执行。`app:quit` 走现有退出清理流程。菜单通过 preload 访问能力。

### 设置兼容与通知

`notifications.enabled` 统一控制需求状态与流程确认通知。旧通知细项和旧 `appearance.accent` 在读取时被忽略，缺少配色补雾青，其它有效设置保留。更新按组深合并，非法配色更新会被拒绝。超时、缓存和需求提交快捷键字段继续保留，默认提交快捷键为 `Ctrl+Enter`。

`balance.currency` 仅为 `cny` 或 `usd`，默认 `cny`。渲染工具函数只切换 ￥ / $ 显示符号，同一数值不换算。

### 项目 README 与产物目录

`projects:readme` 调用 `ProjectService.readReadme(id)`，只从已登记项目根目录查找大小写不敏感的 README.md。拒绝目录、符号链接和越界文件，打开后核对文件标识，限制实际读取量为 256KB。`readmeParser` 以文本方式提取 frontmatter、首段描述及技术关键词，不执行内容。返回 `ok/missing/tooLarge/failed` 与简介和技术栈。

迁移 006 为 `demands` 增加 `output_dir`，默认空串。已有数据库升级前由 `migrateDatabase` 执行 `VACUUM INTO` 备份，包含已提交的 WAL 数据。旧需求空值读取为项目根目录，新建需求校验绝对路径、目录存在及可写性后保存。`DemandService`、`DemandRunner` 与中英文提示词传递产物目录，CLI 工作目录、变更收集和回滚范围仍为项目根目录，项目外产物不计入 diff 且不能由需求回滚恢复。

### 中转站用量

`balance:usage` 通过 `window.api.balance.usage(providerId, days?)` 暴露。主进程对自定义中转站支持 OpenAI 兼容 `/dashboard/billing/*` 与 Sub2API `GET /v1/usage`。候选根路径由提供商配置地址同源推导，不绑定域名。billing 近 7 日按本地日历逐日并发请求，usage 美分除以 100 得到 USD 数值。全部 billing 候选失败后尝试 Sub2API，成功后使用 `daily_usage` 中的 `actual_cost ?? cost`，按日期补缺日为 0，币种取有效 `unit` 或默认 USD。回退失败时保留 billing 原有状态。

余额查询继续优先使用 billing 的订阅总额与用量计算结果，仅在最终错误为无效响应时尝试 Sub2API。`remaining ?? balance` 作为余额，累计用量优先取 `usage.total.actual_cost`，否则累计每日实际扣费，缺少有效统计则取 0。Sub2API 金额直接采用接口数值，只有 billing 用量执行美分换算。已知厂商的固定余额接口不受影响，不新增 IPC。

请求使用 `appFetch` 复用代理，8 秒超时、禁止重定向、64KB 响应上限。Bearer 密钥只在主进程读取，错误仅返回固定短信息或 HTTP 状态码，不返回响应正文或异常原文。失败不影响其它提供商的余额结果。五分钟内存缓存与在途复用绑定提供商、地址、密钥和天数，刷新余额会清除用量缓存。数据不写入磁盘。

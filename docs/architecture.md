# 架构说明

## 进程边界

- **主进程（`src/main`）**：窗口与托盘、单实例锁、IPC 处理、SQLite（`better-sqlite3`）迁移、设置读写、Agent 进程调度、权限审批、定时任务、缓存与备份。
- **预加载（`src/preload`）**：通过 `contextBridge` 暴露 `window.api`，只转发白名单 IPC 通道，并附带 TypeScript 声明。
- **渲染层（`src/renderer`）**：React 单页应用，Zustand 按域管理状态，页面包括工作流、需求、项目、Agent、自动化、缓存、设置与引导页。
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
| `services/i18nService.ts`、`notificationService.ts`、`gitService.ts` 等 | 语言、通知、Git 基线等辅助能力 |

## 目录与数据文件

应用数据位于 `getDataDir()` → 默认 `%APPDATA%/seaofclouds/data`：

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

迁移脚本按版本顺序执行，启动时自动应用到最新版本。

## 需求状态机

`PENDING` → `PLAN_REVIEW` → `RUNNING` → `AWAITING_ACCEPTANCE` → `SUCCESS`

其他分支状态：`FAILED`、`ABORTED`。执行阶段记录 `attempts`（EXECUTE / VERIFY），每次尝试保存日志路径、diff 路径、Git 基线与 token 用量；回滚基于执行前的 Git 基线。

## 自动更新状态机

`idle` → `checking` → `available` → `downloading` → `downloaded`（用户确认后安装）；异常进入 `error`；开发环境、未配置更新源或更新源非法时显示 `disabled`。

## 数据流（简化）

```text
渲染层 → preload(window.api) → IPC handler → Service → SQLite / 文件
                                              ↓
                                  子进程 CLI Agent（cwd=项目路径）
                                              ↓
                               hook → PermissionBroker → 人工审批
```

# 云海（seaofclouds）

云海是一个本地优先的 Electron 桌面工作台，把 Claude Code、Codex、OpenCode、DSH、Hermes、WorkBuddy 等本地 CLI Agent 接入统一的工作流：提交需求 → 生成并确认方案 → 自动执行 → 验收与回滚，全程日志、文件变更与权限审批均可追溯。

## 功能特性

- **项目管理**：登记本地项目路径、技术栈与默认 Agent，按项目下发需求。
- **需求工作流**：填写需求并提交，Agent 产出实施方案，人工确认后执行；支持实时日志、文件变更 diff、验收报告、失败重试与一键回滚。
- **本地 Agent 接入**：检测并测试本机已安装的 CLI Agent，统一适配器封装调用与权限审批桥接。
- **模型提供商与用量**：配置模型提供商（密钥本地加密存储），管理模型单价、用量统计与余额查询。
- **自动化**：五段 Cron 定时任务与多步骤流程模板（人工确认节点、失败续跑、错过补跑/跳过、全局暂停）。
- **缓存管理**：按日志 / 会话 / 响应 / 产物四类统计与清理，支持自动清理与目录迁移。
- **配置备份**：一键导出、导入配置。
- **设置与国际化**：中 / 英双语界面、主题与字号、快捷键、网络代理、自动更新、开机自启与托盘常驻。

## 技术栈

| 领域 | 选型 |
| --- | --- |
| 桌面壳 | Electron + electron-vite + electron-builder（Windows NSIS） |
| 前端 | React 19 + TypeScript（strict）+ React Router（hash）+ Zustand |
| 样式与组件 | Tailwind CSS 4 + Radix UI 原语 + lucide-react |
| 图表与动效 | Recharts + GSAP |
| 主进程 | Node.js、better-sqlite3、croner、electron-updater、Zod、`net.fetch` |
| 测试 | Vitest 单元测试 + Electron 冒烟脚本 |

## 目录结构

```text
.
├─ src/
│  ├─ main/          # 主进程：窗口/托盘、IPC、SQLite 迁移、Agent 适配、调度与服务
│  ├─ preload/       # contextBridge 暴露的 window.api 及类型声明
│  ├─ renderer/      # React 渲染层：页面、组件、store、i18n
│  └─ shared/        # 进程共享的类型、Zod schema、i18n 文案与工具
├─ tests/            # Vitest 单元测试与 fake-agent 夹具
├─ scripts/          # 冒烟测试、i18n 校验、伪语言生成
├─ resources/hooks/  # 随安装包分发的权限审批桥接脚本
├─ assets/           # 应用图标等静态资源
├─ docs/             # 项目文档
├─ electron.vite.config.ts
└─ electron-builder.yml
```

## 快速开始

环境要求：Node.js（建议 20+）、pnpm。

```bash
pnpm install
pnpm dev
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [开发指南](docs/development.md) | 环境搭建、脚本、环境变量、调试、冒烟测试与打包发布 |
| [架构说明](docs/architecture.md) | 进程边界、模块划分、需求状态机、数据模型与 IPC |
| [贡献与开发规则](CONTRIBUTING.md) | 分支与提交规范、代码规范、测试要求、评审清单 |
| [依赖说明](docs/dependencies.md) | 运行时与开发依赖清单、用途及升级注意 |
| [安全说明](docs/security.md) | 密钥存储、权限审批、进程隔离、网络与更新安全 |
| [隐私说明](docs/privacy.md) | 数据存储位置、网络访问范围、日志内容与数据清理 |

## 许可证

本项目采用 [MIT License](LICENSE) 开源。

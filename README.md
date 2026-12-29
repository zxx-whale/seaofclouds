# 云海（seaofclouds）

云海是一个本地优先的 Electron 桌面工作台，把 Claude Code、Codex、OpenCode、DSH、Hermes、WorkBuddy 等本地 CLI Agent 接入统一的工作流：提交需求 → 生成并确认方案 → 自动执行 → 验收与回滚，全程日志、文件变更与权限审批均可追溯。

## 功能特性

- **知识库支持词条检索和内置阅读窗口**。添加本地目录后点击「重新索引」，或把 Markdown 文件放入内置目录 `<userData>/knowledge` 后点击「刷新」。按二级标题切分词条，搜索标题和正文，点击命中即可在独立窗口定位原文。支持多开、目录导航、本地图片和 `Ctrl+F` 查找。文档只读，移除知识源会保留原文件。
- **项目管理**支持登记本地项目路径、技术栈与 Agent，按项目下发需求。配置弹窗可从本机 README.md 静默预填空白的项目简介与技术栈，填写后可继续修改。
- **需求工作流**页面包含「需求 / 自动化」两个 tab，「需求」tab 的表单下方显示历史需求。支持填写需求并提交，Agent 产出实施方案，人工确认后执行，支持实时日志、文件变更 diff、验收报告、失败重试与一键回滚。产物目录默认项目根目录，可选择其它已存在且可写的绝对目录。
- **本地 Agent 接入**：检测并测试本机已安装的 CLI Agent，统一适配器封装调用与权限审批桥接。
- **模型提供商与用量**支持配置模型提供商（密钥本地加密存储），管理模型单价、用量统计与余额查询。自定义中转站支持 OpenAI 兼容 billing 与 Sub2API `GET /v1/usage`，按提供商 URL 自动尝试回退，查询余额与近 7 天用量，优先采用实际扣费统计，不支持的接口会降级显示。币种仅在 ￥ / $ 两个显示符号中选择，数值不作汇率换算。
- **自动化**：五段 Cron 定时任务与多步骤流程模板（人工确认节点、失败续跑、错过补跑/跳过、全局暂停）。
- **缓存管理**按日志 / 会话 / 响应 / 产物四类统计与清理，支持自动清理与目录迁移，缓存设置整合至缓存页。
- **配置备份**：一键导出、导入配置。
- **设置与国际化**提供中 / 英双语界面，主题支持深色 / 浅色 / 跟随系统。在设置页点击「配色」行右箭头进入配色子页，与网络设置的进入方式一致，可在雾青（默认）、松墨、陶橘、梅紫 4 套中选 1。保留字号、网络代理、自动更新、开机自启与托盘常驻，通知使用统一总开关。
- **窗口导航**侧栏按顺序平铺「需求 / 项目 / Agent / 知识库 / 缓存」5 项。支持侧栏 200–320px 调宽，默认 240px、键盘步长 8px，折叠后宽 56px。设置通过顶栏「应用 → 设置」进入。顶栏提供「应用 / 编辑 / 关于」菜单，包含七种标准编辑动作、关于弹窗、检查更新与退出。
- **快捷跳转**：在任意页面按 `Ctrl/Cmd+K` 打开快速跳转面板，键盘即可切换页面。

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

## 下载安装

Windows 安装包发布在 [GitHub Releases](https://github.com/zxx-whale/seaofclouds/releases)，文件名形如 `seaofclouds-0.2.1-x64-setup.exe`。

- 安装包当前未做代码签名。首次运行若出现「Windows 已保护你的电脑」，请点「更多信息」→「仍要运行」。
- 卸载时默认保留 `%APPDATA%\seaofclouds` 下的数据库与配置，重装不会丢失需求记录；如需彻底清理请手动删除该目录。
- 已安装版本可在「关于 → 关于 seaofclouds」查看版本，在「关于 → 检查更新…」或「设置 → 版本更新」检查更新。
- 上述 0.2.1 安装包名为命名示例，实际可下载版本以 Releases 中的资产为准。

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

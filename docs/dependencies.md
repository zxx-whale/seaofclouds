# 依赖说明

版本以 `package.json` 为准（安装时锁定于 `pnpm-lock.yaml`）。

## 运行时依赖

| 依赖 | 声明版本 | 用途 |
| --- | --- | --- |
| `electron` | ^36.4.0 | 桌面壳与主进程运行时 |
| `better-sqlite3` | ^11.10.0 | 本地 SQLite 数据库（原生模块，`asarUnpack` 解包） |
| `electron-updater` | 6.8.11（精确） | 自动更新状态机与下载 |
| `croner` | ^11.2.0 | 定时任务 Cron 表达式解析与触发 |
| `zod` | ^3.25.76 | 配置、IPC 输入与外部数据校验 |
| `react` / `react-dom` | ^19.1.0 | 渲染层框架 |
| `react-router-dom` | ^7.6.2 | 渲染层 hash 路由 |
| `zustand` | ^5.0.5 | 按域状态管理 |
| `@radix-ui/react-dialog` / `-switch` / `-toast` | ^1.1.6 / ^1.2.3 / ^1.2.6 | 可访问的对话框、开关、提示原语 |
| `lucide-react` | ^0.511.0 | 图标 |
| `recharts` | 3.11.3（精确） | 用量图表 |
| `gsap` | 3.15.1（精确） | 动效与 SVG 绘制 |

## 开发依赖

| 依赖 | 声明版本 | 用途 |
| --- | --- | --- |
| `electron-vite`、`@vitejs/plugin-react` | ^4.0.0 / ^4.4.1 | 构建与开发服务器 |
| `electron-builder` | ^26.0.12 | Windows NSIS 安装包与发布配置 |
| `typescript` | ^5.8.3 | 类型检查 |
| `vitest` | ^3.1.3 | 单元测试 |
| `tailwindcss`、`@tailwindcss/vite` | ^4.1.7 | 样式系统 |
| `@types/node`、`@types/react`、`@types/react-dom`、`@types/better-sqlite3` | 对应版本 | 类型声明 |

## 依赖约定

- 0.3.0 知识库未新增依赖。目录扫描与增量索引使用 Node.js 文件系统、`crypto` 和现有 `better-sqlite3`。Zod 校验 IPC 入参，Electron 自带的 `BrowserWindow`、`protocol` 和 `webContents.findInPage` 分别提供阅读窗口、本地图片和页内查找。
- 安装源与 Electron 二进制镜像在 `.npmrc` 中指向 npmmirror；依赖 store 固定在项目内 `.pnpm-store`。
- `electron-updater`、`recharts`、`gsap` 使用精确版本，避免行为随补丁变化。
- `better-sqlite3` 为原生模块，`electron-builder.yml` 通过 `asarUnpack` 保留其可加载性；Electron 主进程版本需与构建时一致。
- 升级 Electron、better-sqlite3、electron-updater 后需重新执行 `pnpm typecheck`、`pnpm test`、`pnpm smoke` 与打包验证。
- 新增依赖前先确认现有依赖或标准库能否满足；引入后同步更新本文档与 `pnpm-lock.yaml`。

# 贡献与开发规则

## 基本要求

- 改动前先阅读相关代码与本目录文档，遵循现有分层（`main` / `preload` / `renderer` / `shared`），不跨层调用、不在渲染层直接访问 Node API。
- 不引入与新需求无关的依赖、抽象或重构；能用现有模块解决的不新增封装。
- 主进程与渲染层共享的数据结构放在 `src/shared`，并使用 Zod 做边界校验。
- 涉及界面的改动必须同时准备中英文文案（`zh-CN.json`、`en-US.json`），不得在代码里硬编码中文。

## 代码规范

- TypeScript strict；避免 `any`，外部输入先经 Zod 解析。
- 渲染层组件集中在 `src/renderer/src/components`，页面按域放在 `src/renderer/src/pages/<域>`，样式通过 Tailwind 与设计 token 实现。
- 样式、文案、图标优先复用现有组件与 token，不新增孤立样式。
- 异常统一通过 `ApiResult` 返回错误码，界面按错误码查 i18n 文案。
- 日志与错误信息必须经过 `redact()` 脱敏，禁止输出密钥、token、请求头。

## 提交规范

- 提交信息采用 Conventional Commits：`feat(scope): ...`、`fix(scope): ...`、`refactor`、`docs`、`chore`、`test`。
- 一个提交只做一件事；文档、配置与代码改动尽量分开提交。
- 不提交 `node_modules`、`out`、`release`、`.cache`、`.data`、`.smoke-data`、`.pnpm-store`、本地证书或任何密钥（见 `.gitignore`）。

## 分支与合并

- `master` 为稳定分支，始终保持可构建、测试通过。
- 功能或修复在独立分支开发，合并前通过下方检查清单。

## 必过检查

```bash
pnpm typecheck
pnpm test
pnpm check:i18n
pnpm exec electron-vite build
pnpm smoke
```

涉及数据库结构时需新增迁移脚本并补充单元测试；涉及 IPC 时同步更新 `src/preload/api.d.ts` 与 `src/preload/index.ts`。

## 评审清单

- 是否符合现有架构与命名；是否有未使用的代码、文案或配置。
- 是否新增网络请求、文件写入或子进程调用；是否已校验路径、限制权限并脱敏。
- 错误路径是否有用户可读的错误提示与对应 i18n 文案。
- 新逻辑是否配有单元测试（分支、边界、失败路径）。
- `README.md` 或 `docs/` 是否需要同步更新。

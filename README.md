# seaofclouds

云海是一个本地优先的 Electron Agent 工作台。M1 提供工程骨架、设置 IPC、SQLite 迁移、托盘常驻和基础配置。

## 开发

```bash
pnpm install
pnpm dev
```

## 校验

```bash
pnpm typecheck
pnpm test
pnpm check:i18n
pnpm build
pnpm smoke
```

开发时可以设置 `SOF_DATA_DIR` 指向临时目录，冒烟脚本会自动使用隔离数据目录。

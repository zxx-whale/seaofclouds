# M7a Codex 实施报告

日期：2026-12-25

## 实施内容

- 增加缓存设置、统计结果、清理结果、目录迁移结果、备份摘要类型，以及设置 schema 默认值和 IPC 通道。
- 新增 `cachePaths.ts`、`cacheService.ts`。实现四类缓存扫描、按类清理、目录迁移、跨卷复制回退、旧日志迁移和自动清理。遍历与删除按 `lstat` 判断，不递归进入符号链接。
- 主进程启动时准备缓存目录并迁移默认目录下的旧日志，启动自动清理，并设置 24 小时 `unref` 定时器。smoke 模式跳过定时器。
- 需求日志、自动化日志、执行 hook 临时配置和 Codex 文档输出路径改为缓存目录下的 `logs`/`sessions`。运行时读取当前缓存目录。
- 新增 `BackupService` 和 M7 IPC。备份使用内置 gzip，限制压缩输入 20 MiB、解压输出 100 MiB，只导出契约列出的业务表和提供商，不导出 `provider_secrets`、agents、运行日志及权限记录。导入先校验 envelope、设置和单价，再在一个 SQLite 事务中写业务表与提供商。
- preload 暴露 `cache.scan/clean/setDir` 和 `backup.export/import`。
- 新增 `tests/unit/m7a-logic.test.ts`，覆盖缓存统计、分类清理、目录迁移、跨卷回退、旧日志迁移、符号链接隔离、自动清理、备份往返、密钥排除、gzip/大小/schema 拒绝、事务回滚及设置 schema。更新 M5 日志路径断言。

## 校验情况

- `git diff --check` 已通过。
- 未运行 `pnpm typecheck`、`pnpm test` 或 Electron 构建。当前会话没有符合安全审计技能要求的隔离执行环境，该技能禁止在宿主工作区直接执行目标构建、测试和进程。上述命令仍需在具备隔离限制的环境中验证。

## 偏差与风险

- 契约提到同步修改 `renderer/src/lib/ipc.ts`，但该路径不在 Codex 独占可写范围内，因此 Codex 没有修改 renderer 文件。检查时工作树中已有对应并行改动，本报告未将其计为 Codex 交付。
- SQLite 写入使用单事务。配置 JSON 和 `models.json` 位于文件系统，无法与 SQLite 形成跨资源原子事务。若数据库提交后设置文件或单价文件写入失败，导入可能只完成部分资源，需进一步设计文件暂存与恢复流程。
- 目录迁移中遇到同名目标时保留源文件，迁移报告只累计实际移动成功的字节数。
- “ponytail full”在当前会话工具与可用技能目录中没有可识别入口，本次未能执行该项。

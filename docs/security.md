# 安全说明

## 密钥与凭据

- 模型提供商的 API Key 使用 Electron `safeStorage` 加密后以 base64 密文存入 `provider_secrets` 表；系统加密不可用时拒绝保存（`secret.unavailable`）。
- 界面仅显示掩码（`maskKey`）；导出诊断信息时只查询是否存在密钥（`hasKey`），不读取密文；导出备份时不包含 `provider_secrets`，并拒绝含密钥字段的备份内容。
- 日志与错误信息统一经过 `redact()` 脱敏（环境变量中的 key/token/secret、`sk-` 前缀、Bearer token、`api_key=` 等字段）。
- 本应用不保存 CLI Agent 自身的登录凭据；Agent 使用其本地配置与自身凭据运行。

## 子进程与权限审批

- CLI Agent 通过 `spawn` 作为子进程运行，`cwd` 为所选项目路径，标准输入传入需求文本；不经过 shell 拼接用户输入（Windows 批处理启动器通过环境变量传递参数）。
- 执行阶段挂载 `resources/hooks/permission-bridge.mjs`：主进程在 `127.0.0.1` 随机端口启动本地 HTTP 服务，使用随机一次性 Bearer token 校验；仅当主进程明确返回允许时才放行。
- 风险分级：`Read`、`Glob`、`Grep` 免审；删除操作、系统命令、覆盖已有文件、访问项目目录之外路径以及未知工具均需人工确认；超时未确认按拒绝处理。
- hook 连接异常、响应异常或未获批准一律返回拒绝（退出码 2），不会默认放行。
- 项目外路径按真实路径（`realpath`）判定，防止符号链接绕过。
- 安装包通过 `extraResources` 分发权限桥接脚本。

## 进程隔离

- 渲染窗口启用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- 渲染层只能调用 `preload` 暴露的 `window.api` 白名单方法，所有输入在主进程通过 Zod 校验。

## 文件与路径校验

- 缓存目录设置只接受绝对路径，拒绝符号链接及其父链，禁止新旧目录互相包含；清理时校验分类白名单与路径未越出缓存根。
- 备份导入限制压缩包 20 MB、解压后 100 MB，拒绝符号链接与非普通文件，校验备份格式与版本；导出文件权限设为 `0600`。
- 诊断导出文件权限为 `0600`。
- 数据库与配置文件位于当前用户的应用数据目录，权限随用户账户隔离。

## 网络

- 模型列表、连通性测试与余额查询走统一 `appFetch`：使用 Electron `net.fetch` 以复用会话代理；禁止跟随重定向（3xx 直接报错）。
- 余额查询仅对白名单内置端点（DeepSeek、Moonshot 等）或与提供商同源的已知接口发起。
- 自动更新源仅接受 `http` / `https`，且地址不得携带用户名密码、查询串或片段。
- 代理设置支持系统代理或自定义 HTTP/HTTPS 代理，主机与端口经严格校验。
- 除用户配置的模型提供商、更新源及本地 CLI Agent 自身发起的请求外，应用不向第三方上传数据。

## 代码签名与发布

- 证书不进入仓库，仅通过 `CSC_LINK` / `CSC_KEY_PASSWORD` 环境变量在打包时提供。
- `electron-builder.yml` 中 `forceCodeSigning: false`，正式发布前应配置签名；`publish.url` 当前为占位地址，发布前需替换为可信更新源。

## 已知限制

- 本地 CLI Agent 以当前操作系统用户权限运行，其具备等同于用户的文件访问能力；权限审批覆盖已接入的 PreToolUse 钩子，无法约束未经过该 hook 的任意行为，请只接入可信 Agent 并在受控项目中使用。
- 备份文件未加密，其中包含项目路径、需求文本与方案等内容，请妥善保管。
- 发现安全问题请通过仓库 Issue 私下联系维护者，不要在公开 Issue 中粘贴密钥或敏感数据。

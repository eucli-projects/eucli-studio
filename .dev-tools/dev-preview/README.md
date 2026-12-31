> 归属：[开发工具](../README.md)

# dev-preview：本地隔离预览启动器

为 `eucli-studio` 一键拉起零污染的本地隔离桌面预览实例：按需构建或复用开发包、按测试数据预设灌入隔离数据目录、自动分配空闲 WebView2 CDP 端口并探活就绪，退出时回收进程树与临时目录。

## 与 `eucli-box` 联调前置

如需启动可真实交互与对话测试的客户端预览（或通过 `scripts/dev-web-harness.mjs` 启动 Web UI），须先配套拉起隔离的 `eucli-box` 实例，再把获取到的地址与访问密钥通过 `--box-url` / `--box-key` 接入本视窗：

- **主动定位盒子仓库**：不要硬编码本机路径，也不要默认 `eucli-box` 与本仓在同级或固定相对路径；请先在当前工作区与本机环境中自行查找 `eucli-box` 源码仓，**找不到时直接停下来向用户报告**。
- **遵循盒子侧自身文档**：定位到 `eucli-box` 后，优先查阅其仓库根 `README.md` 与开发/预览工具文档，按盒子侧官方流程完成隔离启动、测试造数与假供应商接入（详规见 [docs/development.md](../../docs/development.md)）。

## 运行方式

```powershell
# 一键启动独立预览（默认 fresh-onboarding 预设）
node .dev-tools/dev-preview/run.mjs

# 携带已运行的 eucli-box 连接信息启动（默认切换为 connected-ready 预设）
node .dev-tools/dev-preview/run.mjs --box-url http://127.0.0.1:8765 --box-key <key>

# 通过仓根动作执行器触发
go -C .dev-tools run ./cmd/run-actions --root .. dev-preview
```

## 常用参数

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--preset <name>` | 测试数据预设：`connected-ready`、`fresh-onboarding`、`disconnected`、`stress-layout`、`none` | 有 `--box-url` 时为 `connected-ready`，否则 `fresh-onboarding` |
| `--box-url <url>` | `eucli-box` 服务地址（`http` / `https`，自动去除末尾 `/`） | 空 |
| `--box-key <key>` | `eucli-box` 访问密钥 | 空 |
| `--instance <id>` | 显式实例标识 | 自动生成 |
| `--data-dir <absPath>` | 显式隔离实例根目录（传入时退出不会删除） | 自动创建临时目录 |
| `--keep-data` | 退出时保留自动创建的临时目录 | `false` |
| `--port <0\|1024-65535>` | WebView2 CDP 端口（`0` 表示自动分配空闲回环端口） | `0` |
| `--no-build` | 跳过 `pnpm run build:app:dev`，复用已有开发包 | `false` |
| `--app-dir <absPath>` | 显式指定包含 `eucli-studio-app.exe` 与 `eucli-studio-backend.exe` 的目录 | 自动探测开发包 |
| `--headless` | 静默隐藏窗口启动（`--fw-launched --fw-action hide`） | `false` |
| `--ready-file <absPath>` | 原子写入 JSON 就绪状态到指定路径 | 空 |
| `--stop-on-stdin-eof` | 监听 stdin EOF 或 `stop` 行触发优雅退出 | `false` |

## 离线自测

```powershell
go -C .dev-tools run ./cmd/run-actions --root .. atom-test-app-plugins
```

<!-- edm-dep: .dev-tools/dev-preview/args.mjs @ 9e3c8e60b295 -->
<!-- edm-dep: .dev-tools/dev-preview/run.mjs @ 2f492f2ab37c -->

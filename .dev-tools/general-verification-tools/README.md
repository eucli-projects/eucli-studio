> 归属：[开发工具](../README.md)

# general-verification-tools：长期验证原子

本目录存放 `eucli-studio` 的长期验证工具，一个工具一个子目录。全部工具可独立直调，并由仓根 `eucli-run.json` 的薄封装按动作名自由叠层：底层原子只做一件事，上层封装只做串行编排，支持任意多层嵌套。所有真机实例验收统一建立在仓内零依赖底座 `.dev-tools/common/localinst/` 与原生 CDP 之上，在本地与 Windows 云端 CI 共享同一入口。

## 原子清单

| 原子 | 入口 | 职责 |
| --- | --- | --- |
| [`verify-static-lint`](verify-static-lint/README.md) | `node .dev-tools/general-verification-tools/verify-static-lint/run.mjs` | 三语言统一静态检查：`tsc --noEmit`、`eslint .`、Go `golangci-lint`、Rust `cargo clippy -- -D warnings`；`--rust-test` 复用同一零污染保护执行 Rust 单测 |
| [`verify-secret-scan`](verify-secret-scan/README.md) | `node .dev-tools/general-verification-tools/verify-secret-scan/run.mjs` | 静态密钥扫描：以仓根 `.gitleaks.toml`（继承上游默认规则集）扫描工作树、暂存区与全量历史，命中内容强制脱敏 |
| [`verify-doc-check`](verify-doc-check/README.md) | `node .dev-tools/general-verification-tools/verify-doc-check/run.mjs` | 静态文档体检：基于 `edm` 校验死链、野文档、根 `README.md` 一跳直达硬门禁（`depth-exceeded`）与全部 Git 依赖锚点 |
| [`verify-isolation`](verify-isolation/README.md) | `node .dev-tools/general-verification-tools/verify-isolation/run.mjs` | 完整隔离自检：同机双侧车与双桌面并发隔离、数据目录锁冲突、端口冲突、参数优先级（`CLI > Env > launch.local.json`）、哨兵零越界与停机清零 |
| [`verify-testdata`](verify-testdata/README.md) | `node .dev-tools/general-verification-tools/verify-testdata/run.mjs` | 测试数据真机验收：`localinst` 隔离会话 + 真实 Go 本地侧车 + 真实 WebSocket IPC，覆盖 `connected-ready` 预设、增量注入、冻结异常样本反证与 `clean` 安全回收 |
| [`verify-ui-light`](verify-ui-light/README.md) | `node .dev-tools/general-verification-tools/verify-ui-light/run.mjs` | 轻量档界面验收：隔离 Vite 开发服务器 + 真实 Go 本地侧车 + 无头 Chromium/Edge 原生 CDP，覆盖启动握手与配置落盘回环 |
| [`verify-ui-workspace`](verify-ui-workspace/README.md) | `node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs` | 主工作区全流程界面验收：连接 `eucli-mock-box` 验证迁移进度遮罩自动进入工作区、API/插件双模式供应商与供应商插件、角色导航、流式对话与刷新持久化 |
| [`verify-ui-property`](verify-ui-property/README.md) | `node .dev-tools/general-verification-tools/verify-ui-property/run.mjs` | 代码层 `fast-check` 属性测试与界面层确定性随机交互探索（原生 CDP），固定种子可复现 |
| [`verify-box-e2e`](verify-box-e2e/README.md) | `node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs` | 真实双端自动 E2E：真实 `eucli-box` + 模拟 OpenAI 上游 + 真实 `eucli-studio` 侧车与无头浏览器流式对话和持久化 |
| [`verify-desktop-silent`](verify-desktop-silent/README.md) | `node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs` | 完整静默实机档：真实 Tauri 桌面程序 + 真机 WebView2 原生 CDP + 退出后进程树/端口回收核验 |

## `eucli-run` 封装入口

底层原子统一由仓根 `eucli-run.json` 的 `atom-*` 动作声明，下列封装均通过 `node scripts/run-eucli-actions.mjs <动作名>` 直接驱动（与 GitHub Actions Windows 云端 CI 共享同一入口），也可通过 `eucli-run` 调用：

| 封装 | 串行动作 | 用途 |
| --- | --- | --- |
| `verify-static` | `atom-static-lint` → `atom-secret-scan` → `atom-doc-check` → `atom-version-check` | 静态检查、密钥扫描、文档一跳门禁与版本一致性（默认本机） |
| `verify-unit` | `atom-test-build` → `atom-test-unit` → `atom-test-go` → `atom-test-rust` → `atom-test-property` → `atom-test-testdata` → `atom-test-secret-scan` → `atom-test-doc-check` → `atom-test-localinst` → `atom-test-ci-route` → `atom-test-dev-preview` → `atom-test-ui-workspace` → `atom-test-box-e2e` | 全部单测（含测试数据、密钥扫描、文档体检、自隔离底座、`ci-route`、`dev-preview`、`eucli-mock-box`、`verify-ui-workspace` 与 `verify-box-e2e` 离线单测）与属性测试（默认本机） |
| `verify-ui-fast` | `atom-ui-light` → `atom-ui-workspace` → `atom-ui-property` | 轻量档连接窗口验收 + 主工作区全流程验收 + 界面随机交互探索 |
| `verify-instances` | `ci-route`（默认路由至云端 CI） | 默认接管/触发云端 CI 全量真机实例验收 |
| `verify-instances-local` | `atom-verify-isolation` → `atom-inst-testdata` → `verify-ui-fast` → `atom-desktop-silent` | 纯本机兜底与 Windows 云端 CI 实际执行的全套真实自隔离实例验收 |
| `verify-fast` | `verify-static` → `atom-test-property` → `atom-ui-light` | 快速闭环（内部嵌套调用 `verify-static`，默认本机） |
| `verify-all` | `ci-route`（默认路由至云端 CI） | 默认接管/触发云端 CI 整仓全量验收 |
| `verify-all-local` | `verify-static` → `verify-unit` → `verify-instances-local` | 纯本机兜底的整仓完整验收（静态 + 单测 + 真机实测） |

测试数据与自隔离相关动作：

- `atom-test-localinst`：`localinst` 隔离底座与 `verify-isolation` 辅助函数单测；
- `atom-verify-isolation`：完整多实例隔离自检；
- `atom-test-testdata`：`eucli-testdata` 单测与 `verify-testdata` 辅助断言单测；
- `atom-inst-testdata`：基于 `localinst` 隔离会话与真实本地侧车的测试数据端到端验收；
- `testdata-list`：列出生成器当前挂载的全部预设与主题。

密钥扫描与文档体检相关动作：

- `atom-secret-scan`：以仓根 `.gitleaks.toml` 依次执行 `dir`、`staged`、`git` 三种范围的静态密钥扫描（默认 `all`）；
- `atom-test-secret-scan`：密钥扫描原子的参数解析、三级定位与真实 `gitleaks` 负向反证单测；
- `atom-doc-check`：调用本机 `edm` 执行全仓严格文档体检与一跳直达硬门禁；
- `atom-test-doc-check`：文档体检原子的参数解析、三级定位与真实 `edm` 两跳/死链负向反证单测。

在仓库根运行封装：

```powershell
node scripts/run-eucli-actions.mjs --list
node scripts/run-eucli-actions.mjs verify-static
node scripts/run-eucli-actions.mjs verify-unit
node scripts/run-eucli-actions.mjs verify-instances       # 默认走云端 CI
node scripts/run-eucli-actions.mjs verify-instances-local # 纯本机兜底
eucli-run run eucli-studio verify-fast
```

封装统一由零依赖执行器 `scripts/run-eucli-actions.mjs` 按动作名串行编排，支持封装嵌套调用、循环引用拦截与失败退出码透传；`verify-static`、`verify-unit`、`package` 与 `verify-instances-local` 均已接入 `.github/workflows/ci.yml` 的 Windows 云端 CI，重型入口 `verify-all` 与 `verify-instances` 默认由 [`.dev-tools/ci-route`](../ci-route/README.md) 路由到云端执行。

<!-- edm-dep: eucli-run.json @ 67713f5fda5c -->

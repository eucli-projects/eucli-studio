> 归属：[开发工具](../README.md)

# general-verification-tools：应用级长期验证插件

本目录存放 `eucli-studio` 专属的应用级长期验证插件，一个工具一个子目录（通用 Go 静态/密钥/文档/元自检/底座隔离/造数/可复现构建/性能基准等基础原子位于 [`.dev-tools/cmd/`](../README.md)）。全部插件均可独立直调，并由仓根 `eucli-run.json` 经 [cmd/run-actions](../cmd/run-actions/README.md) 自由叠层编排。所有真机界面与桌面验收统一建立在仓内零依赖底座 `.dev-tools/common/node-cdp/` 与原生 CDP 之上，在本地与 Windows 云端 CI 共享同一入口。

## 插件清单

| 插件 | 入口 | 职责 |
| --- | --- | --- |
| [`verify-app-lint`](verify-app-lint/README.md) | `node .dev-tools/general-verification-tools/verify-app-lint/run.mjs` | 前端与 Rust 静态检查插槽：`tsc --noEmit`、严格类型感知 `eslint .`、Rust `cargo clippy --all-targets -- -D warnings`；`--rust-test` 复用同一零污染保护执行 Rust 单测 |
| [`verify-app-isolation`](verify-app-isolation/README.md) | `node .dev-tools/general-verification-tools/verify-app-isolation/run.mjs` | 真实侧车与桌面双开隔离自检：同机双侧车与双桌面并发隔离、数据目录锁冲突、端口冲突、参数优先级（`CLI > Env > launch.local.json`）、哨兵零越界与停机清零 |
| [`verify-app-testdata`](verify-app-testdata/README.md) | `node .dev-tools/general-verification-tools/verify-app-testdata/run.mjs` | 客户端造数器真机验收：`node-cdp` 隔离会话 + 真实 Go 本地侧车 + 真实 WebSocket IPC，覆盖 `connected-ready` 预设、增量注入、冻结异常样本反证与 `clean` 安全回收 |
| [`verify-ui-light`](verify-ui-light/README.md) | `node .dev-tools/general-verification-tools/verify-ui-light/run.mjs` | 轻量档界面验收：隔离 Vite 开发服务器 + 真实 Go 本地侧车 + 无头 Chromium/Edge 原生 CDP，覆盖启动握手与配置落盘回环 |
| [`verify-ui-workspace`](verify-ui-workspace/README.md) | `node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs` | 主工作区全流程界面验收：连接 `eucli-mock-box` 验证迁移进度遮罩自动进入工作区、API/插件双模式供应商与供应商插件、角色导航、流式对话与刷新持久化 |
| [`verify-ui-property`](verify-ui-property/README.md) | `node .dev-tools/general-verification-tools/verify-ui-property/run.mjs` | 界面层确定性随机交互探索（原生 CDP，固定种子可复现），与代码层 `fast-check` 属性测试（`atom-test-property`）互补 |
| [`verify-box-e2e`](verify-box-e2e/README.md) | `node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs` | 真实双端自动 E2E：真实 `eucli-box` + 模拟 OpenAI 上游 + 自包含 Go 模拟供应商插件 + 真实 `eucli-studio` 侧车与无头浏览器（覆盖 API/插件双模式供应商、供应商插件面板、流式对话与持久化） |
| [`verify-desktop-silent`](verify-desktop-silent/README.md) | `node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs` | 完整静默实机档：真实 Tauri 桌面程序 + 真机 WebView2 原生 CDP + 退出后进程树/端口回收核验 |

## 动作执行器与 `eucli-run` 封装入口

- **`go -C .dev-tools run ./cmd/run-actions --root ..`**：仓内纯标准库 Go 跨平台动作执行器（读取仓根 `eucli-run.json`，与 GitHub Actions 云端 CI 共享同一入口），支持按动作名顺序或有界并行（`--parallel`）编排、封装嵌套、防环守卫与透传退出码；单动作需要传参时可直接执行对应工具脚本或通过 `--` 透传。
- **`eucli-run`**：外部工作区级统一分发器 CLI（如 `eucli-run run eucli-studio <动作名>`），供多仓工作区按同一契约调度仓根 `eucli-run.json`。

| 封装 | 包含动作与调度 | 用途 |
| --- | --- | --- |
| `verify-static-readonly` | `--parallel` 有界并发：`atom-static-lint`、`atom-secret-scan`、`atom-doc-check`、`atom-verify-ssot`、`atom-verify-lint-baseline`、`atom-verify-timeout-baseline`、`atom-verify-testdata-static`、`atom-test-system`、`atom-version-check` | 全量只读静态门禁、密钥扫描、文档一跳门禁、基线与元自检、版本一致性（默认本机） |
| `verify-static` | `verify-static-readonly` → `atom-app-lint` | 全量三语言静态门禁：先并行跑只读检查，再串行执行需写临时占位的桌面静态检查（默认本机） |
| `verify-unit` | `atom-test-devtools` → `atom-test-go` → `atom-test-rust` → `atom-test-build` → `atom-test-unit` → `atom-test-property` → `atom-test-app-plugins` | 全部 Go 底座自测、侧车/Rust/前端/构建单测、属性测试与应用插件离线单测（默认本机） |
| `verify-ui-fast` | `atom-ui-light` → `atom-ui-workspace` → `atom-ui-property` | 轻量档连接窗口验收 + 主工作区全流程验收 + 界面随机交互探索 |
| `verify-fast` | `verify-static` → `verify-unit` | 快速全量静态 + 单元测试闭环（默认本机） |
| `verify-placeholders` | `--parallel` 有界并发：`atom-verify-data-migration`、`atom-verify-build-cache`、`atom-verify-path-centralization`、`atom-verify-visual-tokens` | 打印保留的可运行定制占位入口指引 |
| `verify-instances` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 全量真机实例验收 |
| `verify-instances-local` | `atom-verify-isolation` → `atom-verify-testdata` → `atom-verify-repro-build` → `atom-verify-benchmark` → `verify-placeholders` → `atom-app-isolation` → `atom-app-testdata` → `verify-ui-fast` → `atom-desktop-silent` | 纯本机兜底与 Windows 云端 CI 实际执行的全套真实自隔离实例与可复现验收 |
| `verify-all` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 整仓全量验收 |
| `verify-all-local` | `verify-static` → `verify-unit` → `verify-instances-local` | 纯本机兜底的整仓完整验收（静态 + 单测 + 真机实测） |

在仓库根运行封装：

```powershell
go -C .dev-tools run ./cmd/run-actions --root .. --list
go -C .dev-tools run ./cmd/run-actions --root .. verify-static
go -C .dev-tools run ./cmd/run-actions --root .. verify-unit
go -C .dev-tools run ./cmd/run-actions --root .. verify-fast
go -C .dev-tools run ./cmd/run-actions --root .. verify-instances        # 默认路由至云端 ci.yml
go -C .dev-tools run ./cmd/run-actions --root .. verify-instances-local  # 纯本机兜底
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-bin <eucli-box>
```

`verify-static`、`verify-unit`、`package` 与 `verify-instances-local` 均已接入 `.github/workflows/ci.yml` 的 Windows 云端 CI，重型入口 `verify-all` 与 `verify-instances` 默认由 [`.dev-tools/cmd/ci-route`](../cmd/ci-route/README.md) 路由到 `ci.yml` 执行；独立跨仓工作流 `.github/workflows/e2e-with-box.yml` 作为平级工作流在 PR/push 时并行运行真实双端 E2E（亦支持手动 `workflow_dispatch` 并传入可选 `box_ref` 指定目标 `eucli-box` 版本）。

<!-- edm-dep: eucli-run.json @ 2c951223bf21 -->

# eucli-studio

`eucli-box`（通用 Agent 内核）的 Fast Window v5 桌面**视窗**应用（Tauri v2 壳 + React/Vite + Go sidecar 架构）。

**职责边界**
- 负责：承载面向用户的交互展示、多供应商与会话工作台编排，以及视窗自身的外观与偏好数据；以单向方式消费 `eucli-box` 暴露的能力。
- 明确边界：`eucli-studio` 是 `eucli-box` 的**视窗**而非“前端”，`eucli-box` 是唯一事实源且不感知本视窗的存在；本应用不得绕开内核自行裁决真实业务状态，也不负责人工维护远程发布凭据（商店化封装、校验、GitHub Release 发布与商店目录更新由本仓 GitHub Actions 云端发布流程 `.github/workflows/release.yml` 依托 `eucli-projects/fast-window-release-workflows` 完成，零外部私有 CLI 依赖）。

## 场景速查（先用现成工具，不另起炉灶）

- **本地看桌面效果 / 联调**：用 [dev-preview](.dev-tools/dev-preview/README.md) 一键拉起隔离桌面实例（支持自动灌数、直连 `eucli-box` 与静默模式），不散装起进程。
- **造客户端测试数据**：优先用 [eucli-testdata](.dev-tools/eucli-testdata/README.md)，缺场景往生成器里补，不手拼假配置。
- **改动验收**：统一走 `eucli-run.json` 动作（轻检跑本机 `verify-static` / `verify-unit` / `verify-fast`，重型真机 `verify-instances` / `verify-all` 默认经 [ci-route](.dev-tools/ci-route/README.md) 走云端 CI）。

## 完整总目录

### 一、开发、配置与渲染基准（[文档总索引](docs/README.md)）

| 章节 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [开发、构建与测试](docs/development.md) | 本地启动、Go sidecar / Tauri 构建、全量原子与封装验收清单、云端 CI 协作流 | 初次接手、本地开发、跑验证或提 PR 时 |
| [开发配置 (`dev/`)](dev/README.md) | 本机编译产物与发版包输出目录覆盖规则 | 需要把构建/打包输出改到自定义目录时 |
| [启动配置 (`launch/`)](launch/README.md) | 同机多实例隔离标识、数据目录与开发服务器端口配置 | 本机多分支或同时运行多份实例时 |
| [渲染基准 (`bench/`)](bench/README.md) | 真实 Chromium 下的消息渲染与 Worker 解析基准测试指南 | 测量或优化长对话渲染管线性能时 |

### 二、本地预览、造数与共享底座（[开发工具区](.dev-tools/README.md)）

| 工具 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [dev-preview](.dev-tools/dev-preview/README.md) | 本地隔离桌面预览启动器：自动灌数、分配 CDP 端口、支持直连 `eucli-box` 与静默启动 | 一键拉起本地隔离桌面预览或联调时 |
| [eucli-mock-box](.dev-tools/eucli-mock-box/README.md) | 零依赖确定性 `eucli-box` 协议模拟服务端（迁移进度闸门、双模式供应商/插件与 `/ws/events` 流式对话） | 维护或调试主工作区自动化验收、模拟迁移与流式对话协议时 |
| [eucli-testdata](.dev-tools/eucli-testdata/README.md) | 客户端测试数据生成器：全新引导态、连接联调、偏好投影、压力布局与损坏样本 | 需要铺设可复现客户端测试数据时 |
| [common (`localinst`)](.dev-tools/common/README.md) | 零依赖仓内自隔离与原生 CDP 共享底座（端口、哨兵主目录、工作区守卫与进程回收） | 维护或新增隔离验证与界面自动化原子时 |
| [ci-route](.dev-tools/ci-route/README.md) | 重型验证默认云端 CI 路由器（自动接管/触发云端，保留 `*-local` 本机兜底） | 理解或排查 `verify-all` / `verify-instances` 路由行为时 |

### 三、自动化验证工具（[长期验证原子](.dev-tools/general-verification-tools/README.md)）

| 验证原子 | 干嘛的 | 覆盖边界 |
| --- | --- | --- |
| [verify-static-lint](.dev-tools/general-verification-tools/verify-static-lint/README.md) | 三语言统一静态检查 | `tsc` / ESLint、Go `golangci-lint`、Rust `clippy` 与 `--rust-test` |
| [verify-secret-scan](.dev-tools/general-verification-tools/verify-secret-scan/README.md) | 静态密钥扫描 | 工作区、暂存区与全量历史 `gitleaks` 扫描 |
| [verify-doc-check](.dev-tools/general-verification-tools/verify-doc-check/README.md) | 静态文档体检 | 死链、野文档、根目录一跳直达硬门禁与锚点 `edm` 体检 |
| [verify-isolation](.dev-tools/general-verification-tools/verify-isolation/README.md) | 完整隔离自检器（真机） | 同机双侧车与双桌面并发隔离、目录锁、端口冲突与参数优先级 |
| [verify-testdata](.dev-tools/general-verification-tools/verify-testdata/README.md) | 造数器真机端到端验收（真机） | 真实 Go 侧车 WebSocket IPC 核验、异常样本反证与安全回收 |
| [verify-ui-light](.dev-tools/general-verification-tools/verify-ui-light/README.md) | 轻量档界面自动化验收（真机） | 隔离 Vite + 真实侧车 + 无头浏览器原生 CDP 交互与持久化回环 |
| [verify-ui-workspace](.dev-tools/general-verification-tools/verify-ui-workspace/README.md) | 主工作区全流程界面验收（真机） | `eucli-mock-box` 迁移进度遮罩自动进入工作区、双模式供应商/插件、角色导航与流式对话持久化 |
| [verify-ui-property](.dev-tools/general-verification-tools/verify-ui-property/README.md) | 代码层与界面层属性测试（真机） | `fast-check` 领域不变量 + 固定种子无头浏览器随机交互探索 |
| [verify-box-e2e](.dev-tools/general-verification-tools/verify-box-e2e/README.md) | 真实双端自动 E2E 验收（真机） | 真实 `eucli-box` + 模拟 OpenAI 上游 + 模拟供应商插件 + 真实 `eucli-studio` 侧车与无头浏览器（双模式供应商/插件、流式对话与持久化） |
| [verify-desktop-silent](.dev-tools/general-verification-tools/verify-desktop-silent/README.md) | 完整静默实机档桌面验收（真机） | 真实 Tauri 桌面程序 + WebView2 CDP + 静默窗口与进程树清零 |

## 发布（Release）

- **默认方式（云端发布）**：手动触发 `.github/workflows/release.yml`（依托 `eucli-projects/fast-window-release-workflows`，零外部私有 CLI 依赖）。预演执行 `gh workflow run release.yml -f dry_run=true`，正式发布执行 `gh workflow run release.yml`；成品会发布到本仓 GitHub Releases，并自动更新 `eucli-projects/fast-window-plugins-download` 的 `catalog.json`（组织公开仓自动继承 `INDEX_REPO_TOKEN`）。
- **可选方式（本地发布）**：仅在明确要求本地执行时，先运行 `pnpm run build:app:package` 产出原始成品包，再使用同一套零依赖 Layer-2 `eucli-projects/fast-window-release-workflows` 引擎执行 `node <fast-window-release-workflows>/bin/fw-release.mjs app --core <release-workflows> --repo . --app-dir . --raw-zip <zip> --dry-run`（移除 `--dry-run` 为正式执行），不使用已退役的旧版外部发布 CLI。

<!-- edm-dep: eucli-run.json @ 97f45709195e -->

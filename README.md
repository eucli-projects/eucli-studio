# eucli-studio

`eucli-box`（通用 Agent 内核）的 Fast Window v5 桌面**视窗**应用（Tauri v2 壳 + React/Vite + Go sidecar 架构），全面对齐 `eucli-repo-base@0.1.0` 与 `eucli-test-base@0.11.1` 开发治理底座。

**职责边界**
- 负责：承载面向用户的交互展示、多供应商与会话工作台编排，以及视窗自身的外观与偏好数据；以单向方式消费 `eucli-box` 暴露的能力。
- 明确边界：`eucli-studio` 是 `eucli-box` 的**视窗**而非“前端”，`eucli-box` 是唯一事实源且不感知本视窗的存在；本应用不得绕开内核自行裁决真实业务状态，也不负责人工维护远程发布凭据（商店化封装、校验、GitHub Release 发布与商店目录更新由本仓 GitHub Actions 云端发布流程 `.github/workflows/release.yml` 依托 `eucli-projects/fast-window-release-workflows` 完成，零外部私有 CLI 依赖）。

## 场景速查（先用现成工具，不另起炉灶）

- **本地启动 Web UI / 桌面预览联调**：凡拉起 Web UI 或桌面预览实例（[dev-preview](.dev-tools/dev-preview/README.md)）用于真实交互测试，须**先主动定位本地 `eucli-box` 源码仓并按其自身文档拉起隔离盒子（含造数与假供应商），再自动连接本视窗**；严禁硬编码本机路径或默认两仓处于同级/固定相对路径，找不到 `eucli-box` 仓库时直接停下来向用户报告（完整约定见 [docs/development.md](docs/development.md)）。
- **造客户端测试数据**：应用级客户端数据优先用 [eucli-testdata（应用端）](.dev-tools/eucli-testdata/README.md)（纯 Go 底座造数见 [cmd/eucli-testdata](.dev-tools/cmd/eucli-testdata/README.md)），缺场景往生成器里补，不手拼假配置。
- **改动验收**：统一经 [run-actions](.dev-tools/cmd/run-actions/README.md) 驱动 `eucli-run.json` 动作（轻检跑本机 `verify-static` / `verify-unit` / `verify-fast`，重型真机 `verify-instances` / `verify-all` 默认经 [ci-route](.dev-tools/cmd/ci-route/README.md) 走云端 CI 并自动归档当次日志，定期复盘可用 [ci-logs](.dev-tools/cmd/ci-logs/README.md) 动作 `ci-logs-sync` 增量同步最近 100 次云端日志）。

## 完整总目录

### 一、开发、配置与渲染基准（[文档总索引](docs/README.md)）

| 章节 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [开发、构建与测试](docs/development.md) | 本地启动、Go sidecar / Tauri 构建、全量原子与封装验收清单、云端 CI 协作流 | 初次接手、本地开发、跑验证或提 PR 时 |
| [开发配置 (`dev/`)](dev/README.md) | 本机编译产物与发版包输出目录覆盖规则 | 需要把构建/打包输出改到自定义目录时 |
| [启动配置 (`launch/`)](launch/README.md) | 同机多实例隔离标识、数据目录与开发服务器端口配置 | 本机多分支或同时运行多份实例时 |
| [渲染基准 (`bench/`)](bench/README.md) | 真实 Chromium 下的消息渲染与 Worker 解析基准测试指南 | 测量或优化长对话渲染管线性能时 |

### 二、纯 Go 治理底座、本地预览与模拟工具（[开发工具区](.dev-tools/README.md)）

| 工具 / 模块 | 干嘛的 | 什么时候翻阅 |
| --- | --- | --- |
| [共享支撑底座 (`common/`)](.dev-tools/common/README.md) | 纯标准库 Go 公共底座（`toolutil`/`localinst`/`testdatagen`/`ciroute`/`actionrunner`/`preview`）与原生 CDP 支撑（`node-cdp/` + `studio-cdp.mjs`） | 维护或新增验证原子、造数主题与界面自动化脚本时 |
| [跨平台动作执行器 (`run-actions`)](.dev-tools/cmd/run-actions/README.md) | 读取 `eucli-run.json` 顺序或有界并行编排薄封装动作，防循环调用并透传退出码 | 本地或云端 CI 触发组合验证动作时 |
| [云端 CI 路由器 (`ci-route`)](.dev-tools/cmd/ci-route/README.md) | 重型验证默认云端 CI 路由器（跑完自动归档日志，保留 `*-local` 本机兜底） | 理解或排查 `verify-all` / `verify-instances` 路由行为时 |
| [云端日志滚动档案 (`ci-logs`)](.dev-tools/cmd/ci-logs/README.md) | 增量拉取最近 100 次云端测试与发版完整日志、作业耗时与汇总索引（`ci-logs-sync`） | 定期复盘云端耗时瓶颈、偶发抖动与历史失败根因时 |
| [纯 Go 造数底座 (`cmd/eucli-testdata`)](.dev-tools/cmd/eucli-testdata/README.md) | **推荐日常开发与排障首选**：纯标准库 Go 确定性测试数据生成器（基底、定向注入、压力批次、冻结异常样本与安全回收） | 维护或验证纯 Go 底座造数契约时 |
| [应用客户端造数器 (`eucli-testdata`)](.dev-tools/eucli-testdata/README.md) | `eucli-studio` 专用客户端测试数据生成器：全新引导态、连接联调、偏好投影、压力布局与损坏样本 | 需要铺设可复现客户端测试数据时 |
| [dev-preview](.dev-tools/dev-preview/README.md) | 本地隔离桌面预览启动器：自动灌数、分配 CDP 端口、支持直连 `eucli-box` 与静默启动 | 一键拉起本地隔离桌面预览或联调时 |
| [eucli-mock-box](.dev-tools/eucli-mock-box/README.md) | 零依赖确定性 `eucli-box` 协议模拟服务端（迁移进度闸门、双模式供应商/插件与 `/ws/events` 流式对话） | 维护或调试主工作区自动化验收、模拟迁移与流式对话协议时 |

### 三、基础底座验证原子（`eucli-test-base@0.11.1` 纯标准库 Go）

| 验证原子 | 干嘛的 | 覆盖边界 |
| --- | --- | --- |
| [verify-static-lint](.dev-tools/cmd/verify-static-lint/README.md) | Go 静态门禁原子 | `.dev-tools`、`backend-go` 与 `mock-provider-plugin` 的 `gofmt`、`go build`、`go vet`、`golangci-lint`（14 项 v2 基线 + `depguard` + `forbidigo`） |
| [verify-secret-scan](.dev-tools/cmd/verify-secret-scan/README.md) | 静态密钥扫描原子 | 工作区、暂存区与全量历史 `gitleaks` 脱敏扫描及运行时陷阱负向反证 |
| [verify-doc-check](.dev-tools/cmd/verify-doc-check/README.md) | 静态文档体检原子 | `edm` 严格模式死链、野文档、根 `README.md` 一跳硬门禁与双项负向反证 |
| [verify-ssot](.dev-tools/cmd/verify-ssot/README.md) | 单一事实源通用基线与定制引导原子 | 校验现存跨清单版本一致性（拦截畸形清单与漂移）并输出五类单一事实源核查方向 |
| [verify-lint-baseline](.dev-tools/cmd/verify-lint-baseline/README.md) | 多栈严格 Lint 配置基线原子 | 递归校验 Rust（`src-tauri/Cargo.toml`）、TypeScript（`tsconfig.json`/`eslint.config.mjs`）严格 Lint 基线（`LINT-09/10`） |
| [verify-timeout-baseline](.dev-tools/cmd/verify-timeout-baseline/README.md) | 防硬编码超时反模式基线原子 | 全仓扫描非测试 Go 与 JS/TS（含 `.mjs`）裸写硬编码超时字面量（`AP-01`） |
| [verify-test-system](.dev-tools/cmd/verify-test-system/README.md) | 测试体系合规元自检原子 | 全量技术栈无关硬规范（`ISO-02`、`SIZE-01`、`TPL-01`、`CI-01/02`、`LINT-01..08`、`GIT-01`、`DOC-02` 等） |
| [verify-isolation](.dev-tools/cmd/verify-isolation/README.md) | 底座自隔离与进程树自检原子 | 并发隔离、目录锁与端口冲突拒绝、参数优先级、孙进程树清零与工作区零污染 |
| [verify-testdata](.dev-tools/cmd/verify-testdata/README.md) | 测试数据基线与端到端验收原子 | `--static` 快速目录核验与模板提示接入 `verify-static-readonly`，确定性字节指纹、`--append` 防重保旧、受保护路径守卫与 `clean` 安全回收接入 `verify-instances-local` |
| [verify-repro-build](.dev-tools/cmd/verify-repro-build/README.md) | 可复现构建验收原子 | 核验 `backend-go` 侧车双独立缓存 SHA-256 逐字节一致，支持 `--build-cmd` 通用归档逐项差异定位 |
| [verify-benchmark](.dev-tools/cmd/verify-benchmark/README.md) | 性能基准与基线回归原子 | 预热 + 多轮采样中位数/P95 绝对耗时阈值与基线 JSON 回归退化双重门禁 |

### 四、按仓定制可运行占位入口（`verify-placeholders`）

下列入口保留自 `eucli-test-base@0.11.1` 并接入 `verify-instances-local`，对应当前仓仍有待进一步收口或演进的主题（已由实装测试覆盖或本视窗不适用的占位已精简剔除）：

| 占位入口 | 对应主题 | 什么时候翻阅 |
| --- | --- | --- |
| [verify-data-migration](.dev-tools/cmd/verify-data-migration/README.md) | 数据迁移与故障恢复安全 | 扩展客户端存储多步迁移与备份回滚自动验收时 |
| [verify-build-cache](.dev-tools/cmd/verify-build-cache/README.md) | 云端构建缓存配置与同仓互通 | 核对日常 CI 与发版流跨栈构建缓存复用与隔离时 |
| [verify-path-centralization](.dev-tools/cmd/verify-path-centralization/README.md) | 路径与文件名函数化归口（去硬拼接） | 进一步收敛路径与文件名单一出口函数并补齐门禁时 |
| [verify-visual-tokens](.dev-tools/cmd/verify-visual-tokens/README.md) | 视觉色号与间距设计令牌化（去硬编码） | 将色值与间距进一步收敛为设计令牌并补齐门禁时 |

### 五、应用栈与原生 CDP 桌面实机插件原子（[应用验证插件](.dev-tools/general-verification-tools/README.md)）

| 验证原子 | 干嘛的 | 覆盖边界 |
| --- | --- | --- |
| [verify-app-lint](.dev-tools/general-verification-tools/verify-app-lint/README.md) | 前端与 Rust 静态检查插槽 | `tsc`、类型感知严格 ESLint（禁空 `catch`/浮空 Promise/棘轮）、Rust `clippy`（`deny` 基线）与 `--rust-test` |
| [verify-app-isolation](.dev-tools/general-verification-tools/verify-app-isolation/README.md) | 真实侧车与桌面双开隔离自检（真机） | 同机双侧车与双桌面并发隔离、目录锁冲突、端口冲突与参数优先级 |
| [verify-app-testdata](.dev-tools/general-verification-tools/verify-app-testdata/README.md) | 客户端造数器真机端到端验收（真机） | 真实 Go 侧车 WebSocket IPC 核验、异常样本反证与安全回收 |
| [verify-ui-light](.dev-tools/general-verification-tools/verify-ui-light/README.md) | 轻量档界面自动化验收（真机） | 隔离 Vite + 真实侧车 + 无头浏览器原生 CDP 交互与持久化回环 |
| [verify-ui-workspace](.dev-tools/general-verification-tools/verify-ui-workspace/README.md) | 主工作区全流程界面验收（真机） | `eucli-mock-box` 迁移进度遮罩自动进入工作区、双模式供应商/插件、角色导航与流式对话持久化 |
| [verify-ui-property](.dev-tools/general-verification-tools/verify-ui-property/README.md) | 代码层与界面层属性测试（真机） | `fast-check` 领域不变量 + 固定种子无头浏览器随机交互探索 |
| [verify-box-e2e](.dev-tools/general-verification-tools/verify-box-e2e/README.md) | 真实双端自动 E2E 验收（真机） | 真实 `eucli-box` + 模拟 OpenAI 上游 + 模拟供应商插件 + 真实 `eucli-studio` 侧车与无头浏览器（双模式供应商/插件、流式对话与持久化） |
| [verify-desktop-silent](.dev-tools/general-verification-tools/verify-desktop-silent/README.md) | 完整静默实机档桌面验收（真机） | 真实 Tauri 桌面程序 + WebView2 CDP + 静默窗口与进程树清零 |

## 发布（Release）

- **默认方式（云端发布）**：手动触发 `.github/workflows/release.yml`（依托 `eucli-projects/fast-window-release-workflows`，零外部私有 CLI 依赖）。预演执行 `gh workflow run release.yml -f dry_run=true`，正式发布执行 `gh workflow run release.yml`；成品会发布到本仓 GitHub Releases，并自动更新 `eucli-projects/fast-window-plugins-download` 的 `catalog.json`（组织公开仓自动继承 `INDEX_REPO_TOKEN`）。
- **可选方式（本地发布）**：仅在明确要求本地执行时，先运行 `pnpm run build:app:package` 产出原始成品包，再使用同一套零依赖 Layer-2 `eucli-projects/fast-window-release-workflows` 引擎执行 `node <fast-window-release-workflows>/bin/fw-release.mjs app --core <release-workflows> --repo . --app-dir . --raw-zip <zip> --dry-run`（移除 `--dry-run` 为正式执行），不使用已退役的旧版外部发布 CLI。

<!-- edm-dep: eucli-run.json @ 2c951223bf21 -->

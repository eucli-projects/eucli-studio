> 归属：[文档总索引](README.md)

# 开发、构建与测试

本应用采用 Tauri v2（Rust）+ React/Vite（pnpm）+ Go sidecar 架构。完整脚本清单以 `package.json` 为准，应用声明以 `fw-app.json` 为准。

如需自定义输出目录、多实例并行调试或运行真实浏览器渲染压测，先看 [dev/README.md](../dev/README.md)、[launch/README.md](../launch/README.md) 与 [bench/README.md](../bench/README.md)。

## 常用开发与构建入口

```powershell
pnpm run tauri:dev           # 开发启动（界面渲染层端口按 launch/launch.local.json 对齐）
pnpm run build:backend       # 编译 Go sidecar
pnpm run check:worker-bundle # 校验界面渲染层 Worker 产物打包
pnpm run build:ui            # backend + vite + worker 校验 + resources
pnpm run build:app:dev       # 装配开发态程序目录
pnpm run build:app           # 装配正式态程序目录
pnpm run apps:version:check  # 校验版本号一致性
```

## 自动化验证：底层原子与自由叠层封装

仓根 `eucli-run.json` 把验证拆成两层：底层 `atom-*` 原子可单独直调，上层 `verify-*` 薄封装只按动作名串行编排，支持任意多层嵌套；重型入口（`verify-all`、`verify-instances`）默认由 [.dev-tools/ci-route/README.md](../.dev-tools/ci-route/README.md) 路由至 GitHub Actions 云端主工作流 `ci.yml`，并完整保留 `verify-all-local` 与 `verify-instances-local` 作为纯本机兜底（跨仓双端 E2E 工作流 `.github/workflows/e2e-with-box.yml` 作为平级工作流在 PR/push 时并行运行，也支持通过 `workflow_dispatch` 传入可选 `box_ref` 手动触发）。原子清单、零污染保护策略与封装定义见 [.dev-tools/general-verification-tools/README.md](../.dev-tools/general-verification-tools/README.md)；测试数据生成器的用法、预设与双实例联调见 [.dev-tools/eucli-testdata/README.md](../.dev-tools/eucli-testdata/README.md)；仓库级长期开发工具总览见 [.dev-tools/README.md](../.dev-tools/README.md)。

### 底层原子与直调动作

| 动作 | 命令 | 覆盖 |
| --- | --- | --- |
| `atom-static-lint` | `node .dev-tools/general-verification-tools/verify-static-lint/run.mjs` | 三语言静态检查：`tsc --noEmit`、`eslint .`、Go `golangci-lint`、Rust `cargo clippy -D warnings` |
| `atom-secret-scan` | `node .dev-tools/general-verification-tools/verify-secret-scan/run.mjs` | 静态密钥扫描：工作树、暂存区与全量历史三种范围，命中强制脱敏 |
| `atom-doc-check` | `node .dev-tools/general-verification-tools/verify-doc-check/run.mjs` | 静态文档体检：死链、野文档、根目录一跳直达硬门禁与锚点 `edm` 体检 |
| `atom-version-check` | `node scripts/bump-app-version.mjs --check` | 版本号一致性 |
| `atom-test-build` | `pnpm run test:build` | 构建脚本单测 |
| `atom-test-unit` | `pnpm run test:unit` | 常规 Vitest 单测（排除属性测试） |
| `atom-test-go` | `go -C backend-go test -count=1 ./...` | Go 本地侧车单测 |
| `atom-test-rust` | `node .dev-tools/general-verification-tools/verify-static-lint/run.mjs --rust-test` | Rust 桌面外壳单测（复用 schema 与 MAX_PATH 零污染保护） |
| `atom-test-property` | `pnpm run test:property` | `fast-check` 领域纯函数属性测试 |
| `atom-test-testdata` | `node --test ".dev-tools/eucli-testdata/tests/**/*.test.mjs" ".dev-tools/general-verification-tools/verify-testdata/**/*.test.mjs"` | 测试数据生成器与 `verify-testdata` 辅助断言单测 |
| `atom-test-secret-scan` | `node --test ".dev-tools/general-verification-tools/verify-secret-scan/**/*.test.mjs"` | 密钥扫描原子的参数解析、可执行文件定位与真实 `gitleaks` 负向反证单测 |
| `atom-test-doc-check` | `node --test ".dev-tools/general-verification-tools/verify-doc-check/**/*.test.mjs"` | 文档体检原子的参数解析、三级定位与真实 `edm` 两跳/死链负向反证单测 |
| `atom-test-localinst` | `node --test ".dev-tools/common/localinst/**/*.test.mjs" ".dev-tools/general-verification-tools/verify-isolation/**/*.test.mjs"` | 仓内自隔离底座 `localinst` 与 `verify-isolation` 辅助函数单测 |
| `atom-test-ci-route` | `node --test ".dev-tools/ci-route/**/*.test.mjs"` | 重型验证默认云端 CI 路由器离线单测（防递归、脏工作区/未推送拦截、复用与触发） |
| `atom-test-dev-preview` | `node --test ".dev-tools/dev-preview/tests/**/*.test.mjs"` | 本地隔离预览启动器离线单测（参数解析、预设选择与进程/数据守卫） |
| `atom-test-ui-workspace` | `node --test ".dev-tools/eucli-mock-box/tests/**/*.test.mjs" ".dev-tools/general-verification-tools/verify-ui-workspace/**/*.test.mjs"` | `eucli-mock-box` 协议模拟端与 `verify-ui-workspace` 离线单测 |
| `atom-test-box-e2e` | `node --test ".dev-tools/general-verification-tools/verify-box-e2e/**/*.test.mjs"` | 真实双端 E2E 原子二进制解析、自包含 Go 模拟供应商插件与 OpenAI SSE 模拟上游离线单测 |
| `dev-preview` | `node .dev-tools/dev-preview/run.mjs` | 本地隔离预览启动器（详情见 [.dev-tools/dev-preview/README.md](../.dev-tools/dev-preview/README.md)） |
| `atom-verify-isolation` | `node .dev-tools/general-verification-tools/verify-isolation/run.mjs` | 完整隔离自检：同机双实例并发隔离、数据目录锁冲突、端口冲突、参数优先级与停机清零 |
| `atom-inst-testdata` | `node .dev-tools/general-verification-tools/verify-testdata/run.mjs` | 测试数据真机验收：仓内 `localinst` 自隔离会话、真实本地侧车 IPC、冻结样本反证与 `clean` 安全回收 |
| `testdata-list` | `node .dev-tools/eucli-testdata/cli.mjs list` | 列出测试数据生成器当前挂载的全部预设与主题 |
| `atom-ui-light` | `node .dev-tools/general-verification-tools/verify-ui-light/run.mjs` | 轻量档界面自动化验收（原生 CDP） |
| `atom-ui-workspace` | `node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs` | 主工作区全流程界面验收（`eucli-mock-box` + 原生 CDP） |
| `atom-ui-property` | `node .dev-tools/general-verification-tools/verify-ui-property/run.mjs` | 界面随机交互属性探索（原生 CDP） |
| `atom-e2e-with-box` | `node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs` | 真实 `eucli-box` + `eucli-studio` 双端自动 E2E 验收（API/插件双模式供应商、供应商插件面板、流式对话与持久化，原生 CDP） |
| `atom-desktop-silent` | `node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs` | 完整静默实机档桌面验收（原生 WebView2 CDP） |
| `atom-bench-render` | `node bench/run-bench.mjs` | 真实 Chromium 渲染基准 |
| `atom-test-perf` | `pnpm run test:perf` | 性能基准测试 |
| `ci-status` | `gh run list --limit 5` | 查看最近 5 次云端 CI 运行状态 |
| `ci-watch` | `gh run watch --interval 30 --exit-status` | 以 30 秒间隔轮询云端 CI 并透传退出码 |

### 自由叠层封装

| 封装 | 串行动作 | 用途 |
| --- | --- | --- |
| `verify-static` | `atom-static-lint` → `atom-secret-scan` → `atom-doc-check` → `atom-version-check` | 静态检查、密钥扫描、文档一跳门禁与版本一致性（默认本机） |
| `verify-unit` | `atom-test-build` → `atom-test-unit` → `atom-test-go` → `atom-test-rust` → `atom-test-property` → `atom-test-testdata` → `atom-test-secret-scan` → `atom-test-doc-check` → `atom-test-localinst` → `atom-test-ci-route` → `atom-test-dev-preview` → `atom-test-ui-workspace` → `atom-test-box-e2e` | 全部单测（含测试数据、密钥扫描、文档体检、自隔离底座、`ci-route`、`dev-preview`、`eucli-mock-box`、`verify-ui-workspace` 与 `verify-box-e2e` 离线单测）与属性测试（默认本机） |
| `verify-ui-fast` | `atom-ui-light` → `atom-ui-workspace` → `atom-ui-property` | 轻量档连接窗口验收、主工作区全流程验收与随机交互探索 |
| `verify-instances` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 全量真机实例验收（未提交/未推送时拦截并提示） |
| `verify-instances-local` | `atom-verify-isolation` → `atom-inst-testdata` → `verify-ui-fast` → `atom-desktop-silent` | 纯本机兜底与 Windows 云端 CI 实际执行的真实自隔离多实例验收（经 `verify-ui-fast` 覆盖 `verify-ui-light`、`verify-ui-workspace` 与 `verify-ui-property`） |
| `verify-fast` | `verify-static` → `atom-test-property` → `atom-ui-light` | 快速闭环（内部嵌套调用 `verify-static`，默认本机） |
| `verify-all` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 整仓全量验收（复用已有结果或按 30 秒间隔接管） |
| `verify-all-local` | `verify-static` → `verify-unit` → `verify-instances-local` | 纯本机兜底的整仓完整验收（静态 + 全量单测 + 全链路真机实测） |

两种运行方式分工清晰：`node scripts/run-eucli-actions.mjs` 是本仓内置的零依赖动作执行器（与 GitHub Actions 云端 CI 共享同一入口，失败即停并透传退出码，且支持用 `--` 向单个非组合动作安全透传参数）；`eucli-run` 则是外部工作区级分发器 CLI，用于在多仓工作区中统一调度各仓库的 `eucli-run.json`：

| 命令 | 用途 |
| --- | --- |
| `node scripts/run-eucli-actions.mjs --list` | 查看全部可用动作名 |
| `node scripts/run-eucli-actions.mjs verify-static` | 静态门禁：TS/ESLint/Go Lint/Clippy + 密钥扫描 + 文档一跳门禁 + 版本一致性 |
| `node scripts/run-eucli-actions.mjs verify-unit` | 全量单测与属性测试（脚本、前端、Go、Rust、测试数据、密钥扫描、文档体检、`localinst`、`ci-route`、`dev-preview`、`verify-ui-workspace` 与 `verify-box-e2e` 自测） |
| `node scripts/run-eucli-actions.mjs verify-instances` | 默认路由到云端 `ci.yml` 执行全量真机实例验收 |
| `node scripts/run-eucli-actions.mjs verify-instances-local` | 纯本机兜底：全量真机实例验收（隔离自检 + 测试数据真机 + 经 `verify-ui-fast` 执行 `verify-ui-light` / `verify-ui-workspace` / `verify-ui-property` + 静默桌面） |
| `node scripts/run-eucli-actions.mjs atom-e2e-with-box -- --box-bin <path>` | 单动作 `--` 参数透传示例：运行真实双端 E2E（同样适用于 `dev-preview`、`verify-all -- -rerun` 等单命令动作） |
| `node scripts/run-eucli-actions.mjs package` | 正式编译并装配 Windows 商店基础成品包（zip） |
| `node scripts/run-eucli-actions.mjs ci-status` | 查看最近 5 次云端 CI 运行状态（`gh run list --limit 5`） |
| `node scripts/run-eucli-actions.mjs ci-watch` | 以 30 秒间隔轮询云端 CI 并透传退出码（`gh run watch --interval 30 --exit-status`） |
| `eucli-run run eucli-studio verify-fast` | 外部工作区分发器调用示例：本地快速闭环（静态检查 + 属性单测 + 轻量界面验收） |
| `eucli-run run eucli-studio verify-all` | 外部工作区分发器调用示例：默认路由到云端 `ci.yml` 执行整仓全量验收 |
| `eucli-run run eucli-studio verify-all-local` | 外部工作区分发器调用示例：纯本机兜底整仓全量验收（`verify-static` → `verify-unit` → `verify-instances-local`） |

### 属性测试

代码层属性测试使用独立配置 `vitest.property.config.ts`，只跑 `src/**/*.property.test.ts`；默认种子 `20261210`，覆盖种子复现可用 `PROPERTY_SEED=<seed>` 覆盖。界面层属性探索由 `atom-ui-property` 以固定种子驱动真实页面随机交互，失败时输出最小复现种子与完整动作轨迹。两层细节见 [verify-ui-property/README.md](../.dev-tools/general-verification-tools/verify-ui-property/README.md)。

### 双档界面验收

| 档位 | 原子 | 拉起方式 | 验证重点 |
| --- | --- | --- | --- |
| 轻量档 | `atom-ui-light` | 隔离 Vite 开发服务器 + 真实 Go 本地侧车 + 无头 Chromium/Edge 原生 CDP | 秒级界面交互、启动握手与配置落盘回环 |
| 完整静默实机档 | `atom-desktop-silent` | 真实 Tauri 桌面客户端 + 同级本地侧车 + 真机 WebView2 原生 CDP | 静默隐藏、Tauri 运行时、真实侧车握手与退出后进程树/端口回收 |

两档互补：轻量档覆盖高频界面回归，完整档覆盖桌面外壳与真机协议接入。

## Windows 云端 CI 与分支协作流

仓库通过 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 在 GitHub Actions `windows-latest` 上运行薄外壳云端验证（直接调用 `node scripts/run-eucli-actions.mjs`）：

- **云端自动执行**：
  - 主工作流 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)（同时也是 `verify-all` / `verify-instances` 经 `ci-route` 的默认路由目标）：依次执行 `verify-static`（静态检查、密钥扫描、文档一跳门禁、版本校验）→ `verify-unit`（全量单测与属性测试，含 `atom-test-doc-check`、`atom-test-localinst`、`atom-test-ci-route`、`atom-test-ui-workspace` 与 `atom-test-box-e2e`）→ `package`（Windows 正式编译、元数据核验与成品 zip 打包）→ `verify-instances-local`（`runner.os == 'Windows'`，执行双实例隔离自检、测试数据真机、经 `verify-ui-fast` 执行 `verify-ui-light` / `verify-ui-workspace` / `verify-ui-property` 以及静默桌面实机，避免触发 `ci-route` 防递归守卫），并上传 14 天构建产物 `eucli-studio-windows`。
  - 平级跨仓工作流 [`.github/workflows/e2e-with-box.yml`](../.github/workflows/e2e-with-box.yml)：在 PR/push 时与 `ci.yml` 并行触发，于 `windows-latest` 上联合检出 `eucli-box` 编译真实二进制运行双端自动 E2E（`verify-box-e2e`），并支持通过手动 `workflow_dispatch` 传入可选输入 `box_ref`（默认 `main`，可填分支、标签或提交 SHA）指定联测版本。
  - 独立轻量工作流 [`.github/workflows/doc-check.yml`](../.github/workflows/doc-check.yml)：调用 `eucli-doc-manager` 共享可复用工作流在十余秒内完成严格文档体检（纯 `**/*.md` 文档变更自动跳过重型 `ci.yml` 与 `e2e-with-box.yml`）。
- **零外部租约依赖**：全部真实实例验收基于仓内 `.dev-tools/common/localinst/` 零依赖底座与原生 CDP，在本地与 GitHub Actions `windows-latest` 上使用同一入口。

推荐日常协作流程：

```powershell
# 1. 从最新 main 开独立开发分支（main 保持干净，不直接提交）
git switch main
git pull --ff-only
git switch -c feat/your-feature

# 2. 本地改完后推分支，自动触发云端 Windows CI 全检与打包
#    推送 feat/**、fix/**、chore/**、ci/** 会自动触发工作流
git push -u origin feat/your-feature
node scripts/run-eucli-actions.mjs ci-status
node scripts/run-eucli-actions.mjs ci-watch # 等价于 gh run watch --interval 30 --exit-status

# 3. 确认云端全绿后发起 PR 合入 main 并删除分支
gh pr create --base main --head feat/your-feature
```

<!-- edm-dep: eucli-run.json @ 97f45709195e -->
<!-- edm-dep: package.json @ b7289e187e75 -->
<!-- edm-dep: fw-app.json @ 5a4ff2b1a44b -->

> 归属：[文档总索引](README.md)

# 开发、构建与测试

本应用采用 Tauri v2（Rust）+ React/Vite（pnpm）+ Go sidecar 架构，开发验证底座对齐 `eucli-repo-base@0.1.0` 与 `eucli-test-base@0.11.1`。完整脚本清单以 `package.json` 为准，应用声明以 `fw-app.json` 为准。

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

## 启动 Web UI / 客户端预览实例与 `eucli-box` 联调约定

`eucli-studio` 是 `eucli-box` 的视窗应用。凡需要启动 **Web UI** 或 **本地客户端预览实例** 进行真实界面交互、功能自测或演示时，均按以下约定自觉执行，无需调用方反复叮嘱：

1. **默认配套启动隔离 `eucli-box`**：需要真实业务交互时，先拉起一个隔离运行的 `eucli-box` 实例，再把客户端自动连上去（仅在明确只需测断连/引导页或离线协议单测时例外）。
2. **动态查找 `eucli-box` 仓库（禁硬编码、禁猜相对路径）**：
   - 严禁在文档、脚本或配置里硬编码任何本机绝对路径，也不得默认 `eucli-box` 与本仓处于同一父目录或固定相对路径；
   - 执行者应自行在当前工作区与本地环境中主动检索并定位对应的 `eucli-box` 源码仓；
   - **若本地找不到 `eucli-box` 源码仓，须立即停下来向用户清晰报告未找到，请用户提供仓库位置或确认是否改接外部地址/模拟服务，严禁猜测路径或强行凑合。**
3. **以 `eucli-box` 仓库自身文档为唯一事实源**：定位到 `eucli-box` 仓库后，先阅读该仓自身的文档（仓库根 `README.md`、`docs/development.md` 以及其隔离预览、造数与假供应商工具说明），按盒子侧最新官方方式完成隔离启动、测试数据灌入与假供应商挂载，取得实时的服务地址与访问密钥（本仓不抄写或写死盒子内部启动参数与细节）。
4. **将客户端自动接入已就绪的 `eucli-box`**：
   - **Web UI 轻量联调**：先通过 [`.dev-tools/eucli-testdata`](../.dev-tools/eucli-testdata/README.md) 向独立临时数据目录灌入 `connected-ready` 预设（传入刚拉起盒子的 `--box-url` 与 `--box-key`），再在隔离目录编译 `backend-go` 侧车并通过 `scripts/dev-web-harness.mjs` 启动（传入隔离 `--data-dir`、空闲 `--web-port` 与 `--backend-exe`），打开浏览器即可直接进入已连接工作区。
   - **桌面客户端预览**：通过 [`.dev-tools/dev-preview`](../.dev-tools/dev-preview/README.md) 传入 `--box-url` 与 `--box-key` 启动（自动采用 `connected-ready` 预设并全程隔离）。

## 自动化验证：纯 Go 底座 + 应用插件与自由叠层封装

仓根 `eucli-run.json` 把验证拆成两层：底层 `atom-*` 原子可单独直调，上层 `verify-*` 薄封装由纯标准库 Go 动作执行器 [`.dev-tools/cmd/run-actions`](../.dev-tools/cmd/run-actions/README.md) 按动作名顺序或有界并行（`--parallel`）编排，支持任意多层嵌套；重型入口（`verify-all`、`verify-instances`）默认由 [`.dev-tools/cmd/ci-route`](../.dev-tools/cmd/ci-route/README.md) 路由至 GitHub Actions 云端主工作流 `ci.yml`，并完整保留 `verify-all-local` 与 `verify-instances-local` 作为纯本机兜底（跨仓双端 E2E 工作流 `.github/workflows/e2e-with-box.yml` 作为平级工作流在 PR/push 时并行运行，也支持通过 `workflow_dispatch` 传入可选 `box_ref` 手动触发）。应用插件清单与零污染策略见 [`.dev-tools/general-verification-tools/README.md`](../.dev-tools/general-verification-tools/README.md)；客户端测试数据生成器见 [`.dev-tools/eucli-testdata/README.md`](../.dev-tools/eucli-testdata/README.md)；仓库级工具总览见 [`.dev-tools/README.md`](../.dev-tools/README.md)。

### 底层原子与直调动作

| 动作 | 命令 | 覆盖 |
| --- | --- | --- |
| `atom-static-lint` | `go -C .dev-tools run ./cmd/verify-static-lint --root ..` | Go 静态门禁：`.dev-tools`、`backend-go` 与 `mock-provider-plugin` 的 `gofmt`、`go build`、`go vet`、`golangci-lint` |
| `atom-app-lint` | `node .dev-tools/general-verification-tools/verify-app-lint/run.mjs` | 前端与 Rust 静态门禁：`tsc --noEmit`、严格类型感知 `eslint .`、Rust `cargo clippy --all-targets -- -D warnings` |
| `atom-secret-scan` | `go -C .dev-tools run ./cmd/verify-secret-scan --root .. --mode all` | 静态密钥扫描：工作树、暂存区与全量历史三种范围，命中强制脱敏 |
| `atom-doc-check` | `go -C .dev-tools run ./cmd/verify-doc-check --root ..` | 静态文档体检：死链、野文档、根目录一跳直达硬门禁与锚点 `edm` 体检 |
| `atom-verify-ssot` | `go -C .dev-tools run ./cmd/verify-ssot --root ..` | 跨清单版本单一事实源基线与核查引导 |
| `atom-verify-lint-baseline` | `go -C .dev-tools run ./cmd/verify-lint-baseline --root ..` | 递归多栈严格 Lint 配置基线（`LINT-09/10/11`） |
| `atom-verify-timeout-baseline` | `go -C .dev-tools run ./cmd/verify-timeout-baseline --root ..` | 全仓 Go / JS / TS 硬编码超时反模式基线（`AP-01`） |
| `atom-verify-testdata-static` | `go -C .dev-tools run ./cmd/verify-testdata --root .. --static` | 纯 Go 造数注册表只读目录快检与模板基线定制提示 |
| `atom-test-system` | `go -C .dev-tools run ./cmd/verify-test-system --root ..` | 测试与治理体系全量硬规范元自检（含 `SIZE-01`、`CI-01/02`、`TPL-01`、`ISO-02`） |
| `atom-version-check` | `node scripts/bump-app-version.mjs --check` | 应用版本号一致性 |
| `atom-test-devtools` | `go -C .dev-tools test -count=1 ./...` | 纯 Go 治理底座与全部 `cmd/*` 原子自测 |
| `atom-test-go` | `go -C backend-go test -count=1 ./...` | Go 本地侧车单测 |
| `atom-test-rust` | `node .dev-tools/general-verification-tools/verify-app-lint/run.mjs --rust-test` | Rust 桌面外壳单测（复用 schema 与 MAX_PATH 零污染保护） |
| `atom-test-build` | `pnpm run test:build` | 构建脚本单测 |
| `atom-test-unit` | `pnpm run test:unit` | 常规 Vitest 单测（排除属性测试） |
| `atom-test-property` | `pnpm run test:property` | `fast-check` 领域纯函数属性测试 |
| `atom-test-app-plugins` | `node --test ".dev-tools/common/node-cdp/**/*.test.mjs" ...` | 原生 CDP 底座、`dev-preview`、`eucli-mock-box`、客户端造数器与全部应用验证插件离线单测 |
| `atom-verify-isolation` | `go -C .dev-tools run ./cmd/verify-isolation --root ..` | 纯 Go 底座隔离会话与孙进程树清零验收 |
| `atom-verify-testdata` | `go -C .dev-tools run ./cmd/verify-testdata --root ..` | 纯 Go 底座造数确定性指纹与安全回收验收 |
| `atom-verify-repro-build` | `go -C .dev-tools run ./cmd/verify-repro-build --root .. --module-dir backend-go --pkg . --probe-arg --help` | `backend-go` 侧车双独立缓存逐字节 SHA-256 可复现构建验收 |
| `atom-verify-benchmark` | `go -C .dev-tools run ./cmd/verify-benchmark --root ..` | 底座性能基准与基线回归验收 |
| `atom-app-isolation` | `node .dev-tools/general-verification-tools/verify-app-isolation/run.mjs` | 真实侧车与桌面双开隔离自检：锁冲突、端口冲突、参数优先级与停机清零 |
| `atom-app-testdata` | `node .dev-tools/general-verification-tools/verify-app-testdata/run.mjs` | 客户端测试数据真机验收：真实本地侧车 IPC、冻结样本反证与 `clean` 安全回收 |
| `atom-ui-light` | `node .dev-tools/general-verification-tools/verify-ui-light/run.mjs` | 轻量档界面自动化验收（原生 CDP） |
| `atom-ui-workspace` | `node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs` | 主工作区全流程界面验收（`eucli-mock-box` + 原生 CDP） |
| `atom-ui-property` | `node .dev-tools/general-verification-tools/verify-ui-property/run.mjs` | 界面随机交互属性探索（原生 CDP） |
| `atom-e2e-with-box` | `node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs` | 真实 `eucli-box` + `eucli-studio` 双端自动 E2E 验收（原生 CDP） |
| `atom-desktop-silent` | `node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs` | 完整静默实机档桌面验收（原生 WebView2 CDP） |
| `dev-preview` | `node .dev-tools/dev-preview/run.mjs` | 本地隔离预览启动器（详情见 [`.dev-tools/dev-preview/README.md`](../.dev-tools/dev-preview/README.md)） |
| `testdata-list` | `node .dev-tools/eucli-testdata/cli.mjs list` | 列出客户端测试数据生成器当前挂载的全部预设与主题 |
| `atom-bench-render` | `node bench/run-bench.mjs` | 真实 Chromium 渲染基准 |
| `atom-test-perf` | `pnpm run test:perf` | 性能基准测试 |
| `ci-status` | `gh run list --limit 5` | 查看最近 5 次云端 CI 运行状态 |
| `ci-watch` | `gh run watch --interval 30 --exit-status` | 以 30 秒间隔轮询云端 CI 并透传退出码 |
| `ci-logs-sync` | `go -C .dev-tools run ./cmd/ci-logs --root ..` | 增量拉取最近 100 次云端测试与发版完整日志、作业耗时与汇总索引 |

### 自由叠层封装

| 封装 | 包含动作与调度 | 用途 |
| --- | --- | --- |
| `verify-static-readonly` | `--parallel` 有界并发：`atom-static-lint`、`atom-secret-scan`、`atom-doc-check`、`atom-verify-ssot`、`atom-verify-lint-baseline`、`atom-verify-timeout-baseline`、`atom-verify-testdata-static`、`atom-test-system`、`atom-version-check` | 全量只读静态门禁、密钥扫描、文档一跳门禁、基线与元自检、版本一致性（默认本机） |
| `verify-static` | `verify-static-readonly` → `atom-app-lint` | 全量静态门禁：先并行跑只读检查，再串行执行需写临时占位的桌面静态检查（默认本机） |
| `verify-unit` | `atom-test-devtools` → `atom-test-go` → `atom-test-rust` → `atom-test-build` → `atom-test-unit` → `atom-test-property` → `atom-test-app-plugins` | 全量单测、底座自测、插件离线单测与属性测试（默认本机） |
| `verify-ui-fast` | `atom-ui-light` → `atom-ui-workspace` → `atom-ui-property` | 轻量档连接窗口验收、主工作区全流程验收与随机交互探索 |
| `verify-fast` | `verify-static` → `verify-unit` | 本地快速全量静态与单测闭环（默认本机） |
| `verify-placeholders` | `--parallel` 有界并发：`atom-verify-data-migration`、`atom-verify-build-cache`、`atom-verify-path-centralization`、`atom-verify-visual-tokens` | 运行保留的定制占位入口并输出核查指引 |
| `verify-instances` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 全量真机实例验收（未提交/未推送时拦截并提示） |
| `verify-instances-local` | `atom-verify-isolation` → `atom-verify-testdata` → `atom-verify-repro-build` → `atom-verify-benchmark` → `verify-placeholders` → `atom-app-isolation` → `atom-app-testdata` → `verify-ui-fast` → `atom-desktop-silent` | 纯本机兜底与 Windows 云端 CI 实际执行的真实自隔离多实例与可复现构建验收 |
| `verify-all` | `ci-route`（默认路由至云端 `ci.yml`） | 默认接管/触发云端 `ci.yml` 整仓全量验收（复用已有结果或按 30 秒间隔接管） |
| `verify-all-local` | `verify-static` → `verify-unit` → `verify-instances-local` | 纯本机兜底的整仓完整验收（静态 + 全量单测 + 全链路真机实测） |

两种运行方式分工清晰：`go -C .dev-tools run ./cmd/run-actions --root ..` 是本仓内置的纯 Go 跨平台动作执行器（与 GitHub Actions 云端 CI 共享同一入口，失败即停并透传退出码）；`eucli-run` 则是外部工作区级分发器 CLI，用于在多仓工作区中统一调度各仓库的 `eucli-run.json`：

| 命令 | 用途 |
| --- | --- |
| `go -C .dev-tools run ./cmd/run-actions --root .. --list` | 查看全部可用动作名 |
| `go -C .dev-tools run ./cmd/run-actions --root .. verify-static` | 全量静态门禁、密钥扫描、文档一跳门禁、基线与元自检、版本一致性 |
| `go -C .dev-tools run ./cmd/run-actions --root .. verify-unit` | 全量单测、底座自测、应用插件自测与属性测试 |
| `go -C .dev-tools run ./cmd/run-actions --root .. verify-fast` | 本地快速全量静态与单测闭环 |
| `go -C .dev-tools run ./cmd/run-actions --root .. verify-instances` | 默认路由到云端 `ci.yml` 执行全量真机实例验收 |
| `go -C .dev-tools run ./cmd/run-actions --root .. verify-instances-local` | 纯本机兜底：全量真机实例与可复现构建验收 |
| `go -C .dev-tools run ./cmd/run-actions --root .. package` | 正式编译并装配 Windows 商店基础成品包（zip） |
| `go -C .dev-tools run ./cmd/run-actions --root .. ci-status` | 查看最近 5 次云端 CI 运行状态（`gh run list --limit 5`） |
| `go -C .dev-tools run ./cmd/run-actions --root .. ci-watch` | 以 30 秒间隔轮询云端 CI 并透传退出码（`gh run watch --interval 30 --exit-status`） |
| `eucli-run run eucli-studio verify-fast` | 外部工作区分发器调用示例：本地快速闭环 |
| `eucli-run run eucli-studio verify-all` | 外部工作区分发器调用示例：默认路由到云端 `ci.yml` 执行整仓全量验收 |
| `eucli-run run eucli-studio verify-all-local` | 外部工作区分发器调用示例：纯本机兜底整仓全量验收 |

### 属性测试

代码层属性测试使用独立配置 `vitest.property.config.ts`，只跑 `src/**/*.property.test.ts`；默认种子 `20261210`，覆盖种子复现可用 `PROPERTY_SEED=<seed>` 覆盖。界面层属性探索由 `atom-ui-property` 以固定种子驱动真实页面随机交互，失败时输出最小复现种子与完整动作轨迹。两层细节见 [verify-ui-property/README.md](../.dev-tools/general-verification-tools/verify-ui-property/README.md)。

### 双档界面验收

| 档位 | 原子 | 拉起方式 | 验证重点 |
| --- | --- | --- | --- |
| 轻量档 | `atom-ui-light` | 隔离 Vite 开发服务器 + 真实 Go 本地侧车 + 无头 Chromium/Edge 原生 CDP | 秒级界面交互、启动握手与配置落盘回环 |
| 完整静默实机档 | `atom-desktop-silent` | 真实 Tauri 桌面客户端 + 同级本地侧车 + 真机 WebView2 原生 CDP | 静默隐藏、Tauri 运行时、真实侧车握手与退出后进程树/端口回收 |

两档互补：轻量档覆盖高频界面回归，完整档覆盖桌面外壳与真机协议接入。

## Windows 云端 CI 与分支协作流

仓库通过 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) 在 GitHub Actions `windows-latest` 上运行薄外壳云端验证（直接调用 `go -C .dev-tools run ./cmd/run-actions --root ..`）：

- **云端自动执行**：
  - 主工作流 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)（同时也是 `verify-all` / `verify-instances` 经 `ci-route` 的默认路由目标）：依次执行 `verify-static` → `verify-unit` → `package`（Windows 正式编译、元数据核验与成品 zip 打包）→ `verify-instances-local`（`runner.os == 'Windows'`，执行底座自隔离/造数/可复现构建/基准、应用双实例隔离、客户端造数真机、经 `verify-ui-fast` 执行 `verify-ui-light` / `verify-ui-workspace` / `verify-ui-property` 以及静默桌面实机，避免触发 `ci-route` 防递归守卫），并上传 14 天构建产物 `eucli-studio-windows`。
  - 平级跨仓工作流 [`.github/workflows/e2e-with-box.yml`](../.github/workflows/e2e-with-box.yml)：在 PR/push 时与 `ci.yml` 并行触发，于 `windows-latest` 上联合检出 `eucli-box` 编译真实二进制运行双端自动 E2E（`verify-box-e2e`），并支持通过手动 `workflow_dispatch` 传入可选输入 `box_ref`（默认 `main`，可填分支、标签或提交 SHA）指定联测版本。
  - 独立轻量工作流 [`.github/workflows/doc-check.yml`](../.github/workflows/doc-check.yml)：调用 `eucli-doc-manager` 共享可复用工作流在十余秒内完成严格文档体检（纯 `**/*.md` 文档变更自动跳过重型 `ci.yml` 与 `e2e-with-box.yml`）。
- **零外部租约依赖**：全部真实实例验收基于仓内 `.dev-tools/common/`（纯 Go `localinst` + Node `node-cdp`）零依赖底座与原生 CDP，在本地与 GitHub Actions `windows-latest` 上使用同一入口。

推荐日常协作流程：

```powershell
# 1. 从最新 main 开独立开发分支（main 保持干净，不直接提交）
git switch main
git pull --ff-only
git switch -c feat/your-feature

# 2. 本地改完后推分支，自动触发云端 Windows CI 全检与打包
#    推送 feat/**、fix/**、chore/**、ci/** 会自动触发工作流
git push -u origin feat/your-feature
go -C .dev-tools run ./cmd/run-actions --root .. ci-status
go -C .dev-tools run ./cmd/run-actions --root .. ci-watch

# 3. 确认云端全绿后发起 PR 合入 main 并删除分支
gh pr create --base main --head feat/your-feature
```

<!-- edm-dep: eucli-run.json @ 2f0c1b04876b -->
<!-- edm-dep: package.json @ 4cf94ec17647 -->
<!-- edm-dep: fw-app.json @ 5a4ff2b1a44b -->

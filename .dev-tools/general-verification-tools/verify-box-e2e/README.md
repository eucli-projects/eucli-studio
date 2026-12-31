> 归属：[长期验证原子](../README.md)

# verify-box-e2e：真实 `eucli-box` + `eucli-studio` 双端自动 E2E 验收原子

`verify-box-e2e` 在单一仓内隔离会话 `.dev-tools/common/node-cdp/` 内同时拉起 **真实 `eucli-box` 业务端**、**轻量本地 OpenAI 兼容模拟大模型**、**自包含 Go 模拟供应商插件（`mock-provider-plugin/`）**、**真实 `eucli-studio` `backend-go` 侧车 + Vite 桥接** 与 **无头 Chromium/Edge 原生 CDP**，端到端验证两端真实协议协作、API/插件双模式供应商与供应商插件管理、流式对话及落盘持久化。

## 运行前提与选项（零硬编码宿主路径）

真实 `eucli-box` 二进制严格按以下优先级解析，全部未提供时快速失败并给出明确指引：

1. `--box-bin <path>`（CLI 参数）
2. `EUCLI_BOX_BIN`（环境变量）
3. `--box-repo <dir>` 或 `EUCLI_BOX_REPO`（在隔离临时目录现场执行 `go build ./cmd/eucli-box`）

其他常用参数与环境约束：

- `--backend-exe <path>`：复用已编译的 `eucli-studio-backend[.exe]` 侧车；缺省在临时隔离会话内通过 Go 现场编译。
- `FAST_WINDOW_CDP_BROWSER`：当本机自动探测不到或需显式指定无头浏览器时，覆盖 Chromium / Microsoft Edge 可执行文件路径。
- Go 工具链：运行本原子需本机可用 Go（用于现场编译 `mock-provider-plugin/`，以及未传 `--backend-exe` / `--box-bin` 时编译侧车或 `eucli-box`）。
- **版本兼容性门禁**：启动真实 `eucli-box` 后会携带仓根 `release.json` 中的 `eucliBoxCompatibility`（`[minimumVersion, maximumVersionExclusive)`）请求 `/api/release`，若目标 `eucli-box` 版本落在适用范围之外会立即快速失败。

```powershell
# 直调原子脚本（指定真实 eucli-box 二进制或源码仓）
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-bin <path-to-eucli-box.exe>
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-bin <path-to-eucli-box.exe> --backend-exe <path-to-backend.exe>
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-repo <path-to-eucli-box-repo>

# 或预设环境变量后经仓根动作执行器运行
$env:EUCLI_BOX_BIN = "<path-to-eucli-box.exe>"
go -C .dev-tools run ./cmd/run-actions --root .. atom-e2e-with-box

# 运行离线单元测试
go -C .dev-tools run ./cmd/run-actions --root .. atom-test-app-plugins
```

## 覆盖的端到端链路

1. **真实 `eucli-box` 冷启动、版本门禁与插件导入**：把目标 `eucli-box` 复制/编译到隔离运行目录（避免在调用方二进制旁生成 `programs/`），在全新临时数据目录启动并校验 `service-profile.json` 与 `/api/release` 版本兼容就绪；在隔离临时目录现场编译 `mock-provider-plugin/` 并打包 ZIP，经 `POST /api/provider-plugins/import` 导入并等待激活，随后通过真实 HTTP API 配置 API 模式供应商（指向本地模拟上游）、`provider_plugin` 模式供应商（经真实 `POST /api/providers/{id}/models/refresh` 发现并登记模型）、角色与初始会话。
2. **连接真实 `eucli-box` 进入工作区**：在浏览器连接表单提交真实地址与访问 Key，进入主工作区并自动处理首次工具工作目录引导弹窗。
3. **核验双模式供应商、供应商插件与角色渲染**：
   - 在设置页「供应商管理」核验真实 API 模式供应商与真实 `provider_plugin` 模式供应商同时渲染，并切换查看插件模式供应商详情与已登记模型；
   - 在设置页「供应商插件管理」核验来自真实 `eucli-box` 的已安装模拟供应商插件（名称与版本号）正常渲染；
   - 在「角色」浏览模态窗确认真实角色渲染并进入会话。
4. **双端流式对话与真实持久化**：浏览器发送消息 → `backend-go` → 真实 `eucli-box` → 模拟 OpenAI SSE 上游 → 流式回复回传浏览器渲染；刷新页面（`ignoreCache: true`）验证对话从真实 `eucli-box` 持久恢复。
5. **双端会话分支视图切换与运行落点**：基于真实 `eucli-box` 线格式（无 `branching` 字段）验证首轮重新回复切入新分支、首轮同级分支按钮（上一个/下一个分支）切换、分支树点选中间节点回退、分叉发送跟随新枝、多分支末尾续发显式透传 `parentMessageId` 不串枝，以及删除末尾节点退回父节点。
6. **零异常与零污染回收**：断言 0 未预期控制台错误、0 未捕获异常；彻底停止浏览器、`dev-web-harness`、真实 `eucli-box`（及其托管插件子进程）与模拟上游，硬核验端口关闭、哨兵主目录全空与源码工作区零污染。

## 云端 CI 工作流

独立跨仓工作流 [`.github/workflows/e2e-with-box.yml`](../../../.github/workflows/e2e-with-box.yml) 在 PR/push 时与 `ci.yml` 并列运行，于 `windows-latest` 上联合检出 `eucli-studio` 与 `eucli-projects/eucli-box`，现场编译真实 `eucli-box.exe` 并执行 `node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-bin ...`；同时支持手动 `workflow_dispatch` 传入可选输入 `box_ref`（默认 `main`，可指定 `eucli-box` 分支、标签或提交 SHA）。

<!-- edm-dep: .dev-tools/general-verification-tools/verify-box-e2e/run.mjs @ ef99552d7cab -->
<!-- edm-dep: .dev-tools/general-verification-tools/verify-box-e2e/box-runner.mjs @ 2f492f2ab37c -->
<!-- edm-dep: .github/workflows/e2e-with-box.yml @ 2f492f2ab37c -->

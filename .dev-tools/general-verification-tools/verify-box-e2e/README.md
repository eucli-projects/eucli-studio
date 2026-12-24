> 归属：[长期验证原子](../README.md)

# verify-box-e2e：真实 `eucli-box` + `eucli-studio` 双端自动 E2E 验收原子

`verify-box-e2e` 在单一仓内隔离会话 `.dev-tools/common/localinst/` 内同时拉起 **真实 `eucli-box` 业务端**、**轻量本地 OpenAI 兼容模拟大模型**、**真实 `eucli-studio` `backend-go` 侧车 + Vite 桥接** 与 **无头 Chromium/Edge 原生 CDP**，端到端验证两端真实协议协作、流式对话与落盘持久化。

## 运行（零硬编码宿主路径）

真实 `eucli-box` 二进制严格按以下优先级解析，全部未提供时快速失败并给出明确指引：

1. `--box-bin <path>`（CLI 参数）
2. `EUCLI_BOX_BIN`（环境变量）
3. `--box-repo <dir>` 或 `EUCLI_BOX_REPO`（在隔离临时目录现场执行 `go build ./cmd/eucli-box`）

```powershell
# 指定已编译的 eucli-box 可执行文件
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-bin <path-to-eucli-box.exe>

# 或指定 eucli-box 源码仓自动编译并执行
node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs --box-repo <path-to-eucli-box-repo>

# 运行离线单元测试（二进制解析优先级与 OpenAI SSE 模拟上游）
node scripts/run-eucli-actions.mjs atom-test-box-e2e
```

## 覆盖的端到端链路

1. **真实 `eucli-box` 冷启动与就绪**：把目标 `eucli-box` 复制/编译到隔离运行目录（避免在调用方二进制旁生成 `programs/`），在全新临时数据目录启动并校验 `service-profile.json` 与 `/api/release` 兼容就绪；通过真实 HTTP API 配置指向本地模拟上游的供应商、角色与初始会话。
2. **连接真实 `eucli-box` 进入工作区**：在浏览器连接表单提交真实地址与访问 Key，进入主工作区并自动处理首次工具工作目录引导弹窗。
3. **核验真实业务端数据**：在设置页「供应商管理」确认真实供应商渲染，在「主页」确认真实角色渲染并进入会话。
4. **双端流式对话与真实持久化**：浏览器发送消息 → `backend-go` → 真实 `eucli-box` → 模拟 OpenAI SSE 上游 → 流式回复回传浏览器渲染；刷新页面（`ignoreCache: true`）验证对话从真实 `eucli-box` 持久恢复。
5. **零异常与零污染回收**：断言 0 未预期控制台错误、0 未捕获异常；彻底停止浏览器、`dev-web-harness`、真实 `eucli-box` 与模拟上游，硬核验端口关闭、哨兵主目录全空与源码工作区零污染。

## 云端 CI 工作流

独立工作流 [`.github/workflows/e2e-with-box.yml`](../../../.github/workflows/e2e-with-box.yml) 在 `windows-latest` 上并列检出 `eucli-studio` 与 `eucli-projects/eucli-box`（`main`），现场编译真实 `eucli-box.exe` 并执行本原子。

<!-- edm-dep: .dev-tools/general-verification-tools/verify-box-e2e/run.mjs @ 97f45709195e -->
<!-- edm-dep: .dev-tools/general-verification-tools/verify-box-e2e/box-runner.mjs @ 97f45709195e -->
<!-- edm-dep: .github/workflows/e2e-with-box.yml @ 73e6bec22c34 -->

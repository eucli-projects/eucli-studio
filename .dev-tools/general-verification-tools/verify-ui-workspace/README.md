> 归属：[长期验证原子](../README.md)

# verify-ui-workspace：主工作区全流程界面自动化验收原子

`verify-ui-workspace` 在仓内隔离底座 `.dev-tools/common/node-cdp/` 中拉起确定性模拟业务端 [eucli-mock-box](../../eucli-mock-box/README.md)、真实 `backend-go` 本地侧车与 `scripts/dev-web-harness.mjs`，使用无头 Chromium/Edge 经原生 CDP 驱动 `eucli-studio` 真正进入主工作区完成完整业务交互闭环。

## 运行前提

- **Node.js 22+**（原生 ESM、内置 `node --test` 与 `fetch`）。
- **Go 工具链**（用于在隔离临时目录现场编译 `backend-go` 侧车；若传入 `--backend-exe <path>` 复用既有侧车二进制，则可跳过编译）。
- **Chromium / Microsoft Edge**（用于无头原生 CDP 驱动；默认自动探测本机浏览器，也可通过环境变量 `FAST_WINDOW_CDP_BROWSER` 显式指定可执行文件路径）。

## 运行

```powershell
# 通过仓根动作执行器运行
go -C .dev-tools run ./cmd/run-actions --root .. atom-ui-workspace

# 直调原子脚本（可复用已编译侧车二进制）
node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs
node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs --backend-exe <path>

# 运行应用验证插件离线单元测试
go -C .dev-tools run ./cmd/run-actions --root .. atom-test-app-plugins
```

## 覆盖的核心验收流

1. **迁移进度遮罩与自动进入工作区**：`eucli-mock-box` 以 `migrating` 态（`2/5, 40%`）启动，连接后核验迁移进度卡片显示并留证截图；推进进度至 `4/5, 80%` 验证实时刷新；完成迁移后验证遮罩自动消失并进入主工作区（无需手动刷新）。
2. **设置页双模式供应商与供应商插件核验**：打开「设置 → 供应商管理」验证 API 模式（`Mock OpenAI API`）与插件模式（`Mock Zen Free`）双供应商渲染及详情面板切换；打开「供应商插件管理」验证已装插件（`Mock Zen Provider Plugin`）正常渲染。
3. **主页工作台与角色记忆模态窗导航**：点击顶栏「主页」验证动效主页工作台渲染，打开「角色」无顶底栏模态窗核验双角色渲染、下钻与失焦关闭后位置记忆，随后进入默认测试助手会话。
4. **流式对话与刷新持久化**：在输入框发送测试消息，核验经真实 `/ws/events` 通道流式推送的助手回复完整上屏并保存截图；刷新页面（`ignoreCache: true`）后核验用户消息与助手回复持续保留。
5. **运行中插话全链路交互**：在流式回复进行中连续排入多条插话，核验排队插话条实时展示与单条撤销；回合完成后核验剩余插话按序消费并触发新一轮回复；取消运行后核验未消费插话自动回填回输入框草稿且队列清空。
6. **零异常与零污染回收**：断言 0 未预期 `console.error`、0 未捕获异常；退出后硬核验所有监听端口关闭、哨兵主目录全空、源码工作区零污染。

<!-- edm-dep: .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs @ ee183364d2e9 -->
<!-- edm-dep: .dev-tools/common/studio-cdp.mjs @ ee183364d2e9 -->

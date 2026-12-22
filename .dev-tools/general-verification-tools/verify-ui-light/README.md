> 归属：[长期验证原子](../README.md)

# verify-ui-light：轻量档界面自动化验收原子

`verify-ui-light` 是 `eucli-studio` 的**轻量档界面自动化验收原子**：不启动桌面壳、不依赖发版构建，基于仓内零依赖底座 `.dev-tools/common/localinst/` 秒级拉起隔离的 Vite 开发服务器与真实 `backend-go` 本地侧车，由无头 Chromium/Edge 经原生 CDP 驱动真实页面完成连接窗口的交互回环。全程无弹窗、不污染源码工作区，退出即回收浏览器进程、端口与临时产物。

## 运行

在仓库根直接执行：

```text
node .dev-tools/general-verification-tools/verify-ui-light/run.mjs
```

可选参数：

```text
node .dev-tools/general-verification-tools/verify-ui-light/run.mjs --backend-exe <path>
```

- 传入 `--backend-exe` 且文件存在、体积大于 0 时，直接使用该侧车。
- 未传入或路径无效时，在隔离临时目录现场执行 `go -C backend-go build` 编译最新侧车，结束后清理。

## 前置依赖

| 依赖 | 用途 |
| --- | --- |
| Chromium / Edge（原生 CDP） | 无头浏览器驱动；可用 `FAST_WINDOW_CDP_BROWSER` 指定路径 |
| Go 工具链 | 未指定 `--backend-exe` 时现场编译 `backend-go` 侧车 |
| Node.js 22+ 与仓库依赖 | 运行原子脚本、原生 WebSocket/fetch 与 Vite 开发服务器 |

## 覆盖的 5 项检查

1. **开发桥接端点与侧车连通**：`GET /__studio_dev_endpoint` 返回 200、`Cache-Control` 含 `no-store`、`url` 为本机 WebSocket 地址、`token` 非空、`dataDir` 与隔离会话数据目录一致。
2. **真实启动链路与页面挂载**：从「正在连接」稳定过渡到连接表单态，断言 `#eucliConnectTitle` 包含「连接 eucli-box」，`.releaseFacts` 渲染 `package.json` 客户端版本与 `release.json` 声明的本体适用范围，证明界面已经由真实 WebSocket 完成 `bootstrap` 握手。
3. **表单交互与访问 Key 显隐**：清空 `#eucliBoxUrl` 后提交按钮禁用；填入测试地址与 Key 后启用；`#eucliBoxKey` 默认 `password`，切换按钮可显示为 `text` 并再次隐藏。
4. **真实落盘回环**：提交连接配置触发真实 `backend-go` 连接尝试（测试地址 `http://127.0.0.1:1` 必然失败），等待失败提示与按钮退出「连接中…」；刷新页面后 `#eucliBoxUrl` 仍为测试地址，证明配置经侧车真实写入隔离数据目录。
5. **控制台洁净、截图留证与零污染回收**：检查 `console error`（仅过滤 `127.0.0.1:1` 不可达日志与 Emotion 开发期 `:nth-child` 提示）与页面未捕获异常；保存截图（> 1KB）与结构化报告；停机后断言端口关闭、哨兵用户主目录全空、源码工作区零变化。

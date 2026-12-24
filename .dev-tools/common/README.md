> 归属：[开发工具](../README.md)

# common：仓内自隔离与原生 CDP 共享底座

本目录存放 `eucli-studio` 开发与验证工具共用的零第三方依赖 Node ESM 共享模块（产品源码不依赖本目录）。

## `localinst/` 模块组成

- `paths.mjs`：跨平台规范路径比较、包含关系判定与目录定位；
- `ports.mjs`：本地回环空闲端口预占与停机后端口关闭核验；
- `sentinel.mjs`：构造临时哨兵主目录环境变量，停机后硬核验零越界写入；
- `git-guard.mjs`：记录仓库状态快照与禁止落盘目录检查（如 `data`、`webview2`、`webview2-dev-console`），确保源码树零污染；
- `process.mjs`：跨平台子进程托管、Win32 进程树彻底回收与残留进程排查；
- `session.mjs`：将隔离目录、哨兵环境、端口池与工作区守卫封装为统一隔离会话生命周期；
- `cdp.mjs`：基于 Node 22+ 原生 `fetch` / `WebSocket` 的零依赖 CDP 驱动，支持无头 Chromium/Edge 轻量界面验收与 Tauri WebView2 桌面实机挂载；
- `index.mjs`：统一导出入口。

## `studio-cdp.mjs` 工作区界面驱动复用模块

- 汇总 `eucli-studio` 侧车编译/复用、开发桥接探测、连接表单、迁移进度遮罩断言、设置页（供应商与插件）、主页角色导航及流式对话持久化等原生 CDP 复用步骤，供 `verify-ui-workspace` 与 `verify-box-e2e` 共同复用。

## 自测

```powershell
node scripts/run-eucli-actions.mjs atom-test-localinst
```

<!-- edm-dep: .dev-tools/common/localinst/index.mjs @ 3f225646949c -->
<!-- edm-dep: .dev-tools/common/studio-cdp.mjs @ 97f45709195e -->

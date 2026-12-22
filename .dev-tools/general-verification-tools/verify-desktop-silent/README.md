> 归属：[长期验证原子](../README.md)

# verify-desktop-silent：完整静默实机档桌面验收原子

面向 `eucli-studio` 完整桌面链路的一次性自动化验收：基于仓内零依赖底座 `.dev-tools/common/localinst/` 在临时隔离目录内复制独立运行副本，通过 `--instance` / `--data-dir` / `--cdp-port` / `--fw-launched --fw-action hide` 静默拉起真实 Tauri 客户端（同时毒化 `WEBVIEW2_USER_DATA_FOLDER` 验证窗口级隔离），由原生 CDP 直连真机 WebView2 完成运行时检查与证据采集；退出后核验残留进程清零、CDP 端口关闭、哨兵主目录全空且源码仓零污染。

## 与轻量档的分工

| 原子 | 拉起方式 | 浏览器驱动 | 验证重点 |
| --- | --- | --- | --- |
| `verify-ui-light` | 隔离 Vite 开发服务器 + 真实本地侧车 | 无头 Chromium/Edge 原生 CDP | 秒级界面交互、配置落盘回环 |
| `verify-desktop-silent` | 真实 Tauri 桌面客户端 + 同级本地侧车 | 真机 WebView2 原生 CDP | 静默隐藏、Tauri 运行时、真实侧车握手 |

## 运行

在仓库根执行：

```text
node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs
node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs --app-dir <桌面应用包目录>
node .dev-tools/general-verification-tools/verify-desktop-silent/run.mjs --build-if-missing
```

### 桌面应用包发现规则

1. `--app-dir <dir>`：显式指定，目录必须同时包含 `eucli-studio-app.exe` 与 `eucli-studio-backend.exe`。
2. 未指定时依次查找仓库根的 `dist-app/v5-windows/package`、`dist-app/v5-windows-dev/package`。
3. 都找不到且带 `--build-if-missing` 时执行 `pnpm run build:app:dev`，再取 `dist-app/v5-windows-dev/package`。

### 前置条件

- Windows（静默窗口与 WebView2 隔离核验使用 PowerShell/CIM 与 Win32 窗口枚举）。
- Node.js 22+（原生 `WebSocket` 与 `fetch`）。

## 6 项验收点

1. **WebView2 CDP 端点与页面目标**：`/json/version` 返回 `Browser` 与 `webSocketDebuggerUrl`；`/json/list` 出现类型为 `page` 且指向 `tauri.localhost` 或 `http://127.0.0.1` 的目标。
2. **静默隐藏窗口硬验收**：按隔离副本目录精确定位 `eucli-studio-app.exe`，断言进程存活、无可见应用窗口、`Tauri Window` 未可见、且 `MainWindowHandle` 为 0 或仅指向 Tao/IME 基础设施窗口。
3. **WebView2 与单实例状态隔离**：断言 `msedgewebview2.exe` 的 `--user-data-dir` 严格落在 `<dataDir>/webview2`、毒化 `WEBVIEW2_USER_DATA_FOLDER` 未被创建、`single-instance.json` 收口于 `<dataDir>/single-instance.json`。
4. **Tauri 运行时与本地侧车联调**：原生 CDP 断言 `typeof window.__TAURI_INTERNALS__ === 'object'`、`#eucliConnectTitle` 渲染「连接 eucli-box」、`.releaseFacts` 渲染真实客户端版本、表单输入框可交互，且 0 console.error / 0 未捕获异常。
5. **证据留存**：报告写入隔离会话留证目录的 `verify-desktop-silent.report.json`，并尝试采集 `desktop-silent.png`（隐藏窗口下不可用时记录 `skippedReason`）。
6. **停机清零与零污染**：停止后断言本次会话目录相关残留进程为 0、CDP 端口关闭、哨兵用户主目录全空、源码工作区 `git status` 零变化。

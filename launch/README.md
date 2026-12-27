> 归属：[仓库总入口](../README.md)

# launch：启动配置与自隔离参数

让同一个 App 在一台机器上同时跑多份、互不干扰，无需任何外部租约服务。

## 文件

- `launch.example.json`：示例，进 git。花括号里的是占位，开分支时由 `eucli-cf` 替换成这个分支的值。
- `launch.local.json`：真正生效的那份，不进 git。开分支时自动生成；手工使用时把示例复制过来，把占位换成实际的值。

## 参数与优先级

桌面壳与 Go 侧车严格遵循 **`CLI > Env > launch.local.json > 默认值`**，任何非法取值都会在启动期当场报错退出，不静默回落默认值：

| 项 | CLI | 环境变量 | `launch.local.json` | 不写时 |
|---|---|---|---|---|
| 实例名 | `--instance <id>` | `EUCLI_STUDIO_INSTANCE` | `instance` | 默认程序标识 |
| 实例根目录 | `--data-dir <absPath>` | `EUCLI_STUDIO_DATA_DIR` | `dataDir` | 程序本体旁边 |
| 侧车端口 | `--backend-port <0\|1024-65535>` | `EUCLI_STUDIO_BACKEND_PORT` | `backendPort` | `0`（动态端口） |
| WebView2 CDP 端口 | `--cdp-port <1024-65535>` | `EUCLI_STUDIO_CDP_PORT` | `cdpPort` | 不开启 CDP |
| 前端开发端口 | — | `EUCLI_STUDIO_DEV_SERVER_PORT` | `devServerPort` | `1431` |

当显式指定 `--data-dir` / `EUCLI_STUDIO_DATA_DIR` / `dataDir` 时：
- 应用数据落在 `<dataDir>/data`（性能日志位于 `<dataDir>/data/perf-logs`）；
- WebView2 内核数据目录通过 Tauri 窗口级 `data_directory` 显式绑定到 `<dataDir>/webview2`（并主动清除继承的 `WEBVIEW2_USER_DATA_FOLDER`）；
- 单实例协调状态 `single-instance.json` 收口于 `<dataDir>/single-instance.json`，绝不越界写入宿主机 `%LOCALAPPDATA%`；
- Go 侧车（`eucli-studio-backend`）支持 `-data-dir` / `-token` / `-port`（`CLI > Env > 默认值`，对应 `FW_APP_DATA_DIR` / `FW_APP_SESSION_TOKEN` / `FW_APP_PORT`），在数据目录内持有排他文件锁 `.eucli-studio.lock`（冲突时立即以 `EUCLI_STUDIO_DATA_DIR_IN_USE` 非零退出），并在端口冲突时显式失败退出。

## 生效路径

- `pnpm run build:resources`（开发启动与开发构建都会执行）把 `launch.local.json` 复制到开发程序本体旁边；本地没有这份文件时，同时清掉本体旁边残留的旧副本。
- App 启动时只读本体旁边的这一份，再叠加环境变量与命令行参数，与从哪里启动无关。
- `pnpm run dev`（vite 配置）与 `pnpm run tauri:dev` 都按 `EUCLI_STUDIO_DEV_SERVER_PORT > launch.local.json > 1431` 对齐开发服务器端口。
- 正式发版包从不包含 `launch.local.json`。

## 自动化验证启动器

- `scripts/dev-web-harness.mjs`（轻量快检档）：通过 `--web-port` / `--data-dir` / `--temp-dir` / `--backend-exe` / `--vite-cache-dir` / `--backend-port` 拉起隔离的 Go 侧车与 Vite 开发服务器；仅在开发期注册只读 `/__studio_dev_endpoint`，正式构建与 Tauri 运行路径不经过该通道。
- `scripts/launch-desktop-silent.mjs`（完整静默实机档）：把已装配应用复制到临时目录，通过 `--instance` / `--data-dir` / `--cdp-port` / `--fw-launched --fw-action hide` 静默拉起桌面程序，不改写源应用目录。
- 上述启动器均由仓内零依赖底座 `.dev-tools/common/node-cdp/` 与各验证原子（[verify-app-isolation](../.dev-tools/general-verification-tools/verify-app-isolation/README.md)、[verify-desktop-silent](../.dev-tools/general-verification-tools/verify-desktop-silent/README.md) 等）统一驱动。

<!-- edm-dep: launch/launch.example.json @ 3ed4383d6b18 -->

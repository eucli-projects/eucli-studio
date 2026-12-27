> 归属：[应用验证插件](../README.md)

# verify-app-testdata：客户端测试数据生成器真机端到端验收

基于仓内零依赖隔离底座 `.dev-tools/common/node-cdp/` 创建临时隔离会话，把 `eucli-testdata` 生成的数据写入隔离目录，通过 `scripts/dev-web-harness.mjs` 拉起真实编译的 `backend-go` 本地侧车与 Vite 开发桥接，经真实 WebSocket IPC 逐项核验连接态、偏好投影、客户端状态与壁纸素材；再用冻结异常样本对真实侧车做反证，最后验证 `clean` 的安全回收、端口关闭、哨兵零越界与源码零污染。

## 前置条件

- Node 22+（使用原生全局 `WebSocket` 与 `fetch`）；
- Go 工具链可执行 `go -C backend-go build`；
- 仓库依赖已安装（`dev-web-harness.mjs` 需要 `node_modules/vite`）。

## 运行方式

在仓库根执行：

```text
node .dev-tools/general-verification-tools/verify-app-testdata/run.mjs
```

全部检查通过时退出码为 `0`，逐项打印 `PASS` 与最终汇总；任一失败以 `1` 退出并打印失败原因。

## 场景 A：仓内自隔离会话 + 真实本地侧车 IPC

1. 现场编译最新 `backend-go` 侧车到系统临时目录（`os.tmpdir()` 下独立目录，结束时彻底清理）。
2. 通过 `node-cdp` 创建独立隔离会话，向隔离 `dataDir` 写入两批测试数据：
   - `--preset connected-ready --box-url http://127.0.0.1:29999 --box-key td-e2e-verify-key`；
   - `--append --topics custom-inject --custom-json '{"clientState":{"e2eMarker":"verified-ok"}}'`。
3. 通过 `scripts/dev-web-harness.mjs` 拉起真实侧车与隔离 Vite 开发桥接（缓存落在隔离 `tempDir/vite-cache`），读取 `http://127.0.0.1:<webPort>/__studio_dev_endpoint` 取得侧车 WebSocket 地址、会话令牌与 `dataDir`。
4. 按 `backend-go/protocol.go` 的真实帧协议逐项断言：
   - `aiChat.healthCheck`：`status === "ok"` 且 `configured === true`；
   - `eucli.config.get`：`eucliBoxUrl`、`eucliBoxKey` 与生成参数一致，`eucliBoxDisconnected` 为 `false`（Go 侧 `omitempty` 缺失即 false），`projection.revision >= 2` 且 `roleFolders` 非空；
   - `aiChat.storageGet("client-state/preferences")`：合法 `{ ui, settings }`，不含 `providers` / `stickers`；
   - `aiChat.storageGet("client-state/tool-work-directory-prompted")`：`true`；
   - `aiChat.storageGet("client-state/e2eMarker")`：`"verified-ok"`；
   - `data/wallpapers/` 下恰好 2 张 PNG，文件名符合侧车约束且通过 PNG 魔数校验。
5. 停止隔离会话后断言所有已跟踪端口关闭、哨兵用户主目录全空、源码工作区 `git status` 零污染。

## 场景 B：冻结异常样本反证与 `clean` 回收

1. 在系统临时目录运行 `eucli-testdata generate --topics corrupt-and-legacy --json`。
2. 以 `-data-dir <tmp>/future-version` 启动真实侧车，断言进程非零退出且 stderr 明确报告「数据版本 999 高于当前程序支持的版本」。
3. 以 `-data-dir <tmp>/corrupt-config` 启动真实侧车，经健康检查门禁后调用 `eucli.config.get`，断言显式返回 JSON 解析错误，且 `eucli-studio-client-config.json` 的原损坏字节未被静默覆盖。
4. 执行 `eucli-testdata clean --out <tmp> --json`，断言 `ok: true`、`removed: true` 且目录彻底消失；并对普通目录反证 `clean` 显式拒绝。

## 备注

- 场景 A 刻意把连接地址指向不可达的 `127.0.0.1:29999`：本原子只验证客户端数据与本地侧车的真实读取链路，不依赖 eucli-box 在线；双实例手工联调见 [eucli-testdata README](../../eucli-testdata/README.md)。
- 壁纸核验使用文件魔数：真实壁纸读接口 `aiChat.imageRead` 属于业务链路，需要可用的 eucli-box 连接。

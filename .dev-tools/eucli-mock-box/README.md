> 归属：[开发工具](../README.md)

# eucli-mock-box：零依赖确定性 `eucli-box` 协议模拟服务端

`eucli-mock-box` 是面向 `eucli-studio` 界面自动化验证的纯 Node ESM、零第三方依赖模拟业务端，完整实现 `eucli-studio` 消费的 `eucli-box` HTTP 与 `/ws/events` 实时事件协议，用于让无头浏览器在不依赖外部大模型或真实业务端二进制的前提下真正进入主工作区。

## 模块组成

- `state.mjs`：确定性内存业务状态（版本与迁移阶段、API 模式与插件模式双供应商、已装供应商插件、双角色与初始会话、能力清单等）。
- `ws.mjs`：基于 Node 原生 `http.Server` 升级事件的零依赖 RFC 6455 WebSocket 编解码实现，承载 `/ws/events` 实时运行事件与会话变更推送。
- `http-utils.mjs`：HTTP JSON 读写、Bearer 鉴权校验与路由匹配辅助。
- `routes.mjs`：模拟 `eucli-box` 各业务端点路由分发处理器。
- `run-engine.mjs`：流式对话运行引擎，支持回合安全点批量消费插话队列并开启下一轮流式回复。
- `interjections.mjs`：运行中插话队列状态、HTTP CRUD 路由与取消退回事件实现。
- `server.mjs`：HTTP/WS 协议服务端与迁移期启动闸门（仅放行 `/api/release` 返回实时进度，拦截其余业务路由返回 `503`）及程序化/HTTP 触发平滑切换至 `ready`。
- `cli.mjs`：独立命令行启动入口，方便本地联调或独立运行。
- `index.mjs`：供验证原子导入的统一编程入口。

## CLI 参数与就绪输出

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--port <port>` | 监听端口（`0` 表示由系统自动分配空闲回环端口） | `0` |
| `--key <apiKey>` | HTTP `Authorization: Bearer <key>` 与 WS `?token=<key>` 访问 Key | `mock-box-local-key` |
| `--migrating` | 以数据迁移中状态启动（默认 `2/5, 40%`） | `false` |
| `--migrate-ms <ms>` | 迁移态自动转为 `ready` 的毫秒数（`0` 表示保持迁移态，需手动调用控制端点完成） | `0` |
| `--chunk-delay-ms <ms>` | 流式回复分片推送延迟毫秒数 | `25` |

CLI 就绪后会向 `stdout` 输出单行 JSON 握手载荷，便于外部驱动读取实际端口与凭据：

```json
{"type":"ready","baseUrl":"http://127.0.0.1:54321","wsUrl":"ws://127.0.0.1:54321/ws/events","port":54321,"apiKey":"mock-box-local-key","migrating":true}
```

## 迁移控制端点

除标准 `eucli-box` 协议路由外，服务端额外提供两个测试控制端点（当 `--key` 非空时同样要求携带 `Authorization: Bearer <key>`）：

- `POST /__mock/migration/progress`：合并更新当前启动/迁移状态字段（如 `stage`、`stepIndex`、`stepTotal`、`filesCompleted`、`filesTotal`、`percent`、`message`、`ready`），返回最新状态。
- `POST /__mock/migration/complete`：立即将服务切换为 `ready` 态，放行后续所有业务路由。

## 快速用法

```powershell
# 独立运行（以迁移态启动，1.5 秒后自动进入就绪态）
node .dev-tools/eucli-mock-box/cli.mjs --port 0 --key mock-box-local-key --migrating --migrate-ms 1500 --chunk-delay-ms 25

# 运行单元测试
node --test ".dev-tools/eucli-mock-box/tests/**/*.test.mjs"
```

<!-- edm-dep: .dev-tools/eucli-mock-box/index.mjs @ 97f45709195e -->
<!-- edm-dep: .dev-tools/eucli-mock-box/cli.mjs @ 97f45709195e -->

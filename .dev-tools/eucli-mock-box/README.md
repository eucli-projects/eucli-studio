> 归属：[开发工具](../README.md)

# eucli-mock-box：零依赖确定性 `eucli-box` 协议模拟服务端

`eucli-mock-box` 是面向 `eucli-studio` 界面自动化验证的纯 Node ESM、零第三方依赖模拟业务端，完整实现 `eucli-studio` 消费的 `eucli-box` HTTP 与 `/ws/events` 实时事件协议，用于让无头浏览器在不依赖外部大模型或真实业务端二进制的前提下真正进入主工作区。

## 模块组成

- `state.mjs`：确定性内存业务状态（版本与迁移阶段、API 模式与插件模式双供应商、已装供应商插件、双角色与初始会话、能力清单等）。
- `ws.mjs`：基于 Node 原生 `http.Server` 升级事件的零依赖 RFC 6455 WebSocket 编解码实现，承载 `/ws/events` 实时运行事件与会话变更推送。
- `server.mjs`：HTTP/WS 协议路由与流式对话运行引擎；支持迁移期启动闸门（仅放行 `/api/release` 返回实时进度，拦截其余业务路由返回 `503`）与程序化/HTTP 触发平滑切换至 `ready`。
- `cli.mjs`：独立命令行启动入口，方便本地联调或独立运行。
- `index.mjs`：供验证原子导入的统一编程入口。

## 快速用法

```powershell
# 独立运行（以迁移态启动，1.5 秒后自动进入就绪态）
node .dev-tools/eucli-mock-box/cli.mjs --migrating --migrate-ms 1500

# 运行单元测试
node --test ".dev-tools/eucli-mock-box/tests/**/*.test.mjs"
```

<!-- edm-dep: .dev-tools/eucli-mock-box/index.mjs @ 97f45709195e -->

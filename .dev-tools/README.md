> 归属：[仓库总入口](../README.md)

# .dev-tools：开发工具与分支适配器

本目录存放仓库级长期开发工具与分支适配器配置，与产品源码分离。

## 现有内容

- `adapter.toml`（契约 4）：供 `eucli-cf` 在开分支时读取，按模板 `launch/launch.example.json` 渲染生成当前分支专用的 `launch/launch.local.json`（不进 Git）。配置项语义见 [launch/README.md](../launch/README.md)。
- `ci-route/`：重型验证默认云端 CI 路由器，把 `verify-all` 与 `verify-instances` 默认路由到 GitHub Actions 云端 CI（防递归、绝不擅自推草稿、30 秒低频接管），同时保留 `verify-all-local` 与 `verify-instances-local` 本机兜底；详见 [ci-route/README.md](ci-route/README.md)。
- `common/localinst/`：零第三方依赖的仓内自隔离与原生 CDP 底座（端口预占、临时隔离会话、哨兵主目录、工作区污染守卫与 Win32 进程树回收）。
- `eucli-testdata/`：开发期测试数据生成器（4 套自由叠层封装、6 颗主题原子、确定性与安全回收）；用法、主题清单与双实例联调步骤见 [eucli-testdata/README.md](eucli-testdata/README.md)。
- `general-verification-tools/`：长期验证原子（三语言静态检查、完整隔离自检、测试数据真机验收、双档界面验收、属性测试与桌面静默验收）；原子清单、零污染保护策略与 `eucli-run` 自由叠层封装见 [general-verification-tools/README.md](general-verification-tools/README.md)。

<!-- edm-dep: .dev-tools/adapter.toml @ 3ed4383d6b18 -->

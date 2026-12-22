> 归属：[长期验证原子](../README.md)

# verify-ui-property：代码层与界面层属性测试

本目录提供 `eucli-studio` 的两层属性测试原子：代码层用 `fast-check` 检验领域纯函数的不变量；界面层基于 `.dev-tools/common/localinst/` 轻量隔离会话与无头 Chromium/Edge 原生 CDP 做确定性随机交互探索。两层都以固定种子保证可复现，失败时输出最小反例或完整动作轨迹。

## 一、代码层：`fast-check`

```text
pnpm run test:property
```

- 独立配置：`vitest.property.config.ts`，只跑 `src/**/*.property.test.ts`。
- 用例：`src/domain/domainInvariants.property.test.ts`，5 组属性 × 每组 100 次随机输入，共 500 轮。
- 默认种子 `20261210`；覆盖种子复现：

```powershell
$env:PROPERTY_SEED=123456; pnpm run test:property
```

常规单测与属性测试保持独立原子：`pnpm run test:unit` 显式排除 `**/*.property.test.ts`。

## 二、界面层：`verify-ui-property`

```text
node .dev-tools/general-verification-tools/verify-ui-property/run.mjs [--seed <int>] [--steps <int>] [--backend-exe <path>]
```

- 默认 `--seed 20261210`、`--steps 24`。
- 在 `localinst` 隔离临时目录内编译或复用真实 `backend-go` 侧车，通过 `scripts/dev-web-harness.mjs` 拉起隔离 Vite 开发服务器，并启动独立 profile 的无头 Chromium/Edge 经原生 CDP 驱动页面。
- 随机动作：`fill_url`、`fill_key`、`toggle_key_visibility`、`focus_and_key`、`resize_viewport`、低概率 `reload_page`；由 Mulberry32 伪随机序列驱动，动作轨迹只取决于 `--seed`。
- 每一步结束校验 4 条硬不变量：
  1. 页面零未捕获异常与未处理 Promise 拒绝（`window.__eucliPropErrors` 与 CDP `Runtime.exceptionThrown` 均为空）；
  2. 根对话框 `.eucliConnectDialog` 与 `#eucliConnectTitle` 持续挂载、非空且未白屏；
  3. 提交按钮 `disabled` 严格等价于 `!urlInput.value.trim()`（不在提交中时）；
  4. `#eucliBoxKey` 的 `type` 与可见性按钮 `aria-label` 一致。
- 全部通过后核查控制台无未预期 error（仅过滤 Emotion 开发期 `:nth-child` 提示），停机后断言端口关闭、哨兵用户主目录全空与源码工作区零污染。
- 任一不变量被违背：保留会话目录、截取 `failure-step-<n>.png`、写出 `verify-ui-property.report.json`，并打印最小复现种子、完整动作轨迹与复现命令。

## 三、前置依赖

- Node.js 22+ 与已安装的依赖（`pnpm install`）。
- Go 工具链（未传入 `--backend-exe` 时现场编译 `backend-go` 侧车）。
- Chromium / Edge（原生 CDP，可用 `FAST_WINDOW_CDP_BROWSER` 指定路径）。

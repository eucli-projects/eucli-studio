> 归属：[应用验证插件](../README.md)

# verify-app-lint：前端与 Rust 静态检查插槽

`verify-app-lint` 对 `eucli-studio` 的 TypeScript / React 前端与 Rust Tauri 桌面外壳执行静态检查（Go 侧车与工具区静态检查由纯 Go 原子 [cmd/verify-static-lint](../../cmd/verify-static-lint/README.md) 负责）。默认模式执行 3 项检查；`--rust-test` 模式复用同一套零污染保护执行 Rust 单测。任一检查失败立即以非 0 退出。

## 运行

在仓库根直接执行：

```powershell
node .dev-tools/general-verification-tools/verify-app-lint/run.mjs
node .dev-tools/general-verification-tools/verify-app-lint/run.mjs --rust-test
```

## 3 项静态检查（默认模式）

| 序号 | 检查 | 实际命令 |
| --- | --- | --- |
| 1 | TypeScript 类型检查 | `pnpm run typecheck`（`tsc --noEmit`） |
| 2 | TypeScript / React 广义 Lint | `pnpm run lint`（ESLint v9 `eslint .`，启用 `projectService`、禁空 `catch` 与禁浮空 Promise） |
| 3 | Rust 桌面外壳广义 Lint | `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` |

每项打印独立分节、真实命令、执行目录与耗时；失败时给出退出码并以非 0 退出。

## 零污染保护策略

Rust 阶段会触发 `tauri-build` 重新生成受控 schema，并在空仓缺少构建产物时报错。本原子在 Rust 命令外围做三层保护：

1. **受控 schema 精确还原**：运行前记录 `src-tauri/gen/schemas/*.json` 的原始字节；若 `tauri-build` 在编译期间重写，结束后逐字节恢复，并删除本次运行新增的 schema 文件，保证 `git status` 不出现 schema 脏改动。
2. **缺失产物最小占位**：仅当 `.gitignore` 忽略的 `dist/index.html` 或 `src-tauri/binaries/eucli-studio-backend-<宿主目标三元组>.exe` 缺失时，创建本次运行所需的最小占位；结束后删除自建占位与空目录。原本已存在的真实构建产物一律不碰。
3. **MAX_PATH 规避**：未显式设置 `CARGO_TARGET_DIR` 且 `src-tauri/target` 绝对路径超过 100 字符时，本次运行把 `CARGO_TARGET_DIR` 指向系统临时目录（`<tmp>/eucli-studio-cargo-target`），避免 Windows 260 字符路径上限；外部已设置时一律尊重。

清理逻辑统一在 `finally` 语义中执行，检查失败也会恢复工作区。

## 前置依赖

| 依赖 | 用途 |
| --- | --- |
| Node.js 与仓库依赖（`pnpm install`） | 运行本原子与 TypeScript/ESLint 检查 |
| Rust 工具链（`cargo`、`rustc`、`clippy`） | 解析宿主目标三元组并检查/测试桌面外壳 |

## 退出码

- 全部通过：退出码 0。
- 任一命令无法执行或返回非 0：立即停止后续检查，打印失败分节并以非 0 退出。
- 零污染保护自身恢复失败：同样以非 0 退出，且不掩盖原始检查错误。

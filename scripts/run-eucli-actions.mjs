#!/usr/bin/env node
/**
 * eucli-run 动作薄封装串行执行器：读取仓根 eucli-run.json，按动作名依次执行并透传退出码。
 * 支持封装嵌套调用其他封装、单个动作通过 `--` 安全透传附加参数，并以环境变量调用栈阻止循环引用。
 * 纯 Node ESM，零第三方依赖。
 *
 * 用法：
 *   node scripts/run-eucli-actions.mjs --list
 *   node scripts/run-eucli-actions.mjs <动作名> [动作名...]
 *   node scripts/run-eucli-actions.mjs <单个动作名> -- <附加参数...>
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
export const DEFAULT_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..')
export const DEFAULT_MANIFEST_PATH = path.join(DEFAULT_ROOT, 'eucli-run.json')
export const STACK_ENV = 'EUCLI_RUN_ACTION_STACK'
export const MAX_STACK_DEPTH = 16

const IS_WINDOWS = process.platform === 'win32'
const RUNNER_BASENAME = path.basename(SCRIPT_PATH).toLowerCase()

const USAGE = `用法：
  node scripts/run-eucli-actions.mjs --list
  node scripts/run-eucli-actions.mjs <动作名> [动作名...]
  node scripts/run-eucli-actions.mjs <单个动作名> -- <附加参数...>

选项：
  -l, --list             列出 eucli-run.json 中声明的全部动作名
  --manifest <path>      指定动作清单路径（默认仓根 eucli-run.json）
  -h, --help             显示本帮助

说明：
  按顺序执行 eucli-run.json 中声明的动作命令，任一失败立即以相同退出码结束。
  封装动作可以嵌套引用其他封装；循环引用与超深嵌套会被拒绝。
  使用 -- 可向单个非组合动作安全透传附加参数；多动作或含多子动作的组合动作不支持 --。
`

export function parseArgs(argv) {
  const options = {
    help: false,
    list: false,
    manifestPath: '',
    names: [],
    passthroughArgs: [],
    hasPassthrough: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--') {
      options.hasPassthrough = true
      options.passthroughArgs = argv.slice(index + 1)
      break
    }
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    if (arg === '-l' || arg === '--list') {
      options.list = true
      continue
    }
    if (arg === '--manifest') {
      const value = argv[index + 1]
      if (!value || value.startsWith('-')) {
        throw new Error('参数 --manifest 缺少取值')
      }
      options.manifestPath = value
      index += 1
      continue
    }
    if (arg.startsWith('--manifest=')) {
      const value = arg.slice('--manifest='.length)
      if (!value) throw new Error('参数 --manifest 缺少取值')
      options.manifestPath = value
      continue
    }
    if (arg.startsWith('-')) {
      throw new Error(`未知参数：${arg}；使用 --help 查看用法`)
    }
    options.names.push(arg)
  }

  return options
}

export function readActions(manifestPath = DEFAULT_MANIFEST_PATH) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    !manifest.actions ||
    typeof manifest.actions !== 'object' ||
    Array.isArray(manifest.actions)
  ) {
    throw new Error('eucli-run.json 缺少 actions 对象')
  }
  return manifest.actions
}

export function resolveActionCommand(actions, name) {
  if (!Object.hasOwn(actions, name)) {
    throw new Error(`未知动作：${name}`)
  }
  const definition = actions[name]
  const command =
    typeof definition === 'string'
      ? definition
      : definition && typeof definition.command === 'string'
        ? definition.command
        : ''
  if (!command.trim()) {
    throw new Error(`动作缺少命令：${name}`)
  }
  return command
}

export function tokenizeCommand(command) {
  const text = String(command || '')
  const tokens = []
  let current = ''
  let inToken = false
  let quote = ''
  let hasShellOperators = false

  const flush = () => {
    if (inToken) {
      tokens.push(current)
      current = ''
      inToken = false
    }
  }

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    const next = i + 1 < text.length ? text[i + 1] : ''

    if (quote === "'") {
      if (ch === "'") {
        quote = ''
      } else {
        current += ch
      }
      continue
    }

    if (quote === '"') {
      if (ch === '\\' && (next === '"' || next === '\\')) {
        current += next
        i += 1
      } else if (ch === '"') {
        quote = ''
      } else {
        current += ch
      }
      continue
    }

    if (ch === '\r' || ch === '\n') {
      flush()
      hasShellOperators = true
      continue
    }

    if (/\s/.test(ch)) {
      flush()
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      inToken = true
      continue
    }

    if (
      (ch === '&' && next === '&') ||
      (ch === '|' && next === '|') ||
      (ch === '>' && next === '>') ||
      (ch === '<' && next === '<')
    ) {
      flush()
      tokens.push(ch + next)
      hasShellOperators = true
      i += 1
      continue
    }

    if (ch === ';' || ch === '|' || ch === '&' || ch === '>' || ch === '<' || ch === '`') {
      flush()
      tokens.push(ch)
      hasShellOperators = true
      continue
    }

    if (ch === '$' && next === '(') {
      hasShellOperators = true
    }

    current += ch
    inToken = true
  }

  if (quote) {
    throw new Error(`命令存在未闭合的引号（${quote}）：${command}`)
  }
  flush()

  return { tokens, hasShellOperators }
}

function isNodeExecutable(token) {
  const base = path.basename(String(token || '')).toLowerCase()
  return base === 'node' || base === 'node.exe'
}

function findSelfRunnerScriptIndex(tokens) {
  if (tokens.length < 2 || !isNodeExecutable(tokens[0])) return -1
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === '--') break
    if (token.startsWith('-')) continue
    return path.basename(token).toLowerCase() === RUNNER_BASENAME ? i : -1
  }
  return -1
}

export function inspectActionForPassthrough(name, command, actions, visited = new Set()) {
  const { tokens, hasShellOperators } = tokenizeCommand(command)
  if (tokens.length === 0) {
    return {
      composite: true,
      isSelfRunnerWrapper: false,
      nestedHasPassthrough: false,
      tokens,
      reason: `动作「${name}」缺少可执行命令，不支持参数透传（--）`,
    }
  }
  if (hasShellOperators) {
    return {
      composite: true,
      isSelfRunnerWrapper: false,
      nestedHasPassthrough: false,
      tokens,
      reason: `动作「${name}」包含复合 Shell 操作符，不支持参数透传（--）`,
    }
  }

  const scriptIndex = findSelfRunnerScriptIndex(tokens)
  if (scriptIndex === -1) {
    return {
      composite: false,
      isSelfRunnerWrapper: false,
      nestedHasPassthrough: false,
      tokens,
      reason: '',
    }
  }

  let nested
  try {
    nested = parseArgs(tokens.slice(scriptIndex + 1))
  } catch (error) {
    return {
      composite: true,
      isSelfRunnerWrapper: true,
      nestedHasPassthrough: false,
      tokens,
      reason: `组合动作「${name}」参数无法解析（${error.message}），不支持参数透传（--）`,
    }
  }

  if (nested.names.length > 1) {
    return {
      composite: true,
      isSelfRunnerWrapper: true,
      nestedHasPassthrough: nested.hasPassthrough,
      tokens,
      reason: `组合动作「${name}」包含多个子动作（${nested.names.join('、')}），不支持参数透传（--）`,
    }
  }

  if (nested.names.length === 0) {
    return {
      composite: true,
      isSelfRunnerWrapper: true,
      nestedHasPassthrough: nested.hasPassthrough,
      tokens,
      reason: `动作「${name}」未指向单个可执行子动作，不支持参数透传（--）`,
    }
  }

  const subName = nested.names[0]
  if (actions && Object.hasOwn(actions, subName) && !visited.has(subName)) {
    const nextVisited = new Set(visited)
    nextVisited.add(name)
    nextVisited.add(subName)
    let subCommand
    try {
      subCommand = resolveActionCommand(actions, subName)
    } catch {
      subCommand = ''
    }
    if (subCommand) {
      const subInspection = inspectActionForPassthrough(subName, subCommand, actions, nextVisited)
      if (subInspection.composite) {
        return {
          composite: true,
          isSelfRunnerWrapper: true,
          nestedHasPassthrough: nested.hasPassthrough,
          tokens,
          reason: `组合动作「${name}」指向不支持透传的组合动作「${subName}」（${subInspection.reason}）`,
        }
      }
    }
  }

  return {
    composite: false,
    isSelfRunnerWrapper: true,
    nestedHasPassthrough: nested.hasPassthrough,
    tokens,
    reason: '',
  }
}

function resolveWindowsCmdShim(command, env) {
  if (!IS_WINDOWS || path.isAbsolute(command) || /[\\/]/.test(command)) return ''
  const pathValue = String(env.PATH || env.Path || env.path || '')
  for (const dir of pathValue.split(';')) {
    if (!dir) continue
    for (const ext of ['.cmd', '.bat']) {
      const candidate = path.join(dir, `${command}${ext}`)
      try {
        if (fs.statSync(candidate).isFile()) return candidate
      } catch {
        // Ignore inaccessible PATH entries.
      }
    }
  }
  return ''
}

function escapeWindowsCmdArg(arg) {
  const value = String(arg)
  if (/[\r\n\0]/.test(value)) {
    throw new Error('Windows 批处理透传参数不能包含换行或空字符')
  }
  // Escape cmd.exe metacharacters outside quotes and double-quote values containing whitespace or quotes.
  const crtQuoted = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
  return crtQuoted.replace(/([()%!^"<>&|])/g, '^$1')
}

// 交给 Node 的 shell 选项统一处理跨平台命令解析：
// 手工拼接 cmd.exe /s /c 会让引号原样传给子进程，导致 `node --test "glob"` 静默匹配 0 个测试。
function runShellCommand(command, options) {
  return spawnSync(command, {
    ...options,
    shell: true,
  })
}

function runDirectCommand(tokens, extraArgs, options) {
  const rawExecutable = tokens[0]
  const executable = rawExecutable === 'node' ? process.execPath : rawExecutable
  const fullArgs = [...tokens.slice(1), ...extraArgs]
  const direct = spawnSync(executable, fullArgs, {
    ...options,
    shell: false,
  })

  if (IS_WINDOWS && direct.error && (direct.error.code === 'ENOENT' || direct.error.code === 'EINVAL')) {
    const shimPath = resolveWindowsCmdShim(rawExecutable, options.env || process.env)
    if (shimPath) {
      const cmdLine = [shimPath, ...fullArgs].map(escapeWindowsCmdArg).join(' ')
      return spawnSync('cmd.exe', ['/d', '/s', '/c', `"${cmdLine}"`], {
        ...options,
        shell: false,
        windowsVerbatimArguments: true,
      })
    }
  }
  return direct
}

function formatArgsForLog(args) {
  return args.map((item) => (/[\s"'\\]/.test(item) ? JSON.stringify(item) : item)).join(' ')
}

export function runActionNames(
  names,
  {
    rootDir = DEFAULT_ROOT,
    manifestPath = path.join(rootDir, 'eucli-run.json'),
    env = process.env,
    stdio = 'inherit',
    passthroughArgs = [],
    hasPassthrough = false,
  } = {},
) {
  const wantsPassthrough = hasPassthrough || passthroughArgs.length > 0
  if (wantsPassthrough && names.length !== 1) {
    if (names.length === 0) {
      console.error('[run-eucli-actions] 参数透传（--）需要且仅支持指定一个动作')
    } else {
      console.error(
        `[run-eucli-actions] 参数透传（--）仅支持单个动作，不能同时指定多个动作：${names.join('、')}`,
      )
    }
    return 2
  }

  const stack = String(env[STACK_ENV] || '')
    .split(',')
    .filter(Boolean)
  if (stack.length >= MAX_STACK_DEPTH) {
    console.error(
      `[run-eucli-actions] 封装嵌套过深（>${MAX_STACK_DEPTH}）：${stack.join(' -> ')}`,
    )
    return 2
  }

  let actions
  try {
    actions = readActions(manifestPath)
  } catch (error) {
    console.error(
      `[run-eucli-actions] 读取 eucli-run.json 失败：${error.message}`,
    )
    return 2
  }

  for (const name of names) {
    if (stack.includes(name)) {
      console.error(
        `[run-eucli-actions] 动作存在循环引用：${[...stack, name].join(' -> ')}`,
      )
      return 2
    }

    let command
    try {
      command = resolveActionCommand(actions, name)
    } catch (error) {
      console.error(`[run-eucli-actions] ${error.message}`)
      return 2
    }

    let inspection = null
    if (wantsPassthrough) {
      try {
        inspection = inspectActionForPassthrough(name, command, actions)
      } catch (error) {
        console.error(`[run-eucli-actions] 解析动作命令失败：${name} | ${error.message}`)
        return 2
      }
      if (inspection.composite) {
        console.error(`[run-eucli-actions] ${inspection.reason}`)
        return 2
      }
    }

    const displayCommand =
      passthroughArgs.length > 0
        ? `${command} -- ${formatArgsForLog(passthroughArgs)}`
        : command
    console.log(`[run-eucli-actions] 开始：${name} | ${displayCommand}`)

    const childOptions = {
      cwd: rootDir,
      stdio,
      windowsHide: true,
      env: { ...env, [STACK_ENV]: [...stack, name].join(',') },
    }

    let child
    if (passthroughArgs.length > 0 && inspection) {
      const forwarded =
        inspection.isSelfRunnerWrapper && !inspection.nestedHasPassthrough
          ? ['--', ...passthroughArgs]
          : passthroughArgs
      try {
        child = runDirectCommand(inspection.tokens, forwarded, childOptions)
      } catch (error) {
        console.error(`[run-eucli-actions] 参数透传执行失败：${name} | ${error.message}`)
        return 2
      }
    } else {
      child = runShellCommand(command, childOptions)
    }

    if (child.error) {
      console.error(
        `[run-eucli-actions] 启动动作失败：${name} | ${child.error.message}`,
      )
      return 2
    }
    if (child.status !== 0) {
      console.error(
        `FAIL | ${name} | exit=${child.status ?? 'null'}${child.signal ? ` signal=${child.signal}` : ''}`,
      )
      return child.status ?? 1
    }
    console.log(`PASS | ${name}`)
  }

  return 0
}

export function main(argv = process.argv.slice(2)) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(`[run-eucli-actions] ${error.message}`)
    return 2
  }

  if (options.help) {
    process.stdout.write(USAGE)
    return 0
  }

  const manifestPath = options.manifestPath
    ? path.resolve(process.cwd(), options.manifestPath)
    : DEFAULT_MANIFEST_PATH
  const rootDir = options.manifestPath
    ? path.dirname(manifestPath)
    : DEFAULT_ROOT

  if (options.list) {
    let actions
    try {
      actions = readActions(manifestPath)
    } catch (error) {
      console.error(
        `[run-eucli-actions] 读取 eucli-run.json 失败：${error.message}`,
      )
      return 2
    }
    for (const name of Object.keys(actions)) {
      process.stdout.write(`${name}\n`)
    }
    return 0
  }

  if (options.hasPassthrough && options.names.length !== 1) {
    if (options.names.length === 0) {
      console.error('[run-eucli-actions] 参数透传（--）需要且仅支持指定一个动作')
    } else {
      console.error(
        `[run-eucli-actions] 参数透传（--）仅支持单个动作，不能同时指定多个动作：${options.names.join('、')}`,
      )
    }
    return 2
  }

  if (options.names.length === 0) {
    process.stdout.write(USAGE)
    return 2
  }

  return runActionNames(options.names, {
    rootDir,
    manifestPath,
    passthroughArgs: options.passthroughArgs,
    hasPassthrough: options.hasPassthrough,
  })
}

const isDirectRun =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isDirectRun) {
  process.exitCode = main()
}

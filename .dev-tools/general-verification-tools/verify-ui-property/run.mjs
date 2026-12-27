#!/usr/bin/env node
// verify-ui-property：eucli-studio 轻量档界面随机交互属性探索原子（零外部依赖原生 CDP + 仓内自隔离会话）。
//
// 在 localinst 临时隔离会话内准备真实 backend-go 侧车并拉起 scripts/dev-web-harness.mjs，
// 用无头 Chromium/Edge 按确定性 Mulberry32 伪随机序列驱动连接窗口，逐步校验 4 条硬不变量。
// 任何一步违背不变量都会立即打印最小复现种子、完整动作轨迹与复现命令，截取故障图并以非 0 退出；
// 结束后硬核验端口关闭、哨兵主目录零越界与源码工作区零污染。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  addInitScript,
  attachPageTarget,
  captureScreenshot,
  clickSelector,
  collectDiagnostics,
  createSession,
  evaluate,
  fillSelector,
  launchHeadlessBrowser,
  navigate,
  pressKey,
  reload,
  reserveLoopbackPort,
  resolveBrowserExecutable,
  setViewport,
  waitForCondition,
  waitForPageTarget,
} from '../../common/node-cdp/index.mjs'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const SCRIPT_DIR = path.dirname(SCRIPT_PATH)
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')
const REPO_RELATIVE_SCRIPT = path.relative(REPO_ROOT, SCRIPT_PATH).split(path.sep).join('/')
const IS_WINDOWS = process.platform === 'win32'
const SIDECAR_EXE_NAME = IS_WINDOWS ? 'eucli-studio-backend.exe' : 'eucli-studio-backend'
const REPORT_NAME = 'verify-ui-property.report.json'

const DEFAULT_SEED = 20261210
const DEFAULT_STEPS = 24
const MAX_STEPS = 500
const DEV_ENDPOINT_PROBE_TIMEOUT_MS = 5_000

const INITIAL_VIEWPORT = [1280, 800]
const VIEWPORTS = [
  [1280, 800],
  [960, 640],
  [720, 540],
  [1440, 900],
]
const PRESS_KEYS = ['Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'Home', 'End']

const HELP_TEXT = `界面级随机属性探索（verify-ui-property）

用法：
  node ${REPO_RELATIVE_SCRIPT} [选项]

选项：
  --seed <int>          安全整数伪随机种子，默认 ${DEFAULT_SEED}
  --steps <1..${MAX_STEPS}>  随机交互步数，默认 ${DEFAULT_STEPS}
  --backend-exe <path>  复用指定 ${SIDECAR_EXE_NAME}；缺省在临时隔离会话内现场编译
  -h, --help            显示本帮助
`

// Emotion 在开发服务器的页面装载阶段会输出 SSR 伪类安全提示，属于已知开发噪声；其余 error 一律不放行。
const EXPECTED_CONSOLE_NOISE_PATTERNS = [
  /The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering/,
]

const ACTIONS = [
  { name: 'fill_url', weight: 22 },
  { name: 'fill_key', weight: 20 },
  { name: 'toggle_key_visibility', weight: 13 },
  { name: 'focus_and_key', weight: 15 },
  { name: 'resize_viewport', weight: 15 },
  { name: 'reload_page', weight: 5 },
]
const ACTION_TOTAL_WEIGHT = ACTIONS.reduce((sum, action) => sum + action.weight, 0)

const INIT_ERROR_HOOK_SCRIPT = `
window.__eucliPropErrors = []
window.__eucliPropErrorsInstalled = true
window.addEventListener('error', (event) => {
  window.__eucliPropErrors.push('error: ' + String(event.message || event.error || ''))
})
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason
  const text = reason ? (reason.message ? reason.message : String(reason)) : 'unknown'
  window.__eucliPropErrors.push('unhandledrejection: ' + text)
})
`

const INVARIANT_STATE_EXPR = `(() => {
  const dialog = document.querySelector('.eucliConnectDialog')
  const title = document.querySelector('#eucliConnectTitle')
  const form = document.querySelector('form.eucliConnectForm')
  const url = document.querySelector('#eucliBoxUrl')
  const key = document.querySelector('#eucliBoxKey')
  const submit = document.querySelector('form.eucliConnectForm button[type=submit]')
  const reveal = document.querySelector('.eucliConnectReveal')
  return {
    errorsInstalled: Array.isArray(window.__eucliPropErrors),
    errorCount: Array.isArray(window.__eucliPropErrors) ? window.__eucliPropErrors.length : -1,
    errors: Array.isArray(window.__eucliPropErrors) ? window.__eucliPropErrors.slice(0, 5) : [],
    dialogPresent: Boolean(dialog),
    dialogWidth: dialog ? dialog.clientWidth : 0,
    dialogHeight: dialog ? dialog.clientHeight : 0,
    titlePresent: Boolean(title),
    titleText: title ? String(title.textContent || '').trim() : '',
    formPresent: Boolean(form),
    urlPresent: Boolean(url),
    urlValue: url ? String(url.value) : null,
    urlDisabled: url ? Boolean(url.disabled) : null,
    keyPresent: Boolean(key),
    keyValue: key ? String(key.value) : null,
    keyDisabled: key ? Boolean(key.disabled) : null,
    keyType: key ? String(key.type) : null,
    submitPresent: Boolean(submit),
    submitDisabled: submit ? Boolean(submit.disabled) : null,
    submitText: submit ? String(submit.textContent || '').trim() : '',
    revealPresent: Boolean(reveal),
    revealLabel: reveal ? String(reveal.getAttribute('aria-label') || '') : '',
  }
})()`

function log(message) {
  process.stdout.write(`[verify-ui-property] ${message}\n`)
}

function warn(message) {
  process.stderr.write(`[verify-ui-property] ${message}\n`)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

export function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function randomInt(random, upperExclusive) {
  return Math.floor(random() * upperExclusive)
}

function pickOne(random, values) {
  return values[randomInt(random, values.length)]
}

function parseSeed(raw) {
  const text = String(raw ?? '').trim()
  const seed = Number(text)
  assert(text && Number.isSafeInteger(seed), `--seed 必须是安全整数，收到：${text || '(空)'}`)
  return seed
}

function parseSteps(raw) {
  const text = String(raw ?? '').trim()
  const steps = Number(text)
  assert(text && Number.isInteger(steps) && steps >= 1 && steps <= MAX_STEPS, `--steps 必须是 1..${MAX_STEPS} 的整数，收到：${text || '(空)'}`)
  return steps
}

export function parseArgs(argv) {
  const options = { seed: DEFAULT_SEED, steps: DEFAULT_STEPS, backendExe: '', help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const readValue = () => {
      const value = argv[i + 1]
      assert(value && !value.startsWith('--'), `${arg} 缺少参数值`)
      i += 1
      return value
    }
    if (arg === '--seed') options.seed = parseSeed(readValue())
    else if (arg.startsWith('--seed=')) options.seed = parseSeed(arg.slice('--seed='.length))
    else if (arg === '--steps') options.steps = parseSteps(readValue())
    else if (arg.startsWith('--steps=')) options.steps = parseSteps(arg.slice('--steps='.length))
    else if (arg === '--backend-exe') options.backendExe = readValue()
    else if (arg.startsWith('--backend-exe=')) options.backendExe = arg.slice('--backend-exe='.length)
    else if (arg === '-h' || arg === '--help') options.help = true
    else throw new Error(`未知参数：${arg}`)
  }
  return options
}

function isUsableFile(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return stat.isFile() && stat.size > 0
  } catch {
    return false
  }
}

function prepareBackendExe(requestedExe, tempDir) {
  if (requestedExe) {
    const requestedPath = path.resolve(process.cwd(), requestedExe)
    if (isUsableFile(requestedPath)) {
      log(`复用外部侧车：${requestedPath}`)
      return requestedPath
    }
    warn(`--backend-exe 指向的文件不可用：${requestedPath}，改为现场编译`)
  }
  const exePath = path.join(tempDir, SIDECAR_EXE_NAME)
  log('现场编译最新 backend-go 侧车到隔离临时目录…')
  const build = spawnSync('go', ['-C', 'backend-go', 'build', '-o', exePath, '.'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (build.error) throw new Error(`无法执行 go 编译：${build.error.message}`)
  if (build.status !== 0) throw new Error(`go build 失败（退出码 ${build.status ?? 'null'}）`)
  assert(isUsableFile(exePath), `go build 未产出有效侧车：${exePath}`)
  return exePath
}

class PropertyViolation extends Error {
  constructor(step, problems, state) {
    super(`第 ${step} 步违背界面不变量：${problems.join('；')}`)
    this.name = 'PropertyViolation'
    this.step = step
    this.problems = problems
    this.state = state
  }
}

function validateInvariants(state, pageErrors) {
  const problems = []
  if (!state || typeof state !== 'object') return ['页面不变量探针未返回有效对象']

  if (state.errorsInstalled !== true) {
    problems.push('错误收集钩子未安装')
  } else if (state.errorCount !== 0) {
    problems.push(`捕获到 ${state.errorCount} 条未处理异常：${(state.errors || []).join(' | ')}`)
  }
  if (pageErrors.length > 0) {
    problems.push(`CDP 捕获到 ${pageErrors.length} 条未处理异常：${JSON.stringify(pageErrors.slice(0, 3))}`)
  }

  if (state.dialogPresent !== true || !(state.dialogWidth > 0) || !(state.dialogHeight > 0)) {
    problems.push('根对话框 .eucliConnectDialog 未挂载或已白屏折叠')
  }
  if (state.titlePresent !== true || !String(state.titleText || '').trim()) {
    problems.push('#eucliConnectTitle 未挂载或内容为空')
  } else if (!String(state.titleText).includes('连接 eucli-box')) {
    problems.push(`#eucliConnectTitle 内容异常：${state.titleText}`)
  }

  if (state.formPresent !== true || state.submitPresent !== true) {
    problems.push('连接表单或提交按钮未挂载')
  } else if (!String(state.submitText || '').includes('连接中')) {
    if (state.urlPresent !== true || state.urlValue === null) {
      problems.push('#eucliBoxUrl 未挂载')
    } else {
      const expectedDisabled = !String(state.urlValue).trim()
      if (state.submitDisabled !== expectedDisabled) {
        problems.push(`提交按钮 disabled=${state.submitDisabled} 与 !url.trim()=${expectedDisabled} 不一致`)
      }
    }
  }

  if (state.keyPresent !== true || state.revealPresent !== true) {
    problems.push('访问 Key 输入域或可见性切换按钮未挂载')
  } else if (state.keyValue === null || state.keyType === null) {
    problems.push('访问 Key 输入域状态不可读')
  } else {
    const keyEmpty = String(state.keyValue) === ''
    const keyShown = state.revealLabel === '隐藏访问 Key'
    const expectedType = keyEmpty || keyShown ? 'text' : 'password'
    if (state.keyType !== expectedType) {
      problems.push(`#eucliBoxKey type=${state.keyType} 与空值=${keyEmpty} / aria-label=${state.revealLabel || '(空)'} 不一致`)
    }
  }

  return problems
}

function pickAction(random) {
  let roll = randomInt(random, ACTION_TOTAL_WEIGHT)
  for (const action of ACTIONS) {
    if (roll < action.weight) return action
    roll -= action.weight
  }
  return ACTIONS[ACTIONS.length - 1]
}

const SPECIAL_CHARS = 'abzAZ09<>&"\'`{}[]()!@#$%^&*+=~|\\:;,./?_-\t'
const UNICODE_CHARS = '连接测试抓取中文数据😀🎛️Ⅻ'

function randomSpecialString(random, maxLength) {
  const length = randomInt(random, maxLength + 1)
  const source = Array.from(random() < 0.5 ? SPECIAL_CHARS : `${SPECIAL_CHARS}${UNICODE_CHARS}`)
  let value = ''
  for (let i = 0; i < length; i += 1) {
    value += source[randomInt(random, source.length)]
  }
  return value
}

function randomUrlValue(random) {
  const category = randomInt(random, 6)
  if (category === 0) return ''
  if (category === 1) return ' \t '
  if (category === 2) {
    return pickOne(random, ['http://127.0.0.1:8765', 'https://example.com/eucli?x=1', 'ws://127.0.0.1:1/path'])
  }
  if (category === 3) return 'https://例子.测试/路径?查询=中文&片段=😀'
  if (category === 4) return randomSpecialString(random, 80)
  return `${randomSpecialString(random, 120)}${'x'.repeat(60)}`
}

function randomKeyValue(random) {
  const category = randomInt(random, 5)
  if (category === 0) return ''
  if (category === 1) return `key-${randomInt(random, 100000)}`
  if (category === 2) return randomSpecialString(random, 40)
  if (category === 3) return `密钥-${randomSpecialString(random, 30)}😀`
  return 'k'.repeat(120)
}

async function waitForConnectionForm(connection, phaseLabel) {
  return waitForCondition(
    `连接表单态（${phaseLabel}）`,
    async () => {
      const state = await evaluate(connection, INVARIANT_STATE_EXPR)
      if (!state || typeof state !== 'object') return null
      const ready = state.formPresent === true
        && state.titlePresent === true
        && String(state.titleText || '').includes('连接 eucli-box')
        && state.urlPresent === true
        && state.keyPresent === true
        && state.urlDisabled === false
        && state.keyDisabled === false
      return ready ? state : null
    },
    { timeoutMs: 30_000, intervalMs: 200 },
  )
}

async function fillAndVerify(connection, selector, value) {
  await fillSelector(connection, selector, value)
  const applied = await evaluate(connection, `document.querySelector(${JSON.stringify(selector)})?.value ?? null`)
  assert(
    String(applied) === String(value),
    `${selector} 输入未生效：期望 ${JSON.stringify(value)}，实际 ${JSON.stringify(applied)}`,
  )
}

async function performAction(connection, actionName, random, record) {
  if (actionName === 'fill_url') {
    const value = randomUrlValue(random)
    record.detail = { value }
    await fillAndVerify(connection, '#eucliBoxUrl', value)
    return
  }
  if (actionName === 'fill_key') {
    const value = randomKeyValue(random)
    record.detail = { value }
    await fillAndVerify(connection, '#eucliBoxKey', value)
    return
  }
  if (actionName === 'toggle_key_visibility') {
    await clickSelector(connection, '.eucliConnectReveal')
    return
  }
  if (actionName === 'focus_and_key') {
    const target = pickOne(random, ['#eucliBoxUrl', '#eucliBoxKey'])
    const key = pickOne(random, PRESS_KEYS)
    record.detail = { target, key }
    const focused = await evaluate(
      connection,
      `(() => { const el = document.querySelector(${JSON.stringify(target)}); if (!el) return false; el.focus(); return document.activeElement === el })()`,
    )
    assert(focused === true, `聚焦 ${target} 失败`)
    await pressKey(connection, key)
    return
  }
  if (actionName === 'resize_viewport') {
    const [width, height] = pickOne(random, VIEWPORTS)
    record.detail = { width, height }
    await setViewport(connection, width, height)
    return
  }
  if (actionName === 'reload_page') {
    await reload(connection, { ignoreCache: true })
    return
  }
  throw new Error(`未知动作：${actionName}`)
}

async function runVerification(options) {
  const session = createSession('eucli-studio-ui-property', { repoRoot: REPO_ROOT })
  let browser = null
  let connection = null
  let diagnostics = null
  let keepOnFailure = false

  const actionCounts = {}
  const history = []

  try {
    const backendExe = prepareBackendExe(options.backendExe, session.tempDir)
    const webPort = session.trackPort(await reserveLoopbackPort())

    const harness = session.spawn(
      'dev-web-harness',
      process.execPath,
      [
        HARNESS_SCRIPT,
        '--web-port',
        String(webPort),
        '--data-dir',
        session.dataDir,
        '--temp-dir',
        session.tempDir,
        '--backend-exe',
        backendExe,
        '--vite-cache-dir',
        path.join(session.tempDir, 'vite-cache'),
      ],
      { cwd: REPO_ROOT, env: session.isolatedEnv() },
    )

    const endpoint = await waitForCondition(
      'dev-web 开发桥接端点',
      async () => {
        if (harness.exited()) {
          throw new Error(`dev-web-harness 提前退出：\n${harness.stderr() || harness.stdout()}`)
        }
        try {
          const response = await fetch(`http://127.0.0.1:${webPort}/__studio_dev_endpoint`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(DEV_ENDPOINT_PROBE_TIMEOUT_MS),
          })
          return response.ok ? await response.json() : null
        } catch {
          return null
        }
      },
      { timeoutMs: 60_000, intervalMs: 250 },
    )
    const wsPort = Number(new URL(String(endpoint.url)).port)
    if (Number.isInteger(wsPort) && wsPort > 0) session.trackPort(wsPort)

    const browserPath = resolveBrowserExecutable()
    if (!browserPath) {
      throw new Error('未找到可用的 Chromium/Edge 可执行文件；可用 FAST_WINDOW_CDP_BROWSER 指定')
    }
    browser = await launchHeadlessBrowser({
      executablePath: browserPath,
      profileDir: path.join(session.tempDir, 'browser-profile'),
    })
    const targets = await waitForPageTarget(browser.port, { timeoutMs: 20_000 })
    connection = await attachPageTarget(targets[0])
    diagnostics = collectDiagnostics(connection)

    await setViewport(connection, INITIAL_VIEWPORT[0], INITIAL_VIEWPORT[1])
    await addInitScript(connection, INIT_ERROR_HOOK_SCRIPT)
    await navigate(connection, `http://127.0.0.1:${webPort}/`, { timeoutMs: 60_000 })
    await waitForConnectionForm(connection, '启动')

    const random = mulberry32(options.seed)
    for (let step = 1; step <= options.steps; step += 1) {
      const action = pickAction(random)
      const record = { step, action: action.name, detail: {} }
      history.push(record)
      actionCounts[action.name] = (actionCounts[action.name] || 0) + 1

      await performAction(connection, action.name, random, record)
      if (action.name === 'reload_page') {
        await waitForConnectionForm(connection, `第 ${step} 步重载后`)
      }

      const state = await evaluate(connection, INVARIANT_STATE_EXPR)
      const problems = validateInvariants(state, diagnostics.pageErrors)
      if (problems.length > 0) {
        throw new PropertyViolation(step, problems, state)
      }
    }

    const unexpectedConsole = []
    let filteredConsole = 0
    for (const line of diagnostics.consoleErrors) {
      if (EXPECTED_CONSOLE_NOISE_PATTERNS.some((pattern) => pattern.test(line))) {
        filteredConsole += 1
        continue
      }
      unexpectedConsole.push(line)
    }
    assert(unexpectedConsole.length === 0, `页面控制台存在未预期错误：\n${unexpectedConsole.join('\n')}`)
    log(`控制台错误检查：共 ${diagnostics.consoleErrors.length} 条，过滤已知开发期提示 ${filteredConsole} 条，未预期 0 条`)

    diagnostics.dispose()
    diagnostics = null
    connection.close()
    connection = null
    await browser.close()
    browser = null

    await session.stopAll()
    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-ui-property')
    session.assertWorkspaceClean('verify-ui-property')

    const reportPath = session.writeEvidenceJson(REPORT_NAME, {
      ok: true,
      seed: options.seed,
      steps: options.steps,
      actionCounts,
      history,
      consoleErrors: unexpectedConsole.length,
      consoleNoiseFiltered: filteredConsole,
    })
    log(`PASS：界面随机交互属性探索通过（seed=${options.seed} steps=${options.steps} report=${reportPath}）`)
    return 0
  } catch (error) {
    keepOnFailure = true
    const stepIndex = error instanceof PropertyViolation ? error.step : history.length
    const problems = error instanceof PropertyViolation ? error.problems : [String(error?.message || error)]
    let screenshot = ''
    if (connection) {
      const screenshotPath = path.join(session.evidenceDir, `failure-step-${stepIndex}.png`)
      try {
        await captureScreenshot(connection, screenshotPath)
        screenshot = screenshotPath
      } catch (screenshotError) {
        warn(`故障截图失败：${String(screenshotError?.message || screenshotError)}`)
      }
    }
    const repro = `node ${REPO_RELATIVE_SCRIPT} --seed ${options.seed} --steps ${Math.max(1, stepIndex)}`
    const reportPath = session.writeEvidenceJson(REPORT_NAME, {
      ok: false,
      seed: options.seed,
      steps: options.steps,
      stepIndex,
      actionCounts,
      history,
      problems,
      screenshot,
      repro,
      error: String(error?.message || error),
    })
    warn(`失败：${String(error?.message || error)}`)
    warn(`最小复现种子：seed=${options.seed}，故障步：${stepIndex}/${options.steps}`)
    warn(`完整动作轨迹：${JSON.stringify(history)}`)
    if (screenshot) warn(`故障截图：${screenshot}`)
    warn(`留证报告：${reportPath}`)
    warn(`复现命令：${repro}`)
    return 1
  } finally {
    diagnostics?.dispose()
    connection?.close()
    if (browser) await browser.close()
    await session.close({ keepDir: keepOnFailure, verifyPorts: false })
  }
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    process.stdout.write(HELP_TEXT)
    return 0
  }
  return await runVerification(options)
}

const isDirectRun =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isDirectRun) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((error) => {
      warn(String(error?.message || error))
      process.exitCode = 2
    })
}

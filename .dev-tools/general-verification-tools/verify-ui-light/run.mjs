#!/usr/bin/env node
// verify-ui-light：eucli-studio 轻量档界面自动化验收原子（零外部依赖原生 CDP + 仓内自隔离会话）。
//
// 在 localinst 临时隔离会话内准备真实 backend-go 侧车并拉起 scripts/dev-web-harness.mjs，
// 用无头 Chromium/Edge 经原生 CDP 驱动真实页面完成连接窗口的完整交互回环、持久化重载与
// 控制台/未捕获异常检查；结束后硬核验端口关闭、哨兵主目录零越界与源码工作区零污染。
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
  reload,
  reserveLoopbackPort,
  resolveBrowserExecutable,
  samePath,
  setViewport,
  waitForCondition,
  waitForPageTarget,
} from '../../common/node-cdp/index.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')
const IS_WINDOWS = process.platform === 'win32'
const SIDECAR_EXE_NAME = IS_WINDOWS ? 'eucli-studio-backend.exe' : 'eucli-studio-backend'

const SCREENSHOT_NAME = 'ui-light-verified.png'
const REPORT_NAME = 'verify-ui-light.report.json'
const SCREENSHOT_MIN_BYTES = 1024
const TEST_BOX_URL = 'http://127.0.0.1:1'
const TEST_BOX_KEY = 'smoke-test-key-01'

const HELP_TEXT = `轻量快检档界面自动化验收（verify-ui-light）

用法：
  node .dev-tools/general-verification-tools/verify-ui-light/run.mjs [选项]

选项：
  --backend-exe <path>  复用指定 ${SIDECAR_EXE_NAME}；缺省在临时隔离会话内现场编译
  -h, --help            显示本帮助
`

// 仅允许过滤两类已知开发噪声，其余 console error 一律失败：
// 1. 专门向故意不可达地址 127.0.0.1:1 发起连接的日志；
// 2. Emotion 开发构建对 :nth-child 的 SSR 提示。
const EXPECTED_BOX_NOISE_PATTERN = /127\.0\.0\.1:1(?!\d)/
const EMOTION_SSR_WARNING_PATTERN = /The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering/

export function isKnownConsoleNoise(line) {
  return EXPECTED_BOX_NOISE_PATTERN.test(line) || EMOTION_SSR_WARNING_PATTERN.test(line)
}

const INIT_ERROR_CAPTURE_SCRIPT = `
window.__eucliVerifyErrors = []
window.addEventListener('error', (event) => {
  window.__eucliVerifyErrors.push('error: ' + String(event.message || event.error || ''))
})
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason
  const text = reason ? (reason.message ? reason.message : String(reason)) : 'unknown'
  window.__eucliVerifyErrors.push('unhandledrejection: ' + text)
})
`

const READ_ERRORS_EXPR = `Array.isArray(window.__eucliVerifyErrors) ? window.__eucliVerifyErrors.slice() : null`

const FORM_STATE_EXPR = `(() => {
  const form = document.querySelector('form.eucliConnectForm')
  const title = document.querySelector('#eucliConnectTitle')
  const facts = document.querySelector('.releaseFacts')
  const loading = document.querySelector('.eucliConnectLoading')
  const issue = document.querySelector('.eucliConnectIssue')
  return {
    hasForm: Boolean(form),
    title: title ? String(title.textContent || '') : '',
    facts: facts ? String(facts.textContent || '') : '',
    loading: Boolean(loading),
    issue: issue ? String(issue.textContent || '') : '',
    errors: Array.isArray(window.__eucliVerifyErrors) ? window.__eucliVerifyErrors.length : -1,
  }
})()`

const SUBMIT_BUTTON_STATE_EXPR = `(() => {
  const button = document.querySelector('form.eucliConnectForm button[type=submit]')
  if (!button) return { present: false, disabled: null, text: '' }
  return { present: true, disabled: button.disabled, text: String(button.textContent || '') }
})()`

const INPUT_STATE_EXPR = `(() => {
  const url = document.querySelector('#eucliBoxUrl')
  const key = document.querySelector('#eucliBoxKey')
  return {
    url: url ? url.value : null,
    keyType: key ? key.type : null,
  }
})()`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function log(message) {
  process.stdout.write(`[verify-ui-light] ${message}\n`)
}

function readJsonFile(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`读取${label}失败（${filePath}）：${String(error?.message || error)}`)
  }
}

export function parseArgs(argv) {
  const options = { backendExe: '', help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--backend-exe') {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error('--backend-exe 缺少路径参数')
      options.backendExe = value
      i += 1
      continue
    }
    if (arg.startsWith('--backend-exe=')) {
      options.backendExe = arg.slice('--backend-exe='.length)
      continue
    }
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    throw new Error(`未知参数：${arg}`)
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
    process.stderr.write(`[verify-ui-light] --backend-exe 不可用：${requestedPath}，改为现场编译\n`)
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

function readReleaseExpectations() {
  const packageVersion = String(readJsonFile(path.join(REPO_ROOT, 'package.json'), 'package.json').version || '').trim()
  assert(packageVersion, 'package.json 缺少有效版本号')
  const release = readJsonFile(path.join(REPO_ROOT, 'release.json'), 'release.json')
  const minimumVersion = String(release?.eucliBoxCompatibility?.minimumVersion || '').trim()
  const maximumVersionExclusive = String(release?.eucliBoxCompatibility?.maximumVersionExclusive || '').trim()
  assert(minimumVersion && maximumVersionExclusive, 'release.json 缺少有效的本体适用范围')
  return {
    clientVersion: packageVersion,
    compatibilityText: `[${minimumVersion}, ${maximumVersionExclusive})`,
  }
}

const DEV_ENDPOINT_PROBE_TIMEOUT_MS = 5_000

async function waitForDevEndpoint(webPort, expectedDataDir, harness, { probeTimeoutMs = DEV_ENDPOINT_PROBE_TIMEOUT_MS } = {}) {
  const endpointUrl = `http://127.0.0.1:${webPort}/__studio_dev_endpoint`
  return waitForCondition(
    'dev-web 开发桥接端点',
    async () => {
      if (harness.exited()) {
        throw new Error(`dev-web-harness 提前退出：\n${harness.stderr() || harness.stdout()}`)
      }
      let response
      try {
        response = await fetch(endpointUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(probeTimeoutMs),
        })
      } catch {
        return null
      }
      if (!response.ok) return null
      const cacheControl = String(response.headers.get('cache-control') || '')
      assert(cacheControl.toLowerCase().includes('no-store'), `开发桥接端点 Cache-Control 缺少 no-store：${cacheControl}`)
      const payload = await response.json()
      const url = String(payload?.url || '').trim()
      const token = String(payload?.token || '').trim()
      const dataDir = String(payload?.dataDir || '').trim()
      assert(url.startsWith('ws://127.0.0.1:'), `开发桥接端点 url 非法：${url}`)
      assert(token !== '' && dataDir !== '', '开发桥接端点缺少 token 或 dataDir')
      assert(samePath(dataDir, expectedDataDir), `开发桥接端点 dataDir 不一致：${dataDir} ≠ ${expectedDataDir}`)
      return { status: response.status, cacheControl, url, dataDir }
    },
    { timeoutMs: 60_000, intervalMs: 250 },
  )
}

async function waitForConnectionForm(connection, expectations, phaseLabel) {
  return waitForCondition(
    `连接表单态（${phaseLabel}）`,
    async () => {
      const state = await evaluate(connection, FORM_STATE_EXPR)
      if (!state || typeof state !== 'object') return null
      const ready = state.hasForm === true
        && state.loading === false
        && state.title.includes('连接 eucli-box')
        && state.facts.includes(expectations.clientVersion)
        && state.facts.includes(expectations.compatibilityText)
        && state.errors === 0
      return ready ? state : null
    },
    { timeoutMs: 30_000, intervalMs: 200 },
  )
}

async function runVerification(options) {
  const expectations = readReleaseExpectations()
  const session = createSession('eucli-studio-ui-light', { repoRoot: REPO_ROOT })
  let browser = null
  let connection = null
  let diagnostics = null
  let keepOnFailure = false

  const checks = []
  const recordCheck = (name, detail) => checks.push({ name, ok: true, detail })

  const report = {
    ok: false,
    sessionId: session.id,
    webPort: null,
    clientVersion: expectations.clientVersion,
    screenshot: '',
    checks,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  }

  try {
    const backendExe = prepareBackendExe(options.backendExe, session.tempDir)
    const webPort = session.trackPort(await reserveLoopbackPort())
    report.webPort = webPort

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

    const endpoint = await waitForDevEndpoint(webPort, session.dataDir, harness)
    const wsPort = Number(new URL(endpoint.url).port)
    if (Number.isInteger(wsPort) && wsPort > 0) session.trackPort(wsPort)
    recordCheck('dev-endpoint', endpoint)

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

    await setViewport(connection, 1280, 800)
    await addInitScript(connection, INIT_ERROR_CAPTURE_SCRIPT)
    await navigate(connection, `http://127.0.0.1:${webPort}/`, { timeoutMs: 60_000 })

    const initial = await waitForConnectionForm(connection, expectations, '启动')
    log('连接表单态已就绪（真实 bootstrap 握手完成）')
    recordCheck('startup-form', {
      title: initial.title,
      clientVersion: expectations.clientVersion,
      compatibility: expectations.compatibilityText,
    })

    // 表单提交门禁与访问 Key 显隐切换
    await fillSelector(connection, '#eucliBoxUrl', '')
    const cleared = await waitForCondition(
      '地址为空时提交按钮禁用',
      async () => {
        const btn = await evaluate(connection, SUBMIT_BUTTON_STATE_EXPR)
        return btn?.present === true && btn?.disabled === true ? btn : null
      },
      { timeoutMs: 10_000, intervalMs: 150 },
    )

    await fillSelector(connection, '#eucliBoxUrl', TEST_BOX_URL)
    await fillSelector(connection, '#eucliBoxKey', TEST_BOX_KEY)
    const enabled = await waitForCondition(
      '地址与 Key 就绪后提交按钮启用',
      async () => {
        const btn = await evaluate(connection, SUBMIT_BUTTON_STATE_EXPR)
        return btn?.present === true && btn?.disabled === false ? btn : null
      },
      { timeoutMs: 10_000, intervalMs: 150 },
    )

    const masked = await evaluate(connection, INPUT_STATE_EXPR)
    assert(masked?.keyType === 'password', `访问 Key 默认应为 password，实际 ${masked?.keyType || '(缺失)'}`)
    await clickSelector(connection, '.eucliConnectReveal')
    await waitForCondition(
      '显示访问 Key',
      async () => ((await evaluate(connection, INPUT_STATE_EXPR))?.keyType === 'text' ? true : null),
      { timeoutMs: 10_000, intervalMs: 150 },
    )
    await clickSelector(connection, '.eucliConnectReveal')
    await waitForCondition(
      '再次隐藏访问 Key',
      async () => ((await evaluate(connection, INPUT_STATE_EXPR))?.keyType === 'password' ? true : null),
      { timeoutMs: 10_000, intervalMs: 150 },
    )
    recordCheck('submit-gating', {
      clearedDisabled: cleared.disabled,
      filledDisabled: enabled.disabled,
      maskedType: 'password',
    })

    // 真实连接尝试与落盘回环
    const initialIssue = String(initial.issue || '')
    await clickSelector(connection, 'form.eucliConnectForm button[type=submit]')
    const attempt = await waitForCondition(
      '连接尝试结束并出现失败提示',
      async () => {
        const form = await evaluate(connection, FORM_STATE_EXPR)
        if (!form?.hasForm) return null
        const btn = await evaluate(connection, SUBMIT_BUTTON_STATE_EXPR)
        const saving = btn?.present === true && btn.text.includes('连接中')
        const done = !saving && form.issue !== '' && form.issue !== initialIssue && form.issue.includes('127.0.0.1:1')
        return done ? { issue: form.issue, button: btn } : null
      },
      { timeoutMs: 25_000, intervalMs: 200 },
    )
    assert(!attempt.button.text.includes('连接中'), '连接尝试结束后提交按钮仍停留在「连接中…」')
    recordCheck('connection-attempt', { issue: attempt.issue })

    const uncaughtBeforeReload = await evaluate(connection, READ_ERRORS_EXPR)
    assert(Array.isArray(uncaughtBeforeReload), '刷新前 window.__eucliVerifyErrors 未安装')
    assert(uncaughtBeforeReload.length === 0, `刷新前捕获到未处理异常：${uncaughtBeforeReload.join(' | ')}`)

    // 刷新页面确认配置持久化
    await reload(connection, { ignoreCache: true })
    const reloadedForm = await waitForConnectionForm(connection, expectations, '刷新后')
    assert(reloadedForm.issue !== initialIssue, '刷新后连接提示仍为初始未配置文案，配置持久化未生效')
    const reloadedInput = await waitForCondition(
      '刷新后回填已持久化的业务端地址',
      async () => {
        const state = await evaluate(connection, INPUT_STATE_EXPR)
        return state?.url === TEST_BOX_URL ? state : null
      },
      { timeoutMs: 20_000, intervalMs: 150 },
    )
    recordCheck('config-persistence', { eucliBoxUrl: reloadedInput.url })

    const uncaughtAfterReload = await evaluate(connection, READ_ERRORS_EXPR)
    assert(Array.isArray(uncaughtAfterReload), '刷新后 window.__eucliVerifyErrors 未安装')
    const allUncaught = [...uncaughtBeforeReload, ...uncaughtAfterReload, ...diagnostics.pageErrors]
    assert(allUncaught.length === 0, `页面捕获到未处理异常：${JSON.stringify(allUncaught)}`)
    recordCheck('runtime-errors', { count: 0 })

    const knownNoise = diagnostics.consoleErrors.filter((line) => isKnownConsoleNoise(line))
    const unexpectedErrors = diagnostics.consoleErrors.filter((line) => !isKnownConsoleNoise(line))
    assert(unexpectedErrors.length === 0, `控制台存在未预期错误：\n${unexpectedErrors.join('\n')}`)
    log(`控制台错误检查：共 ${diagnostics.consoleErrors.length} 条，已知开发噪声 ${knownNoise.length} 条，未预期 0 条`)
    recordCheck('console-errors', { total: diagnostics.consoleErrors.length, known: knownNoise.length })

    const screenshotPath = path.join(session.evidenceDir, SCREENSHOT_NAME)
    const screenshotBytes = await captureScreenshot(connection, screenshotPath)
    assert(screenshotBytes > SCREENSHOT_MIN_BYTES, `截图体积不足：${screenshotBytes} 字节`)
    report.screenshot = screenshotPath
    recordCheck('screenshot', { bytes: screenshotBytes })

    diagnostics.dispose()
    diagnostics = null
    connection.close()
    connection = null
    await browser.close()
    browser = null

    await session.stopAll()
    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-ui-light')
    session.assertWorkspaceClean('verify-ui-light')

    report.ok = true
    report.finishedAt = new Date().toISOString()
    session.writeEvidenceJson(REPORT_NAME, report)
    log(`PASS：轻量档界面自动化验收通过（session=${session.id} screenshot=${screenshotBytes}B）`)
    return 0
  } catch (error) {
    keepOnFailure = true
    report.error = String(error?.message || error)
    report.finishedAt = new Date().toISOString()
    const reportPath = session.writeEvidenceJson(REPORT_NAME, report)
    process.stderr.write(`[verify-ui-light] 验收失败：${report.error}\n`)
    process.stderr.write(`[verify-ui-light] 留证报告：${reportPath}\n`)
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
      process.stderr.write(`[verify-ui-light] ${String(error?.message || error)}\n`)
      process.exitCode = 2
    })
}

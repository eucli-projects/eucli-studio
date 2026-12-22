#!/usr/bin/env node
// verify-testdata：eucli-studio 测试数据生成器端到端验收原子（零外部租约依赖）。
//
// 场景 A（仓内自隔离全链路验收）：
//   在 localinst 临时隔离会话内用 eucli-testdata 灌入 connected-ready 预设，
//   再以 --append --topics custom-inject 追加定向标记；通过 dev-web-harness.mjs
//   拉起真实编译的 backend-go 本地侧车与 Vite 开发桥接，经真实 WebSocket IPC
//   逐项核验 healthCheck、客户端配置、客户端状态与壁纸素材，最后断言端口关闭、
//   哨兵主目录零越界与源码工作区零污染。
//
// 场景 B（冻结异常样本反证与 clean 安全回收）：
//   用冻结异常样本对真实侧车做反证：future-version 启动必须显式失败，
//   corrupt-config 的 eucli.config.get 必须显式报错且不静默覆盖原损坏字节；
//   最后验证 eucli-testdata clean 的安全回收与普通目录拒绝。
//
// 协议对齐 backend-go/protocol.go 与 backend-go/server.go：
//   - WebSocket 地址来自 ready 帧 ipc.url，鉴权令牌是启动时注入的会话令牌；
//   - 请求帧 { id, type: "request", method, params }；
//   - 响应帧 { id, type: "response", ok, result?, error? }；
//   - 首个请求必须是 aiChat.healthCheck，之后才放行其余方法。

import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  createSession,
  reserveLoopbackPort,
  samePath,
  waitForCondition,
} from '../../common/localinst/index.mjs'

const SCRIPT_PATH = fileURLToPath(import.meta.url)
const SCRIPT_DIR = path.dirname(SCRIPT_PATH)
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const TESTDATA_CLI = path.join(REPO_ROOT, '.dev-tools', 'eucli-testdata', 'cli.mjs')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')
const RELEASE_JSON_PATH = path.join(REPO_ROOT, 'release.json')

const IS_WINDOWS = process.platform === 'win32'
const SIDECAR_EXE_NAME = IS_WINDOWS ? 'eucli-studio-backend.exe' : 'eucli-studio-backend'
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const BOX_URL = 'http://127.0.0.1:29999'
const BOX_KEY = 'td-e2e-verify-key'
const E2E_MARKER = 'verified-ok'
const WALLPAPER_COUNT = 2

const BACKEND_BUILD_TIMEOUT_MS = 180_000
const SIDECAR_READY_TIMEOUT_MS = 20_000
const SIDECAR_EXIT_TIMEOUT_MS = 30_000
const DEV_ENDPOINT_TIMEOUT_MS = 60_000
const DEV_ENDPOINT_REQUEST_TIMEOUT_MS = 5_000
const RPC_CONNECT_TIMEOUT_MS = 10_000
const RPC_REQUEST_TIMEOUT_MS = 10_000
const STOP_CHILD_TIMEOUT_MS = 5_000

function log(message) {
  process.stdout.write(`[verify-testdata] ${message}\n`)
}

function warn(message) {
  process.stderr.write(`[verify-testdata] ${message}\n`)
}

function errorText(error) {
  return String(error?.message || error || '未知错误')
}

function compactOutput(text, limit = 3000) {
  const value = String(text || '').trim()
  return value.length > limit ? `${value.slice(0, limit)}…（已截断）` : value
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function runProcess(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    timeout: options.timeoutMs ?? 60_000,
    maxBuffer: 32 * 1024 * 1024,
    env: options.env ?? process.env,
  })
  if (result.error) throw new Error(`无法执行 ${command}：${errorText(result.error)}`)
  return result
}

export function parseJsonOutput(stdout, label = '命令输出') {
  const text = String(stdout ?? '').trim()
  assert(text !== '', `${label}为空，无法解析 JSON`)
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${label}不是合法 JSON：${errorText(error)}\n原文：${compactOutput(text)}`)
  }
}

function runTestdata(args, label) {
  const result = runProcess(process.execPath, [TESTDATA_CLI, ...args], { timeoutMs: 120_000 })
  if (result.status !== 0) {
    throw new Error(
      `${label}失败（退出码 ${result.status ?? 'null'}）：${compactOutput(result.stderr || result.stdout)}`,
    )
  }
  return parseJsonOutput(result.stdout, label)
}

// ---------------------------------------------------------------------------
// 可独立测试的断言与解析
// ---------------------------------------------------------------------------

export function assertHealthPayload(result) {
  assert(isPlainObject(result), 'aiChat.healthCheck 结果不是对象')
  assert(result.status === 'ok', `aiChat.healthCheck status 应为 ok，实际 ${String(result.status)}`)
  assert(result.configured === true, 'aiChat.healthCheck configured 应为 true')
  return {
    status: result.status,
    configured: result.configured,
    featureCount: Array.isArray(result.features) ? result.features.length : 0,
  }
}

// backend-go 的 clientConfig 对 eucliBoxDisconnected 使用 omitempty：
// false 时字段不会出现在 JSON 中，缺失即等价于 false。
export function assertConnectionConfigPayload(result, expectedUrl, expectedKey) {
  assert(isPlainObject(result), 'eucli.config.get 结果不是对象')
  assert(
    result.eucliBoxUrl === expectedUrl,
    `eucli.config.get eucliBoxUrl 应为 ${expectedUrl}，实际 ${String(result.eucliBoxUrl)}`,
  )
  assert(
    result.eucliBoxKey === expectedKey,
    `eucli.config.get eucliBoxKey 应为 ${expectedKey}，实际 ${String(result.eucliBoxKey)}`,
  )
  const disconnected = result.eucliBoxDisconnected === true
  assert(disconnected === false, 'eucli.config.get eucliBoxDisconnected 应为 false')

  assert(isPlainObject(result.projection), 'eucli.config.get projection 不是对象')
  const revision = result.projection.revision
  assert(
    Number.isSafeInteger(revision) && revision >= 2,
    `eucli.config.get projection.revision 应 >= 2，实际 ${String(revision)}`,
  )
  assert(isPlainObject(result.projection.roleFolders), 'eucli.config.get projection.roleFolders 不是对象')
  const roleFolderCount = Object.keys(result.projection.roleFolders).length
  assert(roleFolderCount > 0, 'eucli.config.get projection.roleFolders 不能为空')
  return { eucliBoxUrl: result.eucliBoxUrl, revision, roleFolderCount, eucliBoxDisconnected: disconnected }
}

// client-state/preferences 只允许 { ui, settings } 两个偏好通道；
// providers / stickers 属于连接侧设置，必须被剥离。
export function assertPreferencesPayload(result) {
  assert(isPlainObject(result), 'client-state/preferences 不是对象')
  const topLevelKeys = Object.keys(result).sort()
  assert(
    topLevelKeys.length === 2 && topLevelKeys[0] === 'settings' && topLevelKeys[1] === 'ui',
    `client-state/preferences 顶层键必须且只能是 ui、settings，实际 ${topLevelKeys.join('、') || '(空)'}`,
  )
  assert(isPlainObject(result.ui), 'client-state/preferences.ui 不是对象')
  assert(isPlainObject(result.settings), 'client-state/preferences.settings 不是对象')
  for (const forbidden of ['providers', 'stickers']) {
    assert(!(forbidden in result.settings), `client-state/preferences.settings 不应包含非偏好键 ${forbidden}`)
  }
  return {
    uiKeys: Object.keys(result.ui).length,
    settingsKeys: Object.keys(result.settings).length,
  }
}

export function isPngBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length > PNG_SIGNATURE.length
    && buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
}

export function assertPngWallpapers(dataDir, expectedCount = WALLPAPER_COUNT) {
  const wallpaperDir = path.join(dataDir, 'wallpapers')
  assert(fs.existsSync(wallpaperDir) && fs.statSync(wallpaperDir).isDirectory(), `壁纸目录不存在：${wallpaperDir}`)
  const fileNames = fs.readdirSync(wallpaperDir)
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .sort()
  assert(
    fileNames.length === expectedCount,
    `壁纸目录应有 ${expectedCount} 张 PNG，实际 ${fileNames.length} 张：${fileNames.join('、') || '(空)'}`,
  )
  for (const fileName of fileNames) {
    assert(/^[A-Za-z0-9_-]{1,64}\.png$/u.test(fileName), `壁纸文件名不符合真实侧车约束：${fileName}`)
    const buffer = fs.readFileSync(path.join(wallpaperDir, fileName))
    assert(isPngBuffer(buffer), `壁纸文件不是合法 PNG：${fileName}`)
  }
  return { count: fileNames.length, fileNames }
}

// ---------------------------------------------------------------------------
// 侧车真实 WebSocket 帧客户端
// ---------------------------------------------------------------------------

class SidecarRpcClient {
  constructor(ws, timeoutMs) {
    this.ws = ws
    this.timeoutMs = timeoutMs
    this.pending = new Map()
    this.nextId = 1
    this.closed = false
    ws.addEventListener('message', (event) => this.handleMessage(event))
    ws.addEventListener('close', () => this.handleClose())
  }

  static connect(url, token, timeoutMs = RPC_CONNECT_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      const target = `${url}?token=${encodeURIComponent(token)}`
      const ws = new WebSocket(target)
      let settled = false
      let timer = null

      const onOpen = () => settle(null)
      const onError = () => settle(new Error(`无法连接侧车 WebSocket：${url}`))
      const settle = (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        ws.removeEventListener('open', onOpen)
        ws.removeEventListener('error', onError)
        if (error) {
          try {
            ws.close()
          } catch {
            // 连接尚未建立时 close 可能失败，这里无需处理。
          }
          reject(error)
          return
        }
        resolve(new SidecarRpcClient(ws, RPC_REQUEST_TIMEOUT_MS))
      }

      timer = setTimeout(() => settle(new Error(`连接侧车 WebSocket 超时（${timeoutMs}ms）：${url}`)), timeoutMs)
      ws.addEventListener('open', onOpen)
      ws.addEventListener('error', onError)
    })
  }

  handleMessage(event) {
    const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8')
    let frame = null
    try {
      frame = JSON.parse(raw)
    } catch {
      return
    }
    if (!isPlainObject(frame) || frame.type !== 'response' || typeof frame.id !== 'string') return
    const entry = this.pending.get(frame.id)
    if (!entry) return
    this.pending.delete(frame.id)
    clearTimeout(entry.timer)
    entry.resolve(frame)
  }

  handleClose() {
    this.closed = true
    const error = new Error('侧车 WebSocket 已关闭')
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(error)
    }
    this.pending.clear()
  }

  request(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('侧车 WebSocket 已关闭'))
    const id = `verify-${this.nextId}`
    this.nextId += 1
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return
        reject(new Error(`RPC 超时（${this.timeoutMs}ms）：${method}`))
      }, this.timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws.send(JSON.stringify({ id, type: 'request', method, params }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`发送 RPC 失败：${errorText(error)}`))
      }
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    try {
      this.ws.close()
    } catch {
      // 已关闭的连接再次 close 可能失败，这里无需处理。
    }
    this.handleClose()
  }
}

async function requestOk(rpc, method, params, label) {
  const frame = await rpc.request(method, params)
  if (frame.ok !== true) {
    const code = frame.error?.code || 'UNKNOWN'
    const message = frame.error?.message || '(无错误信息)'
    throw new Error(`${label} 返回错误：${code} ${message}`)
  }
  return frame.result
}

const checks = []

function recordCheck(name, detail) {
  checks.push({ name, detail })
  log(`PASS ${name}：${JSON.stringify(detail)}`)
}

// ---------------------------------------------------------------------------
// 场景 A：localinst 隔离会话 + dev-web-harness + 真实本地侧车 IPC
// ---------------------------------------------------------------------------

function readReleaseJson() {
  return fs.readFileSync(RELEASE_JSON_PATH, 'utf8')
}

function generateManagedFixtures(dataDir) {
  const preset = runTestdata(
    [
      'generate',
      '--out',
      dataDir,
      '--preset',
      'connected-ready',
      '--box-url',
      BOX_URL,
      '--box-key',
      BOX_KEY,
      '--json',
    ],
    'connected-ready 批次生成',
  )
  assert(preset.ok === true, 'connected-ready 批次未返回 ok: true')
  assert(Array.isArray(preset.topics), 'connected-ready 批次缺少 topics')
  assert(preset.topics.includes('connection') && preset.topics.includes('preferences'), 'connected-ready 未展开连接与偏好主题')

  const append = runTestdata(
    [
      'generate',
      '--out',
      dataDir,
      '--append',
      '--topics',
      'custom-inject',
      '--custom-json',
      JSON.stringify({ clientState: { e2eMarker: E2E_MARKER } }),
      '--json',
    ],
    'custom-inject 追加批次生成',
  )
  assert(append.ok === true, 'custom-inject 追加批次未返回 ok: true')
  assert(append.reused === true, 'custom-inject 追加批次未复用已有基底')
  return { presetTopics: preset.topics, appendTopics: append.topics }
}

async function waitForDevEndpoint(port, expectedDataDir, harnessProc) {
  const endpointUrl = `http://127.0.0.1:${port}/__studio_dev_endpoint`
  return waitForCondition(
    'dev-web 开发桥接端点',
    async () => {
      if (harnessProc.exited()) {
        throw new Error(`dev-web-harness 提前退出：${compactOutput(harnessProc.stderr() || harnessProc.stdout())}`)
      }
      let response
      try {
        response = await fetch(endpointUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(DEV_ENDPOINT_REQUEST_TIMEOUT_MS),
        })
      } catch {
        return null
      }
      if (response.status !== 200) {
        throw new Error(`开发桥接端点状态码应为 200，实际 ${response.status}`)
      }
      const cacheControl = String(response.headers.get('cache-control') || '')
      assert(cacheControl.toLowerCase().includes('no-store'), `开发桥接端点 Cache-Control 缺少 no-store：${cacheControl || '(空)'}`)
      const payload = await response.json()
      const url = String(payload?.url || '').trim()
      const token = String(payload?.token || '').trim()
      const dataDir = String(payload?.dataDir || '').trim()
      assert(url.startsWith('ws://127.0.0.1:'), `开发桥接端点 url 不是本机 WebSocket 地址：${url || '(空)'}`)
      assert(token !== '', '开发桥接端点 token 为空')
      assert(dataDir !== '', '开发桥接端点 dataDir 为空')
      assert(samePath(dataDir, expectedDataDir), `开发桥接端点 dataDir 与隔离目录不一致：${dataDir} ≠ ${expectedDataDir}`)
      return { url, token, dataDir, endpointUrl, cacheControl }
    },
    { timeoutMs: DEV_ENDPOINT_TIMEOUT_MS, intervalMs: 250 },
  )
}

async function verifySidecarRpc(endpoint) {
  const rpc = await SidecarRpcClient.connect(endpoint.url, endpoint.token)
  try {
    const health = await requestOk(rpc, 'aiChat.healthCheck', {}, 'aiChat.healthCheck')
    recordCheck('healthCheck', assertHealthPayload(health))

    const config = await requestOk(rpc, 'eucli.config.get', {}, 'eucli.config.get')
    recordCheck('eucli.config.get', assertConnectionConfigPayload(config, BOX_URL, BOX_KEY))

    const preferences = await requestOk(
      rpc,
      'aiChat.storageGet',
      { key: 'client-state/preferences' },
      'aiChat.storageGet(client-state/preferences)',
    )
    recordCheck('client-state/preferences', assertPreferencesPayload(preferences))

    const prompted = await requestOk(
      rpc,
      'aiChat.storageGet',
      { key: 'client-state/tool-work-directory-prompted' },
      'aiChat.storageGet(client-state/tool-work-directory-prompted)',
    )
    assert(prompted === true, `client-state/tool-work-directory-prompted 应为 true，实际 ${String(prompted)}`)
    recordCheck('client-state/tool-work-directory-prompted', { value: prompted })

    const marker = await requestOk(
      rpc,
      'aiChat.storageGet',
      { key: 'client-state/e2eMarker' },
      'aiChat.storageGet(client-state/e2eMarker)',
    )
    assert(marker === E2E_MARKER, `client-state/e2eMarker 应为 ${E2E_MARKER}，实际 ${String(marker)}`)
    recordCheck('client-state/e2eMarker', { value: marker })
  } finally {
    rpc.close()
  }
}

async function runManagedScenario(backendExe) {
  const session = createSession('eucli-studio-verify-testdata', { repoRoot: REPO_ROOT })
  try {
    const webPort = session.trackPort(await reserveLoopbackPort())
    const fixtures = generateManagedFixtures(session.dataDir)
    recordCheck('generate-fixtures', fixtures)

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
      {
        cwd: REPO_ROOT,
        env: session.isolatedEnv(),
      },
    )
    recordCheck('instance-up', { sessionId: session.id, webPort })

    const endpoint = await waitForDevEndpoint(webPort, session.dataDir, harness)
    const wsPort = Number(new URL(endpoint.url).port)
    if (Number.isInteger(wsPort) && wsPort > 0) session.trackPort(wsPort)
    recordCheck('dev-endpoint', {
      url: endpoint.url,
      dataDir: endpoint.dataDir,
      cacheControl: endpoint.cacheControl,
    })

    await verifySidecarRpc(endpoint)

    const wallpapers = assertPngWallpapers(session.dataDir, WALLPAPER_COUNT)
    recordCheck('wallpapers', wallpapers)

    await session.stopAll()
    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-testdata')
    session.assertWorkspaceClean('verify-testdata')
    recordCheck('isolation-clean', { portsClosed: true, sentinelClean: true, workspaceClean: true })
  } finally {
    await session.close({ verifyPorts: false })
  }
}

// ---------------------------------------------------------------------------
// 场景 B：冻结异常样本反证与 clean 安全回收
// ---------------------------------------------------------------------------

function sidecarEnvironment(dataDir, token) {
  return {
    ...process.env,
    FW_APP_SESSION_TOKEN: token,
    FW_APP_DATA_DIR: dataDir,
    EUCLI_STUDIO_RELEASE_JSON: readReleaseJson(),
  }
}

function waitForSidecarReady(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buffer = ''
    let settled = false
    const timer = setTimeout(() => settle(new Error(`等待侧车 ready 帧超时（${timeoutMs}ms）`)), timeoutMs)

    function settle(error, value) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdout.off('data', onData)
      child.off('exit', onExit)
      child.off('error', onError)
      if (error) reject(error)
      else resolve(value)
    }

    function onData(chunk) {
      buffer += chunk.toString('utf8')
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        index = buffer.indexOf('\n')
        if (line === '') continue
        let frame = null
        try {
          frame = JSON.parse(line)
        } catch {
          continue
        }
        if (frame?.type !== 'ready') continue
        const url = String(frame?.ipc?.url || '').trim()
        if (!url.startsWith('ws://127.0.0.1:')) {
          settle(new Error(`侧车 ready 帧的 ipc.url 不合法：${url || '(空)'}`))
          return
        }
        settle(null, { url })
      }
    }

    function onExit(code, signal) {
      settle(new Error(`侧车在就绪前退出（code=${code ?? 'null'}, signal=${signal ?? 'null'}）`))
    }

    function onError(error) {
      settle(new Error(`侧车启动失败：${errorText(error)}`))
    }

    child.stdout.on('data', onData)
    child.once('exit', onExit)
    child.once('error', onError)
  })
}

function stopSidecar(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        // 进程可能已经退出，这里无需处理。
      }
    }, STOP_CHILD_TIMEOUT_MS)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    try {
      child.kill()
    } catch {
      clearTimeout(timer)
      resolve()
    }
  })
}

function assertFutureVersionRejected(backendExe, dataDir) {
  const token = crypto.randomBytes(32).toString('hex')
  const result = spawnSync(backendExe, ['-data-dir', dataDir, '-token', token], {
    cwd: REPO_ROOT,
    env: sidecarEnvironment(dataDir, token),
    encoding: 'utf8',
    windowsHide: true,
    timeout: SIDECAR_EXIT_TIMEOUT_MS,
  })
  if (result.error) throw new Error(`future-version 侧车无法执行：${errorText(result.error)}`)
  const stderr = String(result.stderr || '')
  assert(result.status !== 0 && result.status !== null, `future-version 侧车应显式失败，实际退出码 ${result.status ?? 'null'}`)
  assert(stderr.includes('数据版本'), `future-version 侧车 stderr 未报告数据版本拦截：${compactOutput(stderr)}`)
  assert(stderr.includes('999'), `future-version 侧车 stderr 未包含高版本号 999：${compactOutput(stderr)}`)
  assert(
    stderr.includes('高于当前程序支持的版本'),
    `future-version 侧车 stderr 未报告高版本拦截文案：${compactOutput(stderr)}`,
  )
  return { status: result.status, errorLine: compactOutput(stderr, 300) }
}

async function assertCorruptConfigRejected(backendExe, dataDir) {
  const configPath = path.join(dataDir, 'eucli-studio-client-config.json')
  const originalBytes = fs.readFileSync(configPath)
  const token = crypto.randomBytes(32).toString('hex')

  const child = spawn(backendExe, ['-data-dir', dataDir, '-token', token], {
    cwd: REPO_ROOT,
    env: sidecarEnvironment(dataDir, token),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })

  let frame = null
  let rpc = null
  try {
    const ready = await waitForSidecarReady(child, SIDECAR_READY_TIMEOUT_MS)
    rpc = await SidecarRpcClient.connect(ready.url, token)
    await requestOk(rpc, 'aiChat.healthCheck', {}, 'aiChat.healthCheck（corrupt-config）')
    frame = await rpc.request('eucli.config.get', {})
  } catch (error) {
    throw new Error(`${errorText(error)}${stderr ? `\n侧车 stderr：${compactOutput(stderr)}` : ''}`)
  } finally {
    if (rpc) rpc.close()
    await stopSidecar(child)
  }

  assert(frame?.ok === false, 'corrupt-config 下 eucli.config.get 必须显式返回错误')
  const message = String(frame?.error?.message || '').trim()
  assert(message !== '', 'corrupt-config 下 eucli.config.get 错误缺少 message')
  assert(/json/iu.test(message), `corrupt-config 错误文案未指向 JSON 解析失败：${message}`)

  const afterBytes = fs.readFileSync(configPath)
  assert(afterBytes.equals(originalBytes), 'corrupt-config 的损坏字节被侧车静默覆盖')
  return { code: frame?.error?.code || null, message }
}

async function runLegacyScenario(backendExe, tempRoot) {
  const outDir = path.join(tempRoot, 'legacy')
  const generated = runTestdata(
    ['generate', '--out', outDir, '--topics', 'corrupt-and-legacy', '--json'],
    'corrupt-and-legacy 生成',
  )
  assert(generated.ok === true, 'corrupt-and-legacy 生成未返回 ok: true')
  for (const variant of ['future-version', 'corrupt-config']) {
    assert(fs.existsSync(path.join(outDir, variant)), `缺少冻结变体目录：${variant}`)
  }
  recordCheck('legacy-generate', { topics: generated.topics, variants: generated.counts?.['corrupt-and-legacy']?.variants })

  const future = assertFutureVersionRejected(backendExe, path.join(outDir, 'future-version'))
  recordCheck('future-version-rejected', future)

  const corrupt = await assertCorruptConfigRejected(backendExe, path.join(outDir, 'corrupt-config'))
  recordCheck('corrupt-config-rejected', corrupt)

  const cleaned = runTestdata(['clean', '--out', outDir, '--json'], '测试数据清理')
  assert(cleaned.ok === true, 'eucli-testdata clean 未返回 ok: true')
  assert(cleaned.removed === true, 'eucli-testdata clean 未返回 removed: true')
  assert(!fs.existsSync(outDir), `eucli-testdata clean 后目录仍然存在：${outDir}`)
  recordCheck('clean-removed', { outDir, removed: cleaned.removed })

  const plainDir = path.join(tempRoot, 'plain-dir')
  fs.mkdirSync(plainDir, { recursive: true })
  fs.writeFileSync(path.join(plainDir, 'keep.txt'), 'keep\n', 'utf8')
  const rejected = runProcess(process.execPath, [TESTDATA_CLI, 'clean', '--out', plainDir, '--json'])
  assert(rejected.status !== 0 && fs.existsSync(path.join(plainDir, 'keep.txt')), 'eucli-testdata clean 未拒绝普通目录')
  recordCheck('clean-reject-plain-dir', { rejected: true })
}

async function main() {
  if (process.argv.includes('-h') || process.argv.includes('--help')) {
    process.stdout.write(
      '用法：node .dev-tools/general-verification-tools/verify-testdata/run.mjs\n' +
        '说明：在仓内自隔离会话内端到端验证 eucli-testdata、真实侧车 RPC 与异常样本反证。\n',
    )
    return 0
  }

  const startedAt = Date.now()
  let tempRoot = ''
  try {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'eucli-verify-testdata-'))
    log(`临时目录：${tempRoot}`)

    const backendExe = path.join(tempRoot, SIDECAR_EXE_NAME)
    log('现场编译最新 backend-go 侧车到临时目录…')
    const build = spawnSync('go', ['-C', 'backend-go', 'build', '-o', backendExe, '.'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      windowsHide: true,
      timeout: BACKEND_BUILD_TIMEOUT_MS,
      env: process.env,
    })
    if (build.error) throw new Error(`无法执行 go 编译：${errorText(build.error)}`)
    if (build.status !== 0) throw new Error(`go build 失败（退出码 ${build.status ?? 'null'}）`)
    assert(fs.existsSync(backendExe) && fs.statSync(backendExe).size > 0, `go build 未产出有效侧车：${backendExe}`)
    recordCheck('backend-build', { backendExe })

    await runManagedScenario(backendExe)
    await runLegacyScenario(backendExe, tempRoot)

    log(`PASS：verify-testdata 全部 ${checks.length} 项检查通过（总耗时 ${Date.now() - startedAt}ms）`)
    return 0
  } catch (error) {
    warn(`失败：${errorText(error)}`)
    return 1
  } finally {
    if (tempRoot) {
      fs.rmSync(tempRoot, { recursive: true, force: true })
      log(`已清理临时目录：${tempRoot}`)
    }
  }
}

const invokedUrl = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : ''
const isMain = IS_WINDOWS
  ? invokedUrl.toLowerCase() === import.meta.url.toLowerCase()
  : invokedUrl === import.meta.url

if (isMain) {
  main().then((code) => {
    process.exitCode = code
  })
}

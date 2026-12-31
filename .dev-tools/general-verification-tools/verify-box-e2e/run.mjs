#!/usr/bin/env node
// verify-box-e2e：真实 eucli-box + 真实 eucli-studio 双端全链路无头浏览器 E2E 验收原子。
//
// 零硬编码宿主路径：真实 eucli-box 二进制严格按 `--box-bin` > `EUCLI_BOX_BIN` > `--box-repo` 现场编译解析。
// 在单一 localinst 隔离会话内同时拉起：
//   1. 轻量本地 OpenAI 兼容 SSE 模拟大模型（mock-openai.mjs）与自包含 Go 模拟供应商插件（mock-provider-plugin/）；
//   2. 真实隔离 eucli-box 进程（冷启动初始化、通过真实 HTTP API 导入供应商插件、配置 API + 插件双模式供应商、角色与会话）；
//   3. 真实 eucli-studio backend-go 侧车 + Vite 开发桥接 + 无头 Chromium/Edge 原生 CDP；
// 完成「连接真实 eucli-box -> 进入主工作区 -> 核验 API/插件双模式供应商与已装供应商插件面板 -> 核验角色 -> 发起真实流式对话（Browser -> Studio -> Box -> Mock LLM -> Box -> Studio -> Browser）-> 刷新验证持久化 -> 零异常与彻底零泄漏回收」。
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  addInitScript,
  attachPageTarget,
  captureScreenshot,
  collectDiagnostics,
  createSession,
  evaluate,
  launchHeadlessBrowser,
  navigate,
  reserveLoopbackPort,
  resolveBrowserExecutable,
  setViewport,
  waitForPageTarget,
} from '../../common/node-cdp/index.mjs'
import {
  INIT_ERROR_CAPTURE_SCRIPT,
  READ_UNCAUGHT_ERRORS_EXPR,
  SIDECAR_EXE_NAME,
  assertZeroBrowserErrors,
  clickSettingsPanelButtonContaining,
  closeSettingsPage,
  dismissToolWorkDirectoryPromptIfOpen,
  drillIntoHomeRole,
  listHomeRoleCards,
  openFirstSessionOrCreate,
  openHomeBrowser,
  openSettingsPage,
  prepareStudioBackendExe,
  reloadAndVerifyPersistedMessages,
  selectSettingsTab,
  sendChatMessageAndWaitReply,
  submitBoxConnection,
  waitForActiveSettingsPanelText,
  waitForStudioDevEndpoint,
  waitForWorkspaceReady,
} from '../../common/studio-cdp.mjs'
import {
  importProviderPluginArchive,
  launchIsolatedRealBox,
  prepareIsolatedBoxBinary,
  readStudioReleaseMetadata,
  resolveBoxBinarySource,
  seedRealBoxEntities,
} from './box-runner.mjs'
import { defaultMockOpenAiReply, startMockOpenAiServer } from './mock-openai.mjs'
import { createBranchAwareReplyBuilder, runRealBoxBranchViewCheck } from './branch-view-check.mjs'
import { buildMockProviderPluginArchive } from './mock-provider-plugin.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')

const REPORT_NAME = 'verify-box-e2e.report.json'
const SCREENSHOT_NAME = 'box-e2e-verified.png'
const SCREENSHOT_MIN_BYTES = 1024

export const BOX_E2E_CHAT_PROMPT = '请执行真实双端流式对话与落盘验证 BOX-E2E-PING-01'
export const BOX_E2E_EXPECTED_REPLY = defaultMockOpenAiReply({ lastUserMessage: BOX_E2E_CHAT_PROMPT })

const HELP_TEXT = `真实 eucli-box + eucli-studio 双端自动 E2E 验收（verify-box-e2e）

用法：
  node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs [选项]
  node scripts/run-eucli-actions.mjs atom-e2e-with-box -- [选项]

选项：
  --box-bin <path>      真实 eucli-box 可执行文件路径（最高优先级；其次读取 EUCLI_BOX_BIN）
  --box-repo <dir>      可选：eucli-box 源码仓路径，在临时隔离目录现场 go build
  --backend-exe <path>  复用指定 ${SIDECAR_EXE_NAME}；缺省在临时隔离会话内现场编译
  -h, --help            显示本帮助
`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function log(message) {
  process.stdout.write(`[verify-box-e2e] ${message}\n`)
}

export function parseArgs(argv) {
  const options = { boxBin: '', boxRepo: '', backendExe: '', help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const readVal = (flag) => {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error(`${flag} 缺少路径参数`)
      i += 1
      return value
    }
    if (arg === '--box-bin') options.boxBin = readVal('--box-bin')
    else if (arg.startsWith('--box-bin=')) options.boxBin = arg.slice('--box-bin='.length)
    else if (arg === '--box-repo') options.boxRepo = readVal('--box-repo')
    else if (arg.startsWith('--box-repo=')) options.boxRepo = arg.slice('--box-repo='.length)
    else if (arg === '--backend-exe') options.backendExe = readVal('--backend-exe')
    else if (arg.startsWith('--backend-exe=')) options.backendExe = arg.slice('--backend-exe='.length)
    else if (arg === '-h' || arg === '--help') options.help = true
    else throw new Error(`未知参数：${arg}`)
  }
  return options
}

export async function runVerification(options) {
  // Fail fast before creating temp session if no real eucli-box source was provided.
  const boxSource = resolveBoxBinarySource({
    boxBin: options.boxBin,
    boxRepo: options.boxRepo,
    env: process.env,
    cwd: process.cwd(),
  })
  const studioRelease = readStudioReleaseMetadata(REPO_ROOT)

  const session = createSession('eucli-studio-box-e2e', { repoRoot: REPO_ROOT })
  let mockLlm = null
  let browser = null
  let connection = null
  let diagnostics = null
  let keepOnFailure = false

  const checks = []
  const recordCheck = (name, detail) => checks.push({ name, ok: true, detail })

  const report = {
    ok: false,
    sessionId: session.id,
    boxSource: boxSource.source,
    boxPort: null,
    mockLlmPort: null,
    webPort: null,
    screenshot: '',
    checks,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  }

  try {
    // 1. 启动本地 OpenAI 兼容模拟大模型，并现场编译模拟供应商插件安装包
    const llmPort = session.trackPort(await reserveLoopbackPort())
    report.mockLlmPort = llmPort
    mockLlm = await startMockOpenAiServer({
      port: llmPort,
      modelId: 'e2e-mock-model',
      chunkDelayMs: 20,
      replyBuilder: createBranchAwareReplyBuilder(),
    })
    log(`OpenAI 兼容模拟大模型已启动：${mockLlm.baseUrl}`)

    const mockPlugin = buildMockProviderPluginArchive({
      tempDir: session.tempDir,
      compatibility: studioRelease,
      log,
    })

    // 2. 准备并启动真实隔离 eucli-box，核验冷启动就绪，导入真实供应商插件并配置双模式供应商与角色
    const boxExe = prepareIsolatedBoxBinary(boxSource, session.tempDir, log)
    const realBox = await launchIsolatedRealBox({
      session,
      binaryPath: boxExe,
      studioRelease,
      log,
    })
    report.boxPort = realBox.port

    await importProviderPluginArchive({
      baseUrl: realBox.baseUrl,
      apiKey: realBox.apiKey,
      studioRelease,
      archivePath: mockPlugin.archivePath,
      pluginId: mockPlugin.pluginId,
      expectedVersion: mockPlugin.pluginVersion,
      log,
    })

    const seeded = await seedRealBoxEntities({
      baseUrl: realBox.baseUrl,
      apiKey: realBox.apiKey,
      studioRelease,
      mockLlmBaseUrl: mockLlm.baseUrl,
      plugin: mockPlugin,
    })
    log(
      `真实 eucli-box 已配置 API 供应商（${seeded.providerName}）、插件供应商（${seeded.pluginProvider.providerName}）与角色（${seeded.roleName}）`,
    )
    recordCheck('real-box-startup-and-seed', {
      boxVersion: realBox.releaseInfo.version,
      dataVersion: realBox.releaseInfo.dataVersion || '',
      providerId: seeded.providerId,
      pluginId: seeded.pluginProvider.pluginId,
      pluginProviderId: seeded.pluginProvider.providerId,
      roleId: seeded.roleId,
      sessionId: seeded.sessionId,
    })

    // 3. 编译/复用真实 eucli-studio backend-go 侧车并启动 Vite 开发桥接
    const backendExe = prepareStudioBackendExe({
      repoRoot: REPO_ROOT,
      requestedExe: options.backendExe,
      tempDir: session.tempDir,
      log,
    })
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

    const endpoint = await waitForStudioDevEndpoint(webPort, session.dataDir, harness)
    const wsPort = Number(new URL(endpoint.url).port)
    if (Number.isInteger(wsPort) && wsPort > 0) session.trackPort(wsPort)
    recordCheck('studio-dev-endpoint', endpoint)

    // 4. 启动无头 Chromium/Edge 原生 CDP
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

    // 5. 连接真实 eucli-box -> 进入主工作区
    await submitBoxConnection(connection, { boxUrl: realBox.baseUrl, boxKey: realBox.apiKey })
    await waitForWorkspaceReady(connection, { timeoutMs: 45_000 })
    const dismissedPrompt = await dismissToolWorkDirectoryPromptIfOpen(connection, { probeMs: 1200 })
    log(`已连接真实 eucli-box 并进入主工作区（首次工作目录引导关闭=${dismissedPrompt}）`)
    recordCheck('connect-real-box', { connected: true, dismissedPrompt })

    // 6. 核验真实 eucli-box 提供的 API/插件双模式供应商、已装供应商插件与角色数据
    await openSettingsPage(connection)
    await selectSettingsTab(connection, '供应商管理')
    const providersPanelText = await waitForActiveSettingsPanelText(
      connection,
      [
        seeded.providerName,
        mockLlm.baseUrl,
        seeded.pluginProvider.providerName,
        `供应商插件 · ${seeded.pluginProvider.pluginName}`,
      ],
      { description: '真实 eucli-box API 与插件双模式供应商渲染' },
    )
    await clickSettingsPanelButtonContaining(connection, seeded.pluginProvider.providerName)
    await waitForActiveSettingsPanelText(
      connection,
      [seeded.pluginProvider.pluginName, seeded.pluginProvider.modelId],
      { description: '真实 eucli-box 插件模式供应商详情面板渲染' },
    )

    await selectSettingsTab(connection, '供应商插件管理')
    const pluginsPanelText = await waitForActiveSettingsPanelText(
      connection,
      [seeded.pluginProvider.pluginName, `v${seeded.pluginProvider.pluginVersion}`],
      { description: '真实 eucli-box 已装供应商插件渲染' },
    )
    await closeSettingsPage(connection)

    await openHomeBrowser(connection)
    const roleCards = await listHomeRoleCards(connection)
    assert(
      roleCards.some((card) => card.roleId === seeded.roleId && card.text.includes(seeded.roleName)),
      `主页未渲染真实 eucli-box 角色 ${seeded.roleName}：${JSON.stringify(roleCards)}`,
    )
    await drillIntoHomeRole(connection, seeded.roleId, seeded.roleName)
    const openedSession = await openFirstSessionOrCreate(connection)
    log(`真实双模式供应商、供应商插件与角色核验通过，已进入会话（mode=${openedSession.mode}）`)
    recordCheck('real-box-provider-and-role', {
      apiProviderName: seeded.providerName,
      apiProviderVisible: providersPanelText.includes(seeded.providerName),
      pluginProviderName: seeded.pluginProvider.providerName,
      pluginProviderVisible: providersPanelText.includes(seeded.pluginProvider.providerName),
      installedPluginName: seeded.pluginProvider.pluginName,
      installedPluginVisible: pluginsPanelText.includes(seeded.pluginProvider.pluginName),
      roleName: seeded.roleName,
      openedSession,
    })

    // 7. 发起真实双端流式对话 -> 命中真实 eucli-box -> 命中 mock LLM -> 渲染流式回复 -> 刷新验证真实落盘持久化
    const streamResult = await sendChatMessageAndWaitReply(connection, {
      promptText: BOX_E2E_CHAT_PROMPT,
      expectedReplySubstring: BOX_E2E_EXPECTED_REPLY,
      timeoutMs: 45_000,
    })
    assert(
      mockLlm.requests.some((req) => req.lastUserMessage.includes(BOX_E2E_CHAT_PROMPT)),
      `模拟上游大模型未收到预期用户消息：${JSON.stringify(mockLlm.requests)}`,
    )
    log(`真实双端流式对话通过（上游大模型命中次数=${mockLlm.requests.length}）`)

    const screenshotPath = path.join(session.evidenceDir, SCREENSHOT_NAME)
    const screenshotBytes = await captureScreenshot(connection, screenshotPath)
    assert(screenshotBytes > SCREENSHOT_MIN_BYTES, `双端 E2E 截图体积不足：${screenshotBytes}B`)
    report.screenshot = screenshotPath

    const uncaughtBeforeReload = (await evaluate(connection, READ_UNCAUGHT_ERRORS_EXPR)) || []
    const persisted = await reloadAndVerifyPersistedMessages(connection, {
      promptText: BOX_E2E_CHAT_PROMPT,
      expectedReplySubstring: BOX_E2E_EXPECTED_REPLY,
      timeoutMs: 40_000,
    })
    log('刷新页面后真实 eucli-box 对话持久化核验通过')
    recordCheck('real-chat-stream-and-persistence', {
      streamed: streamResult,
      persisted,
      upstreamHits: mockLlm.requests.length,
      screenshotBytes,
    })

    // 7.5 真实双端会话分支视图切换与运行落点全链路验收（重生 / 首轮同级切 / 树点选分叉 / 多枝续发 / 删除退回）
    const branchViewResult = await runRealBoxBranchViewCheck(connection, {
      initialReplyText: BOX_E2E_EXPECTED_REPLY,
      log,
    })
    recordCheck('real-box-session-branch-view', branchViewResult)

    // 8. 断言 0 控制台未预期错误、0 页面异常并彻底回收双端进程、端口与临时目录
    const errorSummary = await assertZeroBrowserErrors(connection, diagnostics, {
      extraUncaught: uncaughtBeforeReload,
    })
    log(`控制台与异常检查通过（总 console.error=${errorSummary.totalConsoleErrors}，已知噪声=${errorSummary.knownNoiseCount}，未预期=0）`)
    recordCheck('browser-diagnostics', errorSummary)

    diagnostics.dispose()
    diagnostics = null
    connection.close()
    connection = null
    await browser.close()
    browser = null

    await session.stopAll()
    await mockLlm.close()
    mockLlm = null

    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-box-e2e')
    session.assertWorkspaceClean('verify-box-e2e')

    report.ok = true
    report.finishedAt = new Date().toISOString()
    session.writeEvidenceJson(REPORT_NAME, report)
    log(`PASS：真实 eucli-box + eucli-studio 双端自动 E2E 验收通过（session=${session.id}）`)
    return 0
  } catch (error) {
    keepOnFailure = true
    report.error = String(error?.message || error)
    report.finishedAt = new Date().toISOString()
    const reportPath = session.writeEvidenceJson(REPORT_NAME, report)
    process.stderr.write(`[verify-box-e2e] 验收失败：${report.error}\n`)
    process.stderr.write(`[verify-box-e2e] 留证报告：${reportPath}\n`)
    return 1
  } finally {
    diagnostics?.dispose()
    connection?.close()
    if (browser) await browser.close()
    if (mockLlm) await mockLlm.close()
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

const isDirectEntry = process.argv[1] && new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href === import.meta.url
if (isDirectEntry) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((error) => {
      process.stderr.write(`[verify-box-e2e] ${String(error?.message || error)}\n`)
      process.exitCode = 2
    })
}

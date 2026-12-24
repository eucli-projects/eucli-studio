#!/usr/bin/env node
// verify-ui-workspace：eucli-studio 主工作区全流程无头浏览器验收原子（零外部依赖原生 CDP + eucli-mock-box）。
//
// 在 localinst 隔离会话内拉起确定性 eucli-mock-box（初始 migrating 态）、真实 backend-go 侧车与
// scripts/dev-web-harness.mjs，由无头 Chromium/Edge 经原生 CDP 驱动核心工作区全链路：
//   1. 连接表单提交 -> 迁移进度实时遮罩展示（40% -> 80%）-> 自动切换进入主工作区；
//   2. 设置页「供应商管理」核验 API 模式 + 插件模式双供应商渲染，「供应商插件管理」核验已装插件渲染；
//   3. 主页角色浏览器多角色导航切换；
//   4. 真实发送聊天消息 -> 验证流式回复渲染 -> 刷新页面验证对话持久化；
//   5. 断言 0 控制台未预期错误、0 未捕获页面异常，保存截图留证，退出后硬核验零端口/哨兵/工作区泄漏。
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
} from '../../common/localinst/index.mjs'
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
  returnHomeRootFromBreadcrumb,
  selectSettingsTab,
  sendChatMessageAndWaitReply,
  submitBoxConnection,
  waitForActiveSettingsPanelText,
  waitForMigrationOverlay,
  waitForStudioDevEndpoint,
  waitForWorkspaceReady,
} from '../../common/studio-cdp.mjs'
import { startMockBoxServer } from '../../eucli-mock-box/index.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')

const REPORT_NAME = 'verify-ui-workspace.report.json'
const MIGRATION_SCREENSHOT_NAME = 'ui-workspace-migration.png'
const WORKSPACE_SCREENSHOT_NAME = 'ui-workspace-verified.png'
const SCREENSHOT_MIN_BYTES = 1024

export const WORKSPACE_CHAT_PROMPT = '请确认主工作区流式对话与刷新持久化 WORKSPACE-PING-01'
export const WORKSPACE_CHAT_EXPECTED_REPLY = `MockBox 回复：已收到「${WORKSPACE_CHAT_PROMPT}」`

const HELP_TEXT = `主工作区全流程界面自动化验收（verify-ui-workspace）

用法：
  node .dev-tools/general-verification-tools/verify-ui-workspace/run.mjs [选项]

选项：
  --backend-exe <path>  复用指定 ${SIDECAR_EXE_NAME}；缺省在临时隔离会话内现场编译
  -h, --help            显示本帮助
`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function log(message) {
  process.stdout.write(`[verify-ui-workspace] ${message}\n`)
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

export async function runVerification(options) {
  const session = createSession('eucli-studio-ui-workspace', { repoRoot: REPO_ROOT })
  let mockBox = null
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
    mockBoxPort: null,
    screenshots: [],
    checks,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  }

  try {
    const backendExe = prepareStudioBackendExe({
      repoRoot: REPO_ROOT,
      requestedExe: options.backendExe,
      tempDir: session.tempDir,
      log,
    })

    const mockBoxPort = session.trackPort(await reserveLoopbackPort())
    report.mockBoxPort = mockBoxPort
    mockBox = await startMockBoxServer({
      port: mockBoxPort,
      migrating: {
        stage: 'migrating',
        fromVersion: '1.2.0',
        toVersion: '1.4.0',
        stepId: 'providers-v1.3',
        stepIndex: 2,
        stepTotal: 5,
        filesCompleted: 2,
        filesTotal: 5,
        percent: 40,
        message: '正在迁移供应商与会话数据（2/5）…',
      },
      chunkDelayMs: 25,
    })
    log(`eucli-mock-box 已启动（migrating 态）：${mockBox.baseUrl}`)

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

    // 1. 连接 migrating 状态的 eucli-mock-box -> 验证迁移进度实时更新并自动切入主工作区
    await submitBoxConnection(connection, { boxUrl: mockBox.baseUrl, boxKey: mockBox.apiKey })
    const initialMigration = await waitForMigrationOverlay(
      connection,
      (state) => state.percent.includes('40%') && state.facts.includes('2 / 5'),
      { description: '迁移进度遮罩（40%, 2/5）' },
    )
    log(`迁移进度遮罩已出现：${initialMigration.title}（${initialMigration.percent}）`)

    const migrationShotPath = path.join(session.evidenceDir, MIGRATION_SCREENSHOT_NAME)
    const migrationShotBytes = await captureScreenshot(connection, migrationShotPath)
    assert(migrationShotBytes > SCREENSHOT_MIN_BYTES, `迁移遮罩截图体积不足：${migrationShotBytes}B`)
    report.screenshots.push({ name: MIGRATION_SCREENSHOT_NAME, path: migrationShotPath, bytes: migrationShotBytes })

    // 推进迁移进度并验证实时刷新，随后完成迁移验证自动进入主工作区
    mockBox.setStartupStatus({
      stage: 'verifying',
      stepIndex: 4,
      stepTotal: 5,
      filesCompleted: 4,
      filesTotal: 5,
      percent: 80,
      message: '正在核对迁移结果（4/5）…',
    })
    const advancedMigration = await waitForMigrationOverlay(
      connection,
      (state) => state.percent.includes('80%') && state.facts.includes('4 / 5'),
      { description: '迁移进度实时推进（80%, 4/5）' },
    )
    mockBox.completeMigration()
    await waitForWorkspaceReady(connection, { timeoutMs: 30_000 })
    await dismissToolWorkDirectoryPromptIfOpen(connection, { probeMs: 600 })
    log('迁移完成并自动切入主工作区')
    recordCheck('migration-to-workspace', {
      initialPercent: initialMigration.percent,
      advancedPercent: advancedMigration.percent,
      autoEnteredWorkspace: true,
    })

    // 2. 设置页：验证 API 模式 + 插件模式双供应商渲染与已装供应商插件渲染
    await openSettingsPage(connection)
    await selectSettingsTab(connection, '供应商管理')
    const providersPanelText = await waitForActiveSettingsPanelText(
      connection,
      ['Mock OpenAI API', 'Mock Zen Free', '供应商插件 · Mock Zen Provider Plugin'],
      { description: '供应商管理面板渲染 API 与插件双模式供应商' },
    )
    await clickSettingsPanelButtonContaining(connection, 'Mock Zen Free')
    await waitForActiveSettingsPanelText(
      connection,
      ['Mock Zen Provider Plugin', 'mock-zen-flash'],
      { description: '插件模式供应商详情面板渲染' },
    )

    await selectSettingsTab(connection, '供应商插件管理')
    const pluginsPanelText = await waitForActiveSettingsPanelText(
      connection,
      ['Mock Zen Provider Plugin', 'v1.0.0'],
      { description: '供应商插件管理面板渲染已装插件' },
    )
    await closeSettingsPage(connection)
    log('设置页双模式供应商与供应商插件渲染核验通过')
    recordCheck('settings-providers-and-plugins', {
      apiProviderVisible: providersPanelText.includes('Mock OpenAI API'),
      pluginProviderVisible: providersPanelText.includes('Mock Zen Free'),
      installedPluginVisible: pluginsPanelText.includes('Mock Zen Provider Plugin'),
    })

    // 3. 主页角色导航：验证双角色渲染、切换角色下钻再回到默认助手角色会话
    await openHomeBrowser(connection)
    const roleCards = await listHomeRoleCards(connection)
    assert(
      roleCards.some((card) => card.roleId === 'role-assistant' && card.text.includes('晶晶测试助手')),
      `主页缺少默认测试角色：${JSON.stringify(roleCards)}`,
    )
    assert(
      roleCards.some((card) => card.roleId === 'role-reviewer' && card.text.includes('代码审查员')),
      `主页缺少审查角色：${JSON.stringify(roleCards)}`,
    )
    await drillIntoHomeRole(connection, 'role-reviewer', '代码审查员')
    await returnHomeRootFromBreadcrumb(connection)
    await drillIntoHomeRole(connection, 'role-assistant', '晶晶测试助手')
    const openedSession = await openFirstSessionOrCreate(connection)
    log(`角色导航与会话打开通过（mode=${openedSession.mode}）`)
    recordCheck('role-navigation', {
      rolesCount: roleCards.length,
      openedSession,
    })

    // 4. 真实发送消息 -> 验证流式回复渲染 -> 刷新页面验证持久化
    const streamResult = await sendChatMessageAndWaitReply(connection, {
      promptText: WORKSPACE_CHAT_PROMPT,
      expectedReplySubstring: WORKSPACE_CHAT_EXPECTED_REPLY,
      timeoutMs: 30_000,
    })
    log('流式消息发送与回复渲染通过')

    const workspaceShotPath = path.join(session.evidenceDir, WORKSPACE_SCREENSHOT_NAME)
    const workspaceShotBytes = await captureScreenshot(connection, workspaceShotPath)
    assert(workspaceShotBytes > SCREENSHOT_MIN_BYTES, `主工作区截图体积不足：${workspaceShotBytes}B`)
    report.screenshots.push({ name: WORKSPACE_SCREENSHOT_NAME, path: workspaceShotPath, bytes: workspaceShotBytes })

    const uncaughtBeforeReload = (await evaluate(connection, READ_UNCAUGHT_ERRORS_EXPR)) || []
    const persisted = await reloadAndVerifyPersistedMessages(connection, {
      promptText: WORKSPACE_CHAT_PROMPT,
      expectedReplySubstring: WORKSPACE_CHAT_EXPECTED_REPLY,
      timeoutMs: 30_000,
    })
    log('页面刷新后对话持久化核验通过')
    recordCheck('chat-stream-and-persistence', {
      streamed: streamResult,
      persisted,
      screenshotBytes: workspaceShotBytes,
    })

    // 5. 控制台/页面异常零容忍 + 彻底回收与泄漏核验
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
    await mockBox.close()
    mockBox = null

    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-ui-workspace')
    session.assertWorkspaceClean('verify-ui-workspace')

    report.ok = true
    report.finishedAt = new Date().toISOString()
    session.writeEvidenceJson(REPORT_NAME, report)
    log(`PASS：主工作区全流程界面自动化验收通过（session=${session.id}）`)
    return 0
  } catch (error) {
    keepOnFailure = true
    report.error = String(error?.message || error)
    report.finishedAt = new Date().toISOString()
    const reportPath = session.writeEvidenceJson(REPORT_NAME, report)
    process.stderr.write(`[verify-ui-workspace] 验收失败：${report.error}\n`)
    process.stderr.write(`[verify-ui-workspace] 留证报告：${reportPath}\n`)
    return 1
  } finally {
    diagnostics?.dispose()
    connection?.close()
    if (browser) await browser.close()
    if (mockBox) await mockBox.close()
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
      process.stderr.write(`[verify-ui-workspace] ${String(error?.message || error)}\n`)
      process.exitCode = 2
    })
}

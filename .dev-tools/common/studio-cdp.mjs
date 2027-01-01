// Shared zero-dependency CDP + dev-web-harness helpers for eucli-studio workspace verification.
// Reused by verify-ui-workspace (against eucli-mock-box) and verify-box-e2e (against real eucli-box).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  clickSelector,
  evaluate,
  fillSelector,
  reload,
  samePath,
  sleep,
  waitForCondition,
} from './node-cdp/index.mjs'

const IS_WINDOWS = process.platform === 'win32'
export const SIDECAR_EXE_NAME = IS_WINDOWS ? 'eucli-studio-backend.exe' : 'eucli-studio-backend'

// Emotion dev build emits a known SSR hint for :nth-child; all other console errors must fail verification.
const EMOTION_SSR_WARNING_PATTERN = /The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering/

export function isAllowedWorkspaceConsoleNoise(line) {
  return EMOTION_SSR_WARNING_PATTERN.test(String(line || ''))
}

export const INIT_ERROR_CAPTURE_SCRIPT = `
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

export const READ_UNCAUGHT_ERRORS_EXPR = `Array.isArray(window.__eucliVerifyErrors) ? window.__eucliVerifyErrors.slice() : null`

export const COMPOSER_TEXTAREA_SELECTOR = '.fw-chat-text textarea:not([aria-hidden="true"]):not([readonly])'

export function isUsableFile(filePath) {
  try {
    const stat = fs.statSync(filePath)
    return stat.isFile() && stat.size > 0
  } catch {
    return false
  }
}

export function prepareStudioBackendExe({ repoRoot, requestedExe = '', tempDir, log = () => {} }) {
  if (requestedExe) {
    const requestedPath = path.resolve(process.cwd(), requestedExe)
    if (isUsableFile(requestedPath)) {
      log(`复用外部侧车：${requestedPath}`)
      return requestedPath
    }
    log(`--backend-exe 不可用：${requestedPath}，改为现场编译`)
  }
  const exePath = path.join(tempDir, SIDECAR_EXE_NAME)
  log('现场编译最新 backend-go 侧车到隔离临时目录…')
  const build = spawnSync('go', ['-C', 'backend-go', 'build', '-o', exePath, '.'], {
    cwd: repoRoot,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (build.error) throw new Error(`无法执行 go 编译：${build.error.message}`)
  if (build.status !== 0) throw new Error(`go build 失败（退出码 ${build.status ?? 'null'}）`)
  if (!isUsableFile(exePath)) throw new Error(`go build 未产出有效侧车：${exePath}`)
  return exePath
}

const DEV_ENDPOINT_PROBE_TIMEOUT_MS = 5_000

export async function waitForStudioDevEndpoint(webPort, expectedDataDir, harness, { probeTimeoutMs = DEV_ENDPOINT_PROBE_TIMEOUT_MS } = {}) {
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
      if (!cacheControl.toLowerCase().includes('no-store')) {
        throw new Error(`开发桥接端点 Cache-Control 缺少 no-store：${cacheControl}`)
      }
      const payload = await response.json()
      const url = String(payload?.url || '').trim()
      const token = String(payload?.token || '').trim()
      const dataDir = String(payload?.dataDir || '').trim()
      if (!url.startsWith('ws://127.0.0.1:')) throw new Error(`开发桥接端点 url 非法：${url}`)
      if (!token || !dataDir) throw new Error('开发桥接端点缺少 token 或 dataDir')
      if (!samePath(dataDir, expectedDataDir)) {
        throw new Error(`开发桥接端点 dataDir 不一致：${dataDir} ≠ ${expectedDataDir}`)
      }
      return { status: response.status, cacheControl, url, dataDir }
    },
    { timeoutMs: 60_000, intervalMs: 250 },
  )
}

export async function waitForConnectForm(connection, { timeoutMs = 30_000 } = {}) {
  return waitForCondition(
    '连接表单态就绪',
    async () => {
      const state = await evaluate(
        connection,
        `(() => {
          const form = document.querySelector('form.eucliConnectForm')
          const url = document.querySelector('#eucliBoxUrl')
          const key = document.querySelector('#eucliBoxKey')
          const loading = document.querySelector('.eucliConnectLoading')
          const title = document.querySelector('#eucliConnectTitle')
          return {
            hasForm: Boolean(form),
            urlDisabled: url ? Boolean(url.disabled) : true,
            keyDisabled: key ? Boolean(key.disabled) : true,
            loading: Boolean(loading),
            title: title ? String(title.textContent || '') : '',
          }
        })()`,
      )
      return state?.hasForm && !state.loading && !state.urlDisabled && !state.keyDisabled ? state : null
    },
    { timeoutMs, intervalMs: 150 },
  )
}

export async function submitBoxConnection(connection, { boxUrl, boxKey }) {
  await waitForConnectForm(connection)
  await fillSelector(connection, '#eucliBoxUrl', boxUrl)
  await fillSelector(connection, '#eucliBoxKey', boxKey)
  await waitForCondition(
    '连接提交按钮可用',
    async () => {
      const disabled = await evaluate(
        connection,
        `(() => {
          const btn = document.querySelector('form.eucliConnectForm button[type=submit]')
          return btn ? Boolean(btn.disabled) : true
        })()`,
      )
      return disabled === false ? true : null
    },
    { timeoutMs: 10_000, intervalMs: 100 },
  )
  await clickSelector(connection, 'form.eucliConnectForm button[type=submit]')
}

export async function waitForMigrationOverlay(connection, predicate = () => true, { timeoutMs = 20_000, description = '迁移进度遮罩' } = {}) {
  return waitForCondition(
    description,
    async () => {
      const state = await evaluate(
        connection,
        `(() => {
          const panel = document.querySelector('.eucliMigrationPanel')
          if (!panel) return null
          const title = document.querySelector('#eucliConnectTitle')?.textContent || ''
          const stage = panel.querySelector('.eucliMigrationStage')?.textContent || ''
          const percent = panel.querySelector('.eucliMigrationPercent')?.textContent || ''
          const message = panel.querySelector('.eucliMigrationMessage')?.textContent || ''
          const facts = panel.querySelector('.releaseFacts')?.textContent || ''
          return {
            title: String(title).trim(),
            stage: String(stage).trim(),
            percent: String(percent).trim(),
            message: String(message).trim(),
            facts: String(facts).trim(),
          }
        })()`,
      )
      if (!state) return null
      return predicate(state) ? state : null
    },
    { timeoutMs, intervalMs: 120 },
  )
}

export async function waitForWorkspaceReady(connection, { timeoutMs = 45_000 } = {}) {
  return waitForCondition(
    '主工作区就绪',
    async () => {
      const state = await evaluate(
        connection,
        `(() => {
          const overlay = document.querySelector('.eucliConnectOverlay')
          const chatRoot = document.querySelector('#eucli-studio-chat-root')
          const homeBtn = document.querySelector('button[aria-label="主页"]')
          const rolesBtn = document.querySelector('button[aria-label="角色"]')
          const workspacesBtn = document.querySelector('button[aria-label="工作区"]')
          const settingsBtn = document.querySelector('button[aria-label="设置"]')
          return {
            hasOverlay: Boolean(overlay),
            hasChatRoot: Boolean(chatRoot),
            hasHomeBtn: Boolean(homeBtn),
            hasRolesBtn: Boolean(rolesBtn),
            hasWorkspacesBtn: Boolean(workspacesBtn),
            hasSettingsBtn: Boolean(settingsBtn),
          }
        })()`,
      )
      return state && !state.hasOverlay && state.hasChatRoot && state.hasHomeBtn && state.hasRolesBtn && state.hasWorkspacesBtn && state.hasSettingsBtn ? state : null
    },
    { timeoutMs, intervalMs: 150 },
  )
}

export async function dismissToolWorkDirectoryPromptIfOpen(connection, { probeMs = 800 } = {}) {
  const deadline = Date.now() + probeMs
  while (Date.now() < deadline) {
    const dismissed = await evaluate(
      connection,
      `(() => {
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'))
        const dialog = dialogs.find((el) => (el.textContent || '').includes('AI 工具的工作目录'))
        if (!dialog) return 'absent'
        const buttons = Array.from(dialog.querySelectorAll('button'))
        const closeBtn = buttons.find((btn) => (btn.textContent || '').trim() === '关闭')
        if (!closeBtn) return 'open-no-close'
        closeBtn.click()
        return 'clicked'
      })()`,
    )
    if (dismissed === 'clicked') {
      await waitForCondition(
        '工具工作目录引导弹窗关闭',
        async () => {
          const stillOpen = await evaluate(
            connection,
            `Array.from(document.querySelectorAll('[role="dialog"]')).some((el) => (el.textContent || '').includes('AI 工具的工作目录'))`,
          )
          return stillOpen === false ? true : null
        },
        { timeoutMs: 10_000, intervalMs: 100 },
      )
      return true
    }
    await sleep(120)
  }
  return false
}

export async function openSettingsPage(connection) {
  await clickSelector(connection, 'button[aria-label="设置"]')
  await waitForCondition(
    '设置页可见',
    async () => {
      const visible = await evaluate(
        connection,
        `(() => {
          const nav = document.querySelector('nav[aria-label="设置分区"]')
          if (!nav) return false
          const style = window.getComputedStyle(nav)
          return style.visibility !== 'hidden' && style.display !== 'none'
        })()`,
      )
      return visible === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )
}

export async function selectSettingsTab(connection, tabLabel) {
  const clicked = await evaluate(
    connection,
    `(() => {
      const nav = document.querySelector('nav[aria-label="设置分区"]')
      if (!nav) return false
      const btn = Array.from(nav.querySelectorAll('button'))
        .find((node) => (node.textContent || '').trim() === ${JSON.stringify(tabLabel)})
      if (!btn) return false
      btn.click()
      return true
    })()`,
  )
  if (clicked !== true) {
    throw new Error(`设置分区中未找到标签：${tabLabel}`)
  }
}

export async function waitForActiveSettingsPanelText(connection, expectedSubstrings, { timeoutMs = 15_000, description = '设置面板内容' } = {}) {
  const needles = Array.isArray(expectedSubstrings) ? expectedSubstrings : [expectedSubstrings]
  return waitForCondition(
    description,
    async () => {
      const text = await evaluate(
        connection,
        `(() => {
          const nav = document.querySelector('nav[aria-label="设置分区"]')
          if (!nav || !nav.parentElement) return ''
          const panelHost = nav.parentElement.children[1]
          if (!panelHost) return ''
          const active = Array.from(panelHost.children).find((el) => {
            if (el.getAttribute('aria-hidden') === 'true') return false
            const style = window.getComputedStyle(el)
            return style.visibility !== 'hidden' && style.display !== 'none'
          })
          return active ? String(active.innerText || active.textContent || '') : ''
        })()`,
      )
      const content = String(text || '')
      return needles.every((needle) => content.includes(needle)) ? content : null
    },
    { timeoutMs, intervalMs: 150 },
  )
}

export async function clickSettingsPanelButtonContaining(connection, substring) {
  const clicked = await evaluate(
    connection,
    `(() => {
      const nav = document.querySelector('nav[aria-label="设置分区"]')
      if (!nav || !nav.parentElement) return false
      const panelHost = nav.parentElement.children[1]
      if (!panelHost) return false
      const active = Array.from(panelHost.children).find((el) => el.getAttribute('aria-hidden') !== 'true')
      if (!active) return false
      const btn = Array.from(active.querySelectorAll('button'))
        .find((node) => (node.textContent || '').includes(${JSON.stringify(substring)}))
      if (!btn) return false
      btn.click()
      return true
    })()`,
  )
  if (clicked !== true) {
    throw new Error(`当前设置面板中未找到包含「${substring}」的按钮`)
  }
}

export async function closeSettingsPage(connection) {
  const clicked = await evaluate(
    connection,
    `(() => {
      const header = document.querySelector('header.MuiAppBar-root')
      if (!header) return false
      const btn = header.querySelector('button')
      if (!btn) return false
      btn.click()
      return true
    })()`,
  )
  if (clicked !== true) throw new Error('无法点击顶栏返回按钮退出设置页')
  await waitForWorkspaceReady(connection, { timeoutMs: 15_000 })
}

export async function openHomeBrowser(connection) {
  await clickSelector(connection, 'button[aria-label="角色"]')
  await waitForCondition(
    '角色浏览模态窗可见',
    async () => {
      const visible = await evaluate(
        connection,
        `(() => {
          const dialog = document.querySelector('[data-entity-browser-dialog="1"]')
          const el = dialog ? dialog.querySelector('[data-home-browser="1"]') : null
          if (!el) return false
          const style = window.getComputedStyle(el)
          return style.visibility !== 'hidden' && style.display !== 'none'
        })()`,
      )
      return visible === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )
}

export async function openHomeSurface(connection) {
  await clickSelector(connection, 'button[aria-label="主页"]')
  await waitForCondition(
    '动效主页舞台可见',
    async () => {
      const visible = await evaluate(
        connection,
        `(() => {
          const el = document.querySelector('[data-home-stage="1"]')
          if (!el) return false
          const style = window.getComputedStyle(el)
          return style.visibility !== 'hidden' && style.display !== 'none'
        })()`,
      )
      return visible === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )
}

export async function closeEntityBrowserByBackdrop(connection) {
  const clickPoint = await evaluate(
    connection,
    `(() => {
      const dialog = document.querySelector('[data-entity-browser-dialog="1"]')
      if (!dialog) return null
      const rect = dialog.getBoundingClientRect()
      if (rect.left > 16) return { x: Math.max(8, Math.floor(rect.left / 2)), y: Math.floor(window.innerHeight / 2) }
      if (rect.top > 16) return { x: Math.floor(window.innerWidth / 2), y: Math.max(8, Math.floor(rect.top / 2)) }
      return { x: 8, y: 8 }
    })()`,
  )
  if (!clickPoint) throw new Error('未找到角色/工作区浏览模态窗以触发失焦关闭')
  await connection.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: clickPoint.x,
    y: clickPoint.y,
    button: 'none',
  })
  await connection.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: clickPoint.x,
    y: clickPoint.y,
    button: 'left',
    clickCount: 1,
  })
  await connection.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: clickPoint.x,
    y: clickPoint.y,
    button: 'left',
    clickCount: 1,
  })
  await waitForCondition(
    '角色/工作区浏览模态窗已关闭',
    async () => {
      const stillOpen = await evaluate(
        connection,
        `Boolean(document.querySelector('[data-entity-browser-dialog="1"]'))`,
      )
      return stillOpen === false ? true : null
    },
    { timeoutMs: 10_000, intervalMs: 120 },
  )
}

export async function listHomeRoleCards(connection) {
  return evaluate(
    connection,
    `Array.from(document.querySelectorAll('[data-home-role-card]')).map((el) => ({
      roleId: String(el.getAttribute('data-home-role-card') || ''),
      text: String(el.textContent || '').trim(),
    }))`,
  )
}

export async function drillIntoHomeRole(connection, roleId, expectedRoleName) {
  await clickSelector(connection, `[data-home-role-card=${JSON.stringify(roleId)}]`)
  await waitForCondition(
    `下钻角色 ${expectedRoleName}`,
    async () => {
      const breadcrumb = await evaluate(
        connection,
        `String(document.querySelector('nav[aria-label="主页路径导航"]')?.textContent || '')`,
      )
      return breadcrumb.includes(expectedRoleName) ? breadcrumb : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )
}

export async function returnHomeRootFromBreadcrumb(connection) {
  const clicked = await evaluate(
    connection,
    `(() => {
      const nav = document.querySelector('nav[aria-label="主页路径导航"]')
      if (!nav) return false
      const btn = Array.from(nav.querySelectorAll('button')).find((node) => {
        const text = (node.textContent || '').trim()
        return text === '角色' || text === '工作区'
      })
      if (!btn) return false
      btn.click()
      return true
    })()`,
  )
  if (clicked !== true) {
    await clickSelector(connection, 'button[aria-label="返回上一级"]')
  }
  await waitForCondition(
    '返回角色卡片列表',
    async () => {
      const count = await evaluate(connection, `document.querySelectorAll('[data-home-role-card]').length`)
      return Number(count) > 0 ? count : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )
}

export async function openFirstSessionOrCreate(connection) {
  const opened = await evaluate(
    connection,
    `(() => {
      const row = document.querySelector('[data-home-session-row]')
      if (row) {
        row.click()
        return { mode: 'existing', sessionId: row.getAttribute('data-home-session-row') || '' }
      }
      const browser = document.querySelector('[data-home-browser="1"]')
      const createBtn = browser
        ? Array.from(browser.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '新建会话')
        : null
      if (createBtn) {
        createBtn.click()
        return { mode: 'created', sessionId: '' }
      }
      return null
    })()`,
  )
  if (!opened) throw new Error('在角色会话页未找到已有会话行或「新建会话」按钮')
  await waitForComposerReady(connection)
  return opened
}

export async function waitForComposerReady(connection, { timeoutMs = 20_000 } = {}) {
  return waitForCondition(
    '聊天输入框就绪',
    async () => {
      const ready = await evaluate(
        connection,
        `(() => {
          const area = document.querySelector(${JSON.stringify(COMPOSER_TEXTAREA_SELECTOR)})
          if (!area || area.disabled) return false
          const rect = area.getBoundingClientRect()
          return rect.width > 40 && rect.height > 10
        })()`,
      )
      return ready === true ? true : null
    },
    { timeoutMs, intervalMs: 120 },
  )
}

export async function sendChatMessageAndWaitReply(
  connection,
  { promptText, expectedReplySubstring, timeoutMs = 45_000 },
) {
  await waitForComposerReady(connection)
  await fillSelector(connection, COMPOSER_TEXTAREA_SELECTOR, promptText)

  await waitForCondition(
    '发送按钮启用',
    async () => {
      const enabled = await evaluate(
        connection,
        `(() => {
          const area = document.querySelector('[data-area="composer-actions"]')
          if (!area) return false
          const btn = Array.from(area.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '发送')
          return Boolean(btn && !btn.disabled)
        })()`,
      )
      return enabled === true ? true : null
    },
    { timeoutMs: 10_000, intervalMs: 100 },
  )

  const clicked = await evaluate(
    connection,
    `(() => {
      const area = document.querySelector('[data-area="composer-actions"]')
      if (!area) return false
      const btn = Array.from(area.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '发送')
      if (!btn || btn.disabled) return false
      btn.click()
      return true
    })()`,
  )
  if (clicked !== true) throw new Error('点击发送按钮失败')

  return waitForCondition(
    '流式回复渲染完成',
    async () => {
      const state = await evaluate(
        connection,
        `(() => {
          const root = document.querySelector('#eucli-studio-chat-root')
          const text = root ? String(root.innerText || '') : ''
          const actions = document.querySelector('[data-area="composer-actions"]')
          const hasStop = actions
            ? Array.from(actions.querySelectorAll('button')).some((b) => (b.textContent || '').trim() === '停止')
            : false
          return {
            hasPrompt: text.includes(${JSON.stringify(promptText)}),
            hasReply: text.includes(${JSON.stringify(expectedReplySubstring)}),
            hasStop,
          }
        })()`,
      )
      return state?.hasPrompt && state.hasReply && !state.hasStop ? state : null
    },
    { timeoutMs, intervalMs: 150 },
  )
}

export async function reloadAndVerifyPersistedMessages(
  connection,
  { promptText, expectedReplySubstring, timeoutMs = 35_000 },
) {
  await reload(connection, { ignoreCache: true })
  await waitForWorkspaceReady(connection, { timeoutMs })
  await dismissToolWorkDirectoryPromptIfOpen(connection, { probeMs: 600 })
  return waitForCondition(
    '刷新后对话持久化可见',
    async () => {
      const state = await evaluate(
        connection,
        `(() => {
          const root = document.querySelector('#eucli-studio-chat-root')
          const text = root ? String(root.innerText || '') : ''
          return {
            hasPrompt: text.includes(${JSON.stringify(promptText)}),
            hasReply: text.includes(${JSON.stringify(expectedReplySubstring)}),
          }
        })()`,
      )
      return state?.hasPrompt && state.hasReply ? state : null
    },
    { timeoutMs, intervalMs: 150 },
  )
}

export async function assertZeroBrowserErrors(connection, diagnostics, { extraUncaught = [] } = {}) {
  const uncaughtNow = await evaluate(connection, READ_UNCAUGHT_ERRORS_EXPR)
  if (!Array.isArray(uncaughtNow)) {
    throw new Error('window.__eucliVerifyErrors 未安装')
  }
  const allUncaught = [...extraUncaught, ...uncaughtNow, ...diagnostics.pageErrors]
  if (allUncaught.length > 0) {
    throw new Error(`页面捕获到未处理异常：${JSON.stringify(allUncaught)}`)
  }
  const knownNoise = diagnostics.consoleErrors.filter((line) => isAllowedWorkspaceConsoleNoise(line))
  const unexpectedErrors = diagnostics.consoleErrors.filter((line) => !isAllowedWorkspaceConsoleNoise(line))
  if (unexpectedErrors.length > 0) {
    throw new Error(`控制台存在未预期错误：\n${unexpectedErrors.join('\n')}`)
  }
  return {
    totalConsoleErrors: diagnostics.consoleErrors.length,
    knownNoiseCount: knownNoise.length,
    uncaughtCount: 0,
  }
}

// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { formatLocalDateKey } from '../../domain/homeActivity'
import { createStudioMuiTheme } from '../colorThemeStyles'
import { createUiCore } from '../uiCore'
import { HomeSurface } from './HomeSurface'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function collectInjectedCssText(): string {
  return Array.from(document.head.querySelectorAll('style'))
    .map((el) => el.textContent || '')
    .join('\n')
}

function createTestHomeController() {
  const uiCore = createUiCore()
  const todayNoon = new Date()
  todayNoon.setHours(12, 0, 0, 0)
  const todayMs = todayNoon.getTime()
  const yesterdayMs = todayMs - 86_400_000
  const yesterdayHour = String(Math.floor(yesterdayMs / 3_600_000))

  const state: any = {
    data: {
      roles: [
        { id: 'role-a', name: '架构师' },
        { id: 'role-b', name: '代码审查' },
      ],
      workspaces: [
        { id: 'ws-core', name: '核心研发', registeredRoleIds: ['role-a'] },
      ],
      chatsByRole: {
        'role-a': {
          chatMetas: [
            {
              id: 'c-yesterday',
              title: '昨日架构梳理',
              createdAt: yesterdayMs,
              updatedAt: yesterdayMs,
              messageCount: 6,
              messageHourCounts: { [yesterdayHour]: 6 },
            },
          ],
          chats: [],
        },
      },
      chatsByWorkspace: {
        'ws-core::role-a': {
          chatMetas: [],
          chats: [
            {
              id: 'ws-today',
              title: '今日工作区对话',
              createdAt: todayMs,
              updatedAt: todayMs,
              messages: [
                { id: 'm1', role: 'user', type: 'user', content: 'hi', createdAt: todayMs },
                { id: 'm2', role: 'assistant', type: 'assistant', content: 'ok', createdAt: todayMs + 1000 },
                { id: 'm3', role: 'user', type: 'user', content: 'next', createdAt: todayMs + 2000 },
                { id: 'm4', role: 'assistant', type: 'assistant', content: 'done', createdAt: todayMs + 3000 },
              ],
            },
          ],
        },
      },
    },
  }

  const hydrateSessionIndexScopes = vi.fn(async () => true)
  const controller: any = {
    getState: () => state,
    getSnapshot: uiCore.getVer,
    getScopeVer: uiCore.getScopeVer,
    subscribe: uiCore.subscribe,
    subscribeScope: uiCore.subscribeScope,
    emitScope: uiCore.emitScope,
    actions: {
      hydrateSessionIndexScopes,
    },
  }

  return {
    controller,
    hydrateSessionIndexScopes,
    todayKey: formatLocalDateKey(new Date(todayMs)),
    yesterdayKey: formatLocalDateKey(new Date(yesterdayMs)),
  }
}

describe('舒展主页排版：平实活跃概览 + Material 纯色动态几何 + 52 周 Git 消息热力图（HomeSurface）', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) {
      void act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  function mount(
    visible: boolean,
    controller?: any,
    handlers?: {
      onOpenRoleSession?: (roleId: string, chatId: string) => void
      onOpenWorkspaceSession?: (workspaceId: string, roleId: string, chatId: string) => void
    },
  ) {
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))
    act(() => {
      root.render(
        <ThemeProvider theme={theme}>
          <HomeSurface
            visible={visible}
            transparentChatBg={false}
            controller={controller}
            onOpenRoleSession={handlers?.onOpenRoleSession}
            onOpenWorkspaceSession={handlers?.onOpenWorkspaceSession}
          />
        </ThemeProvider>,
      )
    })
  }

  it('隐藏态下完全卸载，不在会话视图保留任何节点或订阅', () => {
    const { controller, hydrateSessionIndexScopes } = createTestHomeController()
    mount(false, controller)
    expect(host!.querySelector('[data-home-surface="1"]')).toBeNull()
    expect(hydrateSessionIndexScopes).not.toHaveBeenCalled()
  })

  it('呈现上方「日期与活跃指标概览 + Material 动态几何」与下方「52 周真实消息热力图」，自动补齐缺失会话索引且不含任何鸡汤问候', () => {
    const { controller, hydrateSessionIndexScopes, todayKey, yesterdayKey } = createTestHomeController()
    mount(true, controller)

    const surface = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(surface).toBeTruthy()
    expect(surface.querySelector('[data-home-overview="1"]')).toBeTruthy()
    expect(surface.querySelector('[data-home-mosaic="1"]')).toBeTruthy()

    // 自动一次性批量预热尚未加载的 role-b 会话索引
    expect(hydrateSessionIndexScopes).toHaveBeenCalledWith([{ kind: 'role', targetId: 'role-b' }])

    // 严禁早晚问候语或鸡汤标语
    const text = surface.textContent || ''
    expect(/早上好|上午好|下午好|晚上好|夜深了/.test(text)).toBe(false)
    // 呈现真实汇总文案与统计数字（昨日 6 条 + 今日 4 条 = 10 条消息，2 个活跃日，2 个会话）
    expect(text).toContain('过去一年共 10 条对话消息')
    expect(text).toContain('年度消息')
    expect(text).toContain('活跃天数')
    expect(text).toContain('最长连续')
    expect(text).toContain('累计会话')

    // 底部 52 周（53 列 × 7 行 = 371 格）Git 风格热力图精确反映每日消息数
    const heatmap = surface.querySelector('[data-home-heatmap="1"]') as HTMLElement
    expect(heatmap).toBeTruthy()
    const cells = heatmap.querySelectorAll('[data-heatmap-day]')
    expect(cells.length).toBe(53 * 7)

    const todayCell = heatmap.querySelector(`[data-heatmap-day="${todayKey}"]`) as HTMLElement
    const yesterdayCell = heatmap.querySelector(`[data-heatmap-day="${yesterdayKey}"]`) as HTMLElement
    expect(todayCell?.getAttribute('data-heatmap-count')).toBe('4')
    expect(Number(todayCell?.getAttribute('data-heatmap-level'))).toBeGreaterThan(0)
    expect(yesterdayCell?.getAttribute('data-heatmap-count')).toBe('6')
    expect(Number(yesterdayCell?.getAttribute('data-heatmap-level'))).toBeGreaterThan(0)

    // 悬停具体某天格子时，头部实时读出该日具体日期与消息条数
    act(() => {
      yesterdayCell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(heatmap.textContent).toContain('6 条对话消息')
  })

  it('严格零渐变契约：包含热力图与概览卡在内的全部 DOM、SVG 与注入样式均零渐变', () => {
    const { controller } = createTestHomeController()
    mount(true, controller)
    const surface = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(surface.querySelector('linearGradient, radialGradient')).toBeNull()
    expect(/gradient\s*\(/i.test(surface.innerHTML)).toBe(false)
    expect(/gradient\s*\(/i.test(collectInjectedCssText())).toBe(false)
  })

  it('点击动态几何触发色调涟漪，指针移动仅写舞台视差变量', () => {
    const { controller } = createTestHomeController()
    mount(true, controller)
    const stage = host!.querySelector('[data-home-stage="1"]') as HTMLElement
    const mosaic = host!.querySelector('[data-home-mosaic="1"]') as HTMLElement
    expect(mosaic.getAttribute('data-home-phase')).toBe('0')

    act(() => mosaic.click())
    expect(mosaic.getAttribute('data-home-phase')).toBe('1')

    act(() => {
      stage.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: window.innerWidth, clientY: 0 }),
      )
    })
    expect(stage.style.getPropertyValue('--mx')).toBe('1.000')
    expect(stage.style.getPropertyValue('--my')).toBe('-1.000')
  })

  it('点击热力图日期格子弹出无底部栏的定高模态窗列出当日会话，点击会话项触发对应角色或工作区会话跳转', () => {
    const { controller, todayKey, yesterdayKey } = createTestHomeController()
    const onOpenRoleSession = vi.fn()
    const onOpenWorkspaceSession = vi.fn()
    mount(true, controller, { onOpenRoleSession, onOpenWorkspaceSession })

    const heatmap = host!.querySelector('[data-home-heatmap="1"]') as HTMLElement

    // 1. 点击昨日格子（角色会话：昨日架构梳理，6 条消息）
    const yesterdayCell = heatmap.querySelector(`[data-heatmap-day="${yesterdayKey}"]`) as HTMLElement
    act(() => yesterdayCell.click())

    const dialogPaper = document.body.querySelector('[data-heatmap-day-dialog="1"]') as HTMLElement
    expect(dialogPaper).toBeTruthy()
    // 严格遵守模态窗规范：保留顶部栏，严禁底部栏，且弹窗内同样零渐变
    expect(dialogPaper.querySelector('.MuiDialogTitle-root')).toBeTruthy()
    expect(dialogPaper.querySelector('.MuiDialogActions-root')).toBeNull()
    expect(/gradient\s*\(/i.test(dialogPaper.innerHTML)).toBe(false)
    expect(dialogPaper.textContent).toContain('昨日架构梳理')
    expect(dialogPaper.textContent).toContain('架构师')
    expect(dialogPaper.textContent).toContain('6')

    const roleRow = dialogPaper.querySelector('[data-heatmap-session-row="role:role-a:c-yesterday"]') as HTMLElement
    expect(roleRow).toBeTruthy()
    act(() => roleRow.click())
    expect(onOpenRoleSession).toHaveBeenCalledWith('role-a', 'c-yesterday')

    // 2. 点击今日格子（工作区会话：今日工作区对话，4 条消息）
    const todayCell = heatmap.querySelector(`[data-heatmap-day="${todayKey}"]`) as HTMLElement
    act(() => todayCell.click())

    const wsDialog = document.body.querySelector('[data-heatmap-day-dialog="1"]') as HTMLElement
    expect(wsDialog.textContent).toContain('今日工作区对话')
    expect(wsDialog.textContent).toContain('核心研发')

    const wsRow = wsDialog.querySelector('[data-heatmap-session-row="workspace:ws-core::role-a:ws-today"]') as HTMLElement
    expect(wsRow).toBeTruthy()
    act(() => wsRow.click())
    expect(onOpenWorkspaceSession).toHaveBeenCalledWith('ws-core', 'role-a', 'ws-today')
  })
})

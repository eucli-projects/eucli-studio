// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { resetDeskDrafts } from '../../domain/deskDrafts'
import type { HomeRoute } from '../../domain/homeNavigation'
import { createStudioMuiTheme } from '../colorThemeStyles'
import { HomeBrowserSurface } from './HomeBrowserSurface'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const roles = [
  { id: 'role-a', name: '甲角色', avatarImage: '' },
  { id: 'role-b', name: '乙角色', avatarImage: '' },
]

const workspaces = [
  { id: 'ws-1', name: '工程空间', directories: [{ path: '/a' }], registeredRoleIds: ['role-a', 'role-b'] },
]

const baseData = {
  roles,
  workspaces,
  chatsByRole: {
    'role-a': {
      chatMetas: [
        { id: 'c1', title: '架构讨论', lastMessagePreview: '探讨模块边界', updatedAt: 200 },
        { id: 'c2', title: '排查记录', lastMessagePreview: '日志详情', updatedAt: 100 },
      ],
    },
  },
  chatsByWorkspace: {
    'ws-1::role-a': {
      chatMetas: [{ id: 'wc1', title: '工作区开发任务', lastMessagePreview: '实现主页导航', updatedAt: 300 }],
    },
  },
}

describe('主页浏览器（HomeBrowserSurface）', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    resetDeskDrafts()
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

  function mount(options: {
    initialRoute?: HomeRoute
    onOpenRoleSession?: (roleId: string, chatId: string) => void
    onOpenWorkspaceSession?: (workspaceId: string, roleId: string, chatId: string) => void
    onQuickCreateRoleSession?: (roleId: string) => void
    onQuickCreateWorkspaceRoleSession?: (workspaceId: string, roleId: string) => void
  } = {}) {
    const hydrateScopes = vi.fn(async () => true)
    const controller = {
      getScopeVer: () => 0,
      subscribeScope: () => () => {},
      actions: {
        hydrateSessionIndexScopes: hydrateScopes,
        openRoleEditor: vi.fn(),
        openWorkspaceEditor: vi.fn(),
      },
    }
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))

    function Harness() {
      const [route, setRoute] = React.useState<HomeRoute>(options.initialRoute || { kind: 'root', tab: 'roles' })
      return (
        <ThemeProvider theme={theme}>
          <HomeBrowserSurface
            visible
            transparentChatBg={false}
            controller={controller}
            data={baseData}
            roles={roles}
            workspaces={workspaces}
            activeChatId=""
            route={route}
            onRouteChange={setRoute}
            formatModelRefText={() => 'model-x'}
            fmtTime={() => '18:00'}
            chatSessionRunIndicatorKind={() => ''}
            onOpenRoleSession={options.onOpenRoleSession || vi.fn()}
            onOpenWorkspaceSession={options.onOpenWorkspaceSession || vi.fn()}
            onAddSessionToDeskOnly={vi.fn()}
            onOpenDeskDraft={vi.fn()}
            onQuickCreateRoleSession={options.onQuickCreateRoleSession || vi.fn()}
            onQuickCreateWorkspaceRoleSession={options.onQuickCreateWorkspaceRoleSession || vi.fn()}
            onOpenSettings={vi.fn()}
            onChatContextMenu={vi.fn()}
          />
        </ThemeProvider>
      )
    }

    act(() => {
      root.render(<Harness />)
    })
    return { hydrateScopes }
  }

  it('角色下钻带面包屑，点击聊天记录打开会话，点击面包屑返回主页', () => {
    const onOpenRoleSession = vi.fn()
    const { hydrateScopes } = mount({ onOpenRoleSession })

    const roleCard = host!.querySelector('[data-home-role-card="role-a"]') as HTMLElement
    expect(roleCard).toBeTruthy()

    act(() => roleCard.click())
    expect(hydrateScopes).toHaveBeenCalledWith([{ kind: 'role', targetId: 'role-a' }])
    expect(host!.textContent).toContain('主页')
    expect(host!.textContent).toContain('甲角色')
    expect(host!.textContent).toContain('架构讨论')

    const sessionRow = host!.querySelector('[data-home-session-row="c1"]') as HTMLElement
    act(() => sessionRow.click())
    expect(onOpenRoleSession).toHaveBeenCalledWith('role-a', 'c1')

    // 点面包屑「主页」返回顶层
    const homeCrumb = Array.from(host!.querySelectorAll('nav button')).find((btn) => btn.textContent === '主页') as HTMLElement
    act(() => homeCrumb.click())
    expect(host!.querySelector('[data-home-role-card="role-a"]')).toBeTruthy()
  })

  it('Ctrl+点击角色卡片或点击角色卡片上的「+」直接新建会话', () => {
    const onQuickCreateRoleSession = vi.fn()
    mount({ onQuickCreateRoleSession })

    const roleCard = host!.querySelector('[data-home-role-card="role-b"]') as HTMLElement
    act(() => {
      roleCard.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    expect(onQuickCreateRoleSession).toHaveBeenCalledWith('role-b')

    const plusBtn = host!.querySelector('button[aria-label="新建 甲角色 会话"]') as HTMLElement
    act(() => plusBtn.click())
    expect(onQuickCreateRoleSession).toHaveBeenCalledWith('role-a')
  })

  it('工作区页签支持三层面包屑下钻，以及 Ctrl+点击工作区弹角色悬浮窗快捷新建', () => {
    const onOpenWorkspaceSession = vi.fn()
    const onQuickCreateWorkspaceRoleSession = vi.fn()
    mount({ onOpenWorkspaceSession, onQuickCreateWorkspaceRoleSession })

    // 切到工作区页签
    const wsTab = Array.from(host!.querySelectorAll('[role="tab"]')).find((el) => el.textContent?.includes('工作区')) as HTMLElement
    act(() => wsTab.click())

    const wsCard = host!.querySelector('[data-home-workspace-card="ws-1"]') as HTMLElement
    expect(wsCard).toBeTruthy()

    // Ctrl+点击工作区 -> 弹出角色悬浮窗 -> 选乙角色 -> 触发快捷新建
    act(() => {
      wsCard.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    expect(document.body.textContent).toContain('在「工程空间」新建会话')
    const pickRole = Array.from(document.body.querySelectorAll('[role="button"]')).find((el) =>
      el.textContent?.includes('乙角色'),
    ) as HTMLElement
    expect(pickRole).toBeTruthy()
    act(() => pickRole.click())
    expect(onQuickCreateWorkspaceRoleSession).toHaveBeenCalledWith('ws-1', 'role-b')

    // 普通点击工作区 -> 进入工作区角色层 -> 点击甲角色 -> 进入会话层 -> 点击工作区会话
    act(() => wsCard.click())
    const wsRoleCard = host!.querySelector('[data-home-role-card="role-a"]') as HTMLElement
    expect(wsRoleCard).toBeTruthy()
    act(() => wsRoleCard.click())
    expect(host!.textContent).toContain('工作区开发任务')

    const wsSessionRow = host!.querySelector('[data-home-session-row="wc1"]') as HTMLElement
    act(() => wsSessionRow.click())
    expect(onOpenWorkspaceSession).toHaveBeenCalledWith('ws-1', 'role-a', 'wc1')
  })
})

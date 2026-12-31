// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { resetDeskDrafts } from '../../domain/deskDrafts'
import { resetEntityBrowserMemory } from '../../domain/entityBrowserMemory'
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
      chatMetas: [{ id: 'wc1', title: '工作区开发任务', lastMessagePreview: '实现导航', updatedAt: 300 }],
    },
  },
}

describe('角色与工作区浏览器（HomeBrowserSurface）', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    resetDeskDrafts()
    resetEntityBrowserMemory()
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
    layout?: 'page' | 'modal'
    rememberSearch?: boolean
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
            layout={options.layout}
            rememberSearch={options.rememberSearch}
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

  it('角色下钻带「角色」根面包屑，点击聊天记录打开会话，点击根面包屑返回角色列表', () => {
    const onOpenRoleSession = vi.fn()
    const { hydrateScopes } = mount({ onOpenRoleSession, layout: 'modal' })

    const roleCard = host!.querySelector('[data-home-role-card="role-a"]') as HTMLElement
    expect(roleCard).toBeTruthy()

    act(() => roleCard.click())
    expect(hydrateScopes).toHaveBeenCalledWith([{ kind: 'role', targetId: 'role-a' }])
    expect(host!.textContent).toContain('角色')
    expect(host!.textContent).toContain('甲角色')
    expect(host!.textContent).toContain('架构讨论')

    const sessionRow = host!.querySelector('[data-home-session-row="c1"]') as HTMLElement
    act(() => sessionRow.click())
    expect(onOpenRoleSession).toHaveBeenCalledWith('role-a', 'c1')

    // 点面包屑「角色」返回角色顶层
    const rootCrumb = Array.from(host!.querySelectorAll('nav button')).find((btn) => btn.textContent === '角色') as HTMLElement
    expect(rootCrumb).toBeTruthy()
    act(() => rootCrumb.click())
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

  it('工作区页签支持三层面包屑下钻与「工作区」根面包屑，以及 Ctrl+点击工作区快捷新建', () => {
    const onOpenWorkspaceSession = vi.fn()
    const onQuickCreateWorkspaceRoleSession = vi.fn()
    mount({ onOpenWorkspaceSession, onQuickCreateWorkspaceRoleSession, layout: 'modal' })

    const wsTab = Array.from(host!.querySelectorAll('[role="tab"]')).find((el) => el.textContent?.includes('工作区')) as HTMLElement
    act(() => wsTab.click())

    const wsCard = host!.querySelector('[data-home-workspace-card="ws-1"]') as HTMLElement
    expect(wsCard).toBeTruthy()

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

    act(() => wsCard.click())
    const wsRootCrumb = Array.from(host!.querySelectorAll('nav button')).find((btn) => btn.textContent === '工作区') as HTMLElement
    expect(wsRootCrumb).toBeTruthy()

    const wsRoleCard = host!.querySelector('[data-home-role-card="role-a"]') as HTMLElement
    expect(wsRoleCard).toBeTruthy()
    act(() => wsRoleCard.click())
    expect(host!.textContent).toContain('工作区开发任务')

    const wsSessionRow = host!.querySelector('[data-home-session-row="wc1"]') as HTMLElement
    act(() => wsSessionRow.click())
    expect(onOpenWorkspaceSession).toHaveBeenCalledWith('ws-1', 'role-a', 'wc1')
  })

  it('开启 rememberSearch 后，卸载重挂仍能保留同一路由范围内的搜索词', () => {
    mount({ initialRoute: { kind: 'role-sessions', roleId: 'role-a' }, layout: 'modal', rememberSearch: true })

    const input = host!.querySelector('input[aria-label="搜索聊天记录…"]') as HTMLInputElement
    expect(input).toBeTruthy()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '排查')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host!.querySelector('[data-home-session-row="c2"]')).toBeTruthy()
    expect(host!.querySelector('[data-home-session-row="c1"]')).toBeNull()

    // 卸载再重新挂载（模拟模态窗失焦关闭后重新打开）
    void act(() => root.unmount())
    root = createRoot(host!)
    mount({ initialRoute: { kind: 'role-sessions', roleId: 'role-a' }, layout: 'modal', rememberSearch: true })

    const reopenedInput = host!.querySelector('input[aria-label="搜索聊天记录…"]') as HTMLInputElement
    expect(reopenedInput.value).toBe('排查')
    expect(host!.querySelector('[data-home-session-row="c2"]')).toBeTruthy()
    expect(host!.querySelector('[data-home-session-row="c1"]')).toBeNull()
  })
})

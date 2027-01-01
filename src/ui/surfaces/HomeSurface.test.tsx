// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { createStudioMuiTheme } from '../colorThemeStyles'
import { HomeSurface } from './HomeSurface'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const roles = [
  { id: 'role-a', name: '架构师', avatarImage: '' },
  { id: 'role-b', name: '文档审校', avatarImage: '' },
]

const workspaces = [
  { id: 'ws-core', name: '核心研发工作区', directories: [{ path: '/core' }], registeredRoleIds: ['role-a', 'role-b'] },
]

const providers = [{ id: 'p1', name: 'OpenAI 供应商' }]

const baseData = {
  roles,
  workspaces,
  favorites: {
    folders: [{ id: 'f1', name: '常用' }],
    chatRefsByFolderId: {
      f1: [{ targetKind: 'role', targetId: 'role-a', roleId: '', chatId: 'c1' }],
    },
  },
  chatsByRole: {
    'role-a': {
      chatMetas: [
        { id: 'c1', title: '系统架构方案', lastMessagePreview: '按模块拆分', updatedAt: 500 },
      ],
    },
  },
  chatsByWorkspace: {
    'ws-core::role-a': {
      chatMetas: [
        { id: 'wc1', title: '工作区改造', lastMessagePreview: '验证数据流', updatedAt: 600 },
      ],
    },
  },
}

describe('高颜值动效主页（HomeSurface）', () => {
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

  function mount(overrides: Partial<React.ComponentProps<typeof HomeSurface>> = {}) {
    const subscribeScope = vi.fn(() => () => {})
    const controller = {
      getScopeVer: () => 0,
      subscribeScope,
      actions: {},
    }
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))

    const props: React.ComponentProps<typeof HomeSurface> = {
      visible: true,
      transparentChatBg: false,
      controller,
      data: baseData,
      roles,
      workspaces,
      providers,
      runningSessions: [],
      activeRoleId: 'role-a',
      formatModelRefText: () => 'claude-opus-5-5',
      fmtTime: () => '17:20',
      onQuickStartPrompt: vi.fn(),
      onQuickCreateRoleSession: vi.fn(),
      onOpenRoleSession: vi.fn(),
      onOpenWorkspaceSession: vi.fn(),
      onOpenRoleInModal: vi.fn(),
      onOpenWorkspaceInModal: vi.fn(),
      onOpenRolesModal: vi.fn(),
      onOpenWorkspacesModal: vi.fn(),
      onOpenRunningSessions: vi.fn(),
      onOpenFavorites: vi.fn(),
      onOpenProviders: vi.fn(),
      onOpenSettings: vi.fn(),
      ...overrides,
    }

    act(() => {
      root.render(
        <ThemeProvider theme={theme}>
          <HomeSurface {...props} />
        </ThemeProvider>,
      )
    })

    return { props, subscribeScope }
  }

  it('隐藏态下直接不渲染且零订阅（不干扰聊天流式渲染预算）', () => {
    const { subscribeScope } = mount({ visible: false })
    expect(host!.querySelector('[data-home-surface="1"]')).toBeNull()
    expect(subscribeScope).not.toHaveBeenCalled()
  })

  it('展示问候区、快捷提问胶囊、最近会话、常用角色、工作区与实时态卡片，并支持全套交互', () => {
    const { props } = mount()

    const rootEl = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(rootEl).toBeTruthy()
    expect(rootEl.textContent).toContain('继续对话')
    expect(rootEl.textContent).toContain('系统架构方案')
    expect(rootEl.textContent).toContain('工作区改造')
    expect(rootEl.textContent).toContain('核心研发工作区')

    // 1. 切换快捷提问目标角色 -> 输入问题 -> 点击发送
    const roleChipB = rootEl.querySelector('[data-home-quick-role="role-b"]') as HTMLElement
    expect(roleChipB).toBeTruthy()
    act(() => roleChipB.click())

    const input = rootEl.querySelector('input[aria-label="快速开始新对话"]') as HTMLInputElement
    expect(input).toBeTruthy()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '帮我审校文档结构')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const sendBtn = rootEl.querySelector('button[aria-label="发送并开启新对话"]') as HTMLButtonElement
    expect(sendBtn.disabled).toBe(false)
    act(() => sendBtn.click())
    expect(props.onQuickStartPrompt).toHaveBeenCalledWith('role-b', '帮我审校文档结构')

    // 2. 点击最近会话行（工作区会话 / 角色会话）
    const wsSession = rootEl.querySelector('[data-home-recent-session="wc1"]') as HTMLElement
    expect(wsSession).toBeTruthy()
    act(() => wsSession.click())
    expect(props.onOpenWorkspaceSession).toHaveBeenCalledWith('ws-core', 'role-a', 'wc1')

    const roleSession = rootEl.querySelector('[data-home-recent-session="c1"]') as HTMLElement
    expect(roleSession).toBeTruthy()
    act(() => roleSession.click())
    expect(props.onOpenRoleSession).toHaveBeenCalledWith('role-a', 'c1')

    // 3. 点击角色卡片下钻到角色模态窗、点击工作区卡片下钻到工作区模态窗
    const roleTile = rootEl.querySelector('[data-home-spotlight-role="role-b"]') as HTMLElement
    act(() => roleTile.click())
    expect(props.onOpenRoleInModal).toHaveBeenCalledWith('role-b')

    const wsTile = rootEl.querySelector('[data-home-spotlight-workspace="ws-core"]') as HTMLElement
    act(() => wsTile.click())
    expect(props.onOpenWorkspaceInModal).toHaveBeenCalledWith('ws-core')

    // 4. 点击状态脉冲三联卡（运行中 / 收藏夹 / 供应商）
    const runningTile = rootEl.querySelector('[data-home-pulse-tile="running"]') as HTMLElement
    const favTile = rootEl.querySelector('[data-home-pulse-tile="favorites"]') as HTMLElement
    const providersTile = rootEl.querySelector('[data-home-pulse-tile="providers"]') as HTMLElement
    act(() => runningTile.click())
    act(() => favTile.click())
    act(() => providersTile.click())
    expect(props.onOpenRunningSessions).toHaveBeenCalledTimes(1)
    expect(props.onOpenFavorites).toHaveBeenCalledTimes(1)
    expect(props.onOpenProviders).toHaveBeenCalledTimes(1)
  })
})

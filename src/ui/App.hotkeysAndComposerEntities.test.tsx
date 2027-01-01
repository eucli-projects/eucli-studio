// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppearanceActions } from '../controller/actions/appearanceActions'
import { resetDeskDrafts } from '../domain/deskDrafts'
import { resetEntityBrowserMemory } from '../domain/entityBrowserMemory'
import { normalizeStoredChat } from '../storage/normalizeStoredChat'
import { AiChatApp } from './App'
import { createUiCore } from './uiCore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function createHarness(options?: {
  activeTargetKind?: 'role' | 'workspace'
  activeWorkspaceId?: string
  initialSettings?: Record<string, any>
}) {
  const uiCore = createUiCore()
  const activeTargetKind = options?.activeTargetKind || 'role'
  const activeWorkspaceId = options?.activeWorkspaceId || (activeTargetKind === 'workspace' ? 'ws-core' : '')

  const roles = [
    {
      id: 'role-a',
      name: '架构师',
      avatarImage: '',
      createdAt: 1,
      updatedAt: 1,
      modelCandidates: [{ id: 'c1', providerId: 'p1', modelId: 'm1' }],
      defaultModelCandidateId: 'c1',
    },
    {
      id: 'role-b',
      name: '代码审查',
      avatarImage: '',
      createdAt: 2,
      updatedAt: 2,
      modelCandidates: [{ id: 'c1', providerId: 'p1', modelId: 'm1' }],
      defaultModelCandidateId: 'c1',
    },
  ]
  const workspaces = [
    {
      id: 'ws-core',
      name: '核心研发工作区',
      directories: [{ path: '/workspace/core' }],
      registeredRoleIds: ['role-a', 'role-b'],
      createdAt: 1,
      updatedAt: 1,
    },
  ]
  const roleChatA = normalizeStoredChat(
    {
      id: 'chat-a1',
      title: '系统架构方案',
      status: 'completed',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'u1', role: 'user', type: 'user', content: '规划模块边界', parentMid: '', branchId: 'main', createdAt: 1000, updatedAt: 1000 },
        { id: 'a1', role: 'assistant', type: 'assistant', content: '建议按职责拆分', parentMid: 'u1', branchId: 'main', createdAt: 1500, updatedAt: 1500 },
      ],
      branching: { activeBranchId: 'main', branches: [{ id: 'main', headMid: 'a1' }] },
    },
    'role',
  )
  const wsChat = normalizeStoredChat(
    {
      id: 'ws-chat-1',
      title: '工作区重构任务',
      status: 'completed',
      createdAt: 1000,
      updatedAt: 3000,
      messages: [
        { id: 'wu1', role: 'user', type: 'user', content: '检查依赖方向', parentMid: '', branchId: 'main', createdAt: 1000, updatedAt: 1000 },
      ],
      branching: { activeBranchId: 'main', branches: [{ id: 'main', headMid: 'wu1' }] },
    },
    'workspace',
  )

  const state: any = {
    loading: false,
    modal: '',
    activeRunCards: [],
    settledRuns: {},
    followRunIntent: null,
    chatSettings: { savingByTarget: {} },
    chatLoadFailures: {},
    modelGroups: { items: [] },
    models: { loading: false, error: '', items: [] },
    tools: { items: [] },
    hookPrompts: { loading: false, error: '', library: { presets: [] } },
    placeholders: {
      loading: false,
      error: '',
      library: { placeholders: [], folders: [] },
      preview: { text: '', problems: [] },
      problems: [],
      dependencyTree: { name: '' },
    },
    systemPlugins: { loading: false, error: '', items: [], selectedPluginId: '', selectedPlugin: null, availableInterfaces: [] },
    providerPlugins: { loading: false, error: '', items: [], selectedPluginId: '', selectedPlugin: null, detailsById: {}, installStates: {}, authStatusByProvider: {}, authSessionByProvider: {}, authBusyByProvider: {}, authErrorByProvider: {} },
    providerCapabilities: { value: { protocols: [], reasoningEfforts: [] } },
    composerDrafts: {},
    activeSessionComposerDraftKey: activeTargetKind === 'workspace' ? 'workspace:ws-core::role-a:ws-chat-1' : 'role:role-a:chat-a1',
    draft: {
      activeTargetKind,
      activeRoleId: 'role-a',
      activeWorkspaceId,
      input: '',
      images: [],
    },
    data: {
      version: 2,
      roles,
      workspaces,
      favorites: { folders: [], chatRefsByFolderId: {} },
      desks: { entries: [], groups: [] },
      settings: {
        providers: [{ id: 'p1', name: 'Provider', baseUrl: 'http://127.0.0.1', apiKey: '', models: ['m1'] }],
        colorTheme: { activePresetId: 'moss-green', importedPresets: [] },
        ...(options?.initialSettings || {}),
      },
      ui: {
        activeTargetKind,
        activeRoleId: 'role-a',
        activeWorkspaceId,
      },
      chatsByRole: {
        'role-a': {
          activeChatId: 'chat-a1',
          chatMetas: [{ id: 'chat-a1', title: '系统架构方案', updatedAt: 2000, lastMessagePreview: '建议按职责拆分' }],
          chats: [roleChatA],
        },
        'role-b': {
          activeChatId: '',
          chatMetas: [{ id: 'chat-b1', title: '代码审查清单', updatedAt: 2100, lastMessagePreview: '逐项核对边界' }],
          chats: [],
        },
      },
      chatsByWorkspace: {
        'ws-core::role-a': {
          activeChatId: 'ws-chat-1',
          chatMetas: [{ id: 'ws-chat-1', title: '工作区重构任务', updatedAt: 3000, lastMessagePreview: '检查依赖方向' }],
          chats: [wsChat],
        },
      },
    },
  }

  const showToast = vi.fn()
  const appearanceActions = createAppearanceActions({
    state,
    emit: () => uiCore.emitScope('settings'),
    emitScope: uiCore.emitScope,
    saveMeta: vi.fn(async () => {}),
    showToast,
    currentRenderSafetyPolicy: () => 'original',
  })

  const openRoleEditor = vi.fn((roleId: string) => {
    state.modal = 'role'
    state.draft.editRoleId = roleId
    uiCore.emitScope('uiShell')
  })
  const openWorkspaceEditor = vi.fn((workspaceId: string) => {
    state.modal = 'workspace'
    state.draft.editWorkspaceId = workspaceId
    uiCore.emitScope('uiShell')
  })

  const controller: any = {
    getState: () => state,
    getSnapshot: uiCore.getVer,
    getScopeVer: uiCore.getScopeVer,
    subscribe: uiCore.subscribe,
    subscribeScope: uiCore.subscribeScope,
    emitScope: uiCore.emitScope,
    activeRole: () => state.data.roles.find((r: any) => r.id === state.draft.activeRoleId) || state.data.roles[0],
    activeChat: () => {
      if (state.draft.activeTargetKind === 'workspace') {
        const key = `${state.draft.activeWorkspaceId}::${state.draft.activeRoleId}`
        return state.data.chatsByWorkspace[key]?.chats?.[0] || null
      }
      return state.data.chatsByRole[state.draft.activeRoleId]?.chats?.[0] || null
    },
    getComposerDraft: () => ({ input: state.draft.input, images: state.draft.images }),
    getMessageById: () => null,
    renderAssistantInto: (el: HTMLElement, text: string) => {
      el.textContent = String(text || '')
    },
    fmtTime: () => '20:00',
    capabilities: { ui: { showToast }, clipboard: {} },
    actions: {
      ...appearanceActions,
      openRoleEditor,
      openWorkspaceEditor,
      hydrateSessionIndexScopes: vi.fn(async () => true),
      selectChat: vi.fn(async () => true),
      addChatToDesk: vi.fn(async () => true),
      checkToolWorkDirectoryPrompt: () => {},
      prewarmRenderCache: () => ({ cancel: () => {} }),
      setComposerInput: (next: string) => {
        state.draft.input = next
      },
    },
  }

  return { controller, state, openRoleEditor, openWorkspaceEditor, showToast }
}

function emptyReleaseViews() {
  return {
    tool: { loading: false, items: [], error: '' },
    plugin: { loading: false, items: [], error: '' },
    'provider-plugin': { loading: false, items: [], error: '' },
  } as any
}

function fireKey(init: KeyboardEventInit) {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  window.dispatchEvent(ev)
  return ev
}

async function flushUi(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('全局快捷键系统与输入区当前角色/工作区按钮', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    resetEntityBrowserMemory()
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
    document.body.innerHTML = ''
    resetEntityBrowserMemory()
    resetDeskDrafts()
  })

  it('在设置页「快捷键」分类录制角色与工作区快捷键，并在主视图实现打开、直切与收起', async () => {
    const { controller, state } = createHarness()

    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          releaseViews={emptyReleaseViews()}
          onReleaseRefresh={() => {}}
        />,
      )
    })

    // 打开设置页 -> 切换到「快捷键」分类
    const settingsBtn = document.body.querySelector('button[aria-label="设置"]') as HTMLButtonElement
    act(() => settingsBtn.click())

    const hotkeysTab = Array.from(document.body.querySelectorAll('[role="tab"], button')).find(
      (el) => el.textContent?.trim() === '快捷键',
    ) as HTMLElement
    expect(hotkeysTab).toBeTruthy()
    act(() => hotkeysTab.click())

    // 录制角色快捷键 Alt+R
    const recordRolesBtn = document.body.querySelector('button[aria-label="录制打开角色模态窗快捷键"]') as HTMLButtonElement
    act(() => recordRolesBtn.click())
    act(() => {
      fireKey({ key: 'r', altKey: true })
    })
    expect(state.data.settings.hotkeys.openRolesModal).toBe('Alt+R')

    // 录制工作区快捷键 Alt+W
    const recordWsBtn = document.body.querySelector('button[aria-label="录制打开工作区模态窗快捷键"]') as HTMLButtonElement
    act(() => recordWsBtn.click())
    act(() => {
      fireKey({ key: 'w', altKey: true })
    })
    expect(state.data.settings.hotkeys.openWorkspacesModal).toBe('Alt+W')

    // 设置页停留在场时，按 Alt+R 不会弹出角色浏览模态窗
    act(() => {
      fireKey({ key: 'r', altKey: true })
    })
    expect(document.body.querySelector('[data-entity-browser-dialog="1"]')).toBeNull()

    // 返回主视图
    const backBtn = document.body.querySelector('button[aria-label="返回聊天"]') as HTMLButtonElement
    act(() => backBtn.click())

    // Alt+R -> 打开角色模态窗
    act(() => {
      fireKey({ key: 'r', altKey: true })
    })
    await flushUi()
    let modal = document.body.querySelector('[data-entity-browser-dialog="1"]')
    expect(modal).not.toBeNull()
    expect(modal!.textContent).toContain('架构师')

    // Alt+W -> 从角色模态窗直接切换到工作区模态窗
    act(() => {
      fireKey({ key: 'w', altKey: true })
    })
    await flushUi()
    modal = document.body.querySelector('[data-entity-browser-dialog="1"]')
    expect(modal).not.toBeNull()
    expect(modal!.textContent).toContain('核心研发工作区')

    // 再按一次 Alt+W -> 收起模态窗
    act(() => {
      fireKey({ key: 'w', altKey: true })
    })
    await flushUi(320)
    expect(document.body.querySelector('[data-entity-browser-dialog="1"]')).toBeNull()
  })

  it('旧版 branchTree.modalHotkey 自动接入统一全局快捷键并可打开/关闭分支树模态窗', async () => {
    const { controller } = createHarness({
      initialSettings: { branchTree: { modalHotkey: 'Alt+T' } },
    })

    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          releaseViews={emptyReleaseViews()}
          onReleaseRefresh={() => {}}
        />,
      )
    })

    expect(document.body.querySelector('[data-chat-tree-modal="float"]')).toBeNull()

    act(() => {
      fireKey({ key: 't', altKey: true })
    })
    await flushUi()
    expect(document.body.querySelector('[data-chat-tree-modal="float"]')).not.toBeNull()

    act(() => {
      fireKey({ key: 't', altKey: true })
    })
    await flushUi(320)
    expect(document.body.querySelector('[data-chat-tree-modal="float"]')).toBeNull()
  })

  it('角色会话下输入区默认展示「当前角色」并隐藏「当前工作区」，点击可打开角色设置弹窗', () => {
    const { controller, openRoleEditor } = createHarness({ activeTargetKind: 'role' })

    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          releaseViews={emptyReleaseViews()}
          onReleaseRefresh={() => {}}
        />,
      )
    })

    const roleBtn = document.body.querySelector('button[data-composer-tool="current-role"]') as HTMLButtonElement | null
    const wsBtn = document.body.querySelector('button[data-composer-tool="current-workspace"]') as HTMLButtonElement | null

    expect(roleBtn).not.toBeNull()
    expect(roleBtn!.textContent).toContain('架构师')
    expect(wsBtn).toBeNull()

    act(() => roleBtn!.click())
    expect(openRoleEditor).toHaveBeenCalledWith('role-a')
  })

  it('工作区会话下输入区同时展示「当前角色」与「当前工作区」，各自点击打开对应设置弹窗且弹窗期间不误触发全局快捷键', () => {
    const { controller, openRoleEditor, openWorkspaceEditor } = createHarness({
      activeTargetKind: 'workspace',
      activeWorkspaceId: 'ws-core',
      initialSettings: { hotkeys: { openRolesModal: 'Alt+R' } },
    })

    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          releaseViews={emptyReleaseViews()}
          onReleaseRefresh={() => {}}
        />,
      )
    })

    const roleBtn = document.body.querySelector('button[data-composer-tool="current-role"]') as HTMLButtonElement | null
    const wsBtn = document.body.querySelector('button[data-composer-tool="current-workspace"]') as HTMLButtonElement | null

    expect(roleBtn).not.toBeNull()
    expect(roleBtn!.textContent).toContain('架构师')
    expect(wsBtn).not.toBeNull()
    expect(wsBtn!.textContent).toContain('核心研发工作区')

    act(() => roleBtn!.click())
    expect(openRoleEditor).toHaveBeenCalledWith('role-a')

    // 当角色编辑弹窗已打开（state.modal = 'role'）时，按全局快捷键不应叠加弹出角色浏览窗
    act(() => {
      fireKey({ key: 'r', altKey: true })
    })
    expect(document.body.querySelector('[data-entity-browser-dialog="1"]')).toBeNull()

    act(() => wsBtn!.click())
    expect(openWorkspaceEditor).toHaveBeenCalledWith('ws-core')
  })
})

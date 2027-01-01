// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDeskDrafts } from '../domain/deskDrafts'
import { resetEntityBrowserMemory } from '../domain/entityBrowserMemory'
import { normalizeStoredChat } from '../storage/normalizeStoredChat'
import { AiChatApp } from './App'
import { createUiCore } from './uiCore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function createHarnessController() {
  const uiCore = createUiCore()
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
    providerCapabilities: { value: { protocols: [], reasoningEfforts: [] } },
    composerDrafts: {},
    activeSessionComposerDraftKey: 'role:role-a:chat-a1',
    draft: {
      activeTargetKind: 'role',
      activeRoleId: 'role-a',
      activeWorkspaceId: '',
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
      },
      ui: {
        activeTargetKind: 'role',
        activeRoleId: 'role-a',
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

  const hydrateSessionIndexScopes = vi.fn(async () => true)
  const setActiveRole = vi.fn((roleId: string) => {
    state.draft.activeTargetKind = 'role'
    state.draft.activeRoleId = roleId
    state.data.ui.activeTargetKind = 'role'
    state.data.ui.activeRoleId = roleId
    uiCore.emitScope('navigation')
  })
  const setActiveWorkspace = vi.fn((workspaceId: string) => {
    state.draft.activeTargetKind = 'workspace'
    state.draft.activeWorkspaceId = workspaceId
    state.data.ui.activeTargetKind = 'workspace'
    state.data.ui.activeWorkspaceId = workspaceId
    uiCore.emitScope('navigation')
  })
  const setWorkspaceRole = vi.fn((roleId: string) => {
    state.draft.activeRoleId = roleId
    state.data.ui.activeRoleId = roleId
    uiCore.emitScope('navigation')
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
    capabilities: { ui: {}, clipboard: {} },
    actions: {
      hydrateSessionIndexScopes,
      setActiveRole,
      setActiveWorkspace,
      setWorkspaceRole,
      selectChat: vi.fn(async () => true),
      addChatToDesk: vi.fn(async () => true),
      checkToolWorkDirectoryPrompt: () => {},
      prewarmRenderCache: () => ({ cancel: () => {} }),
      setComposerInput: (next: string) => {
        state.draft.input = next
      },
    },
  }

  return { controller, state, hydrateSessionIndexScopes, setActiveRole, setActiveWorkspace }
}

async function flushUi(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('顶栏 主页 / 角色 / 工作区 与无顶底栏记忆模态窗（AiChatApp 集成）', () => {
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

  it('顶栏按顺序呈现 主页 / 角色 / 工作区 同风格按钮，点击主页进入全新动效主页表面', async () => {
    const { controller } = createHarnessController()
    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          bootstrap={{ businessAvailable: true } as any}
          releaseViews={{ tool: {}, plugin: {} } as any}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    await flushUi()

    const header = host!.querySelector('header.MuiAppBar-root') as HTMLElement
    expect(header).toBeTruthy()
    const homeBtn = header.querySelector('button[aria-label="主页"]') as HTMLButtonElement
    const rolesBtn = header.querySelector('button[aria-label="角色"]') as HTMLButtonElement
    const workspacesBtn = header.querySelector('button[aria-label="工作区"]') as HTMLButtonElement
    expect(homeBtn).toBeTruthy()
    expect(rolesBtn).toBeTruthy()
    expect(workspacesBtn).toBeTruthy()

    // 严格顺序：主页 -> 角色 -> 工作区
    expect(homeBtn.compareDocumentPosition(rolesBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(rolesBtn.compareDocumentPosition(workspacesBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(homeBtn.textContent?.trim()).toBe('主页')
    expect(rolesBtn.textContent?.trim()).toBe('角色')
    expect(workspacesBtn.textContent?.trim()).toBe('工作区')

    // 点击「主页」：进入全新主页工作台，不内嵌旧的 HomeBrowserSurface
    act(() => homeBtn.click())
    await flushUi()

    const homeSurface = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(homeSurface).toBeTruthy()
    expect(homeSurface.querySelector('[data-home-stage="1"]')).toBeTruthy()
    expect(homeSurface.querySelector('[data-home-mosaic="1"]')).toBeTruthy()
    expect(homeSurface.querySelector('[data-home-heatmap="1"]')).toBeTruthy()
    expect(homeSurface.querySelector('[data-home-date="1"]')?.textContent?.length).toBeGreaterThan(0)
    expect(host!.querySelector('[data-home-browser="1"]')).toBeNull()
    expect(homeBtn.getAttribute('aria-pressed')).toBe('true')
  })

  it('点击角色/工作区打开无顶部栏无底部栏模态窗，失焦关闭后保留各自浏览记忆（仅内存缓存）', async () => {
    const { controller, hydrateSessionIndexScopes } = createHarnessController()
    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          bootstrap={{ businessAvailable: true } as any}
          releaseViews={{ tool: {}, plugin: {} } as any}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    await flushUi()

    const header = host!.querySelector('header.MuiAppBar-root') as HTMLElement
    const rolesBtn = header.querySelector('button[aria-label="角色"]') as HTMLButtonElement
    const workspacesBtn = header.querySelector('button[aria-label="工作区"]') as HTMLButtonElement

    // 1. 点击「角色」打开模态窗
    act(() => rolesBtn.click())
    await flushUi()

    const dialogPaper = document.body.querySelector('[data-entity-browser-dialog="1"]') as HTMLElement
    expect(dialogPaper).toBeTruthy()
    // 严格无顶部栏（DialogTitle）与无底部栏（DialogActions）
    expect(dialogPaper.querySelector('.MuiDialogTitle-root')).toBeNull()
    expect(dialogPaper.querySelector('.MuiDialogActions-root')).toBeNull()
    expect(dialogPaper.querySelector('[data-home-browser="1"]')).toBeTruthy()
    // 默认切到角色页签
    const roleTab = Array.from(dialogPaper.querySelectorAll('[role="tab"]')).find((el) => el.textContent?.includes('角色'))
    expect(roleTab?.getAttribute('aria-selected')).toBe('true')

    // 2. 下钻到「代码审查」角色页
    const roleBCard = dialogPaper.querySelector('[data-home-role-card="role-b"]') as HTMLElement
    expect(roleBCard).toBeTruthy()
    act(() => roleBCard.click())
    await flushUi()
    expect(dialogPaper.textContent).toContain('代码审查清单')

    // 3. 模拟失焦关闭（点击遮罩层 / Escape）并等待卸载完成
    const backdrop = document.body.querySelector('.MuiBackdrop-root') as HTMLElement
    expect(backdrop).toBeTruthy()
    act(() => backdrop.click())
    await flushUi(320)
    expect(document.body.querySelector('[data-entity-browser-dialog="1"]')).toBeNull()

    // 4. 再次点击「角色」：回到上次所在「代码审查」会话页，并主动刷新该范围索引
    hydrateSessionIndexScopes.mockClear()
    act(() => rolesBtn.click())
    await flushUi()

    const reopenedRoleDialog = document.body.querySelector('[data-entity-browser-dialog="1"]') as HTMLElement
    expect(reopenedRoleDialog).toBeTruthy()
    expect(reopenedRoleDialog.textContent).toContain('代码审查清单')
    expect(hydrateSessionIndexScopes).toHaveBeenCalledWith([{ kind: 'role', targetId: 'role-b' }])

    // 5. 关闭后再点击「工作区」：默认切到工作区页签并可独立下钻记忆
    const backdrop2 = document.body.querySelector('.MuiBackdrop-root') as HTMLElement
    act(() => backdrop2.click())
    await flushUi(320)

    act(() => workspacesBtn.click())
    await flushUi()
    const wsDialog = document.body.querySelector('[data-entity-browser-dialog="1"]') as HTMLElement
    expect(wsDialog).toBeTruthy()
    const wsTab = Array.from(wsDialog.querySelectorAll('[role="tab"]')).find((el) => el.textContent?.includes('工作区'))
    expect(wsTab?.getAttribute('aria-selected')).toBe('true')

    const wsCard = wsDialog.querySelector('[data-home-workspace-card="ws-core"]') as HTMLElement
    act(() => wsCard.click())
    await flushUi()
    const wsRoleCard = wsDialog.querySelector('[data-home-role-card="role-a"]') as HTMLElement
    act(() => wsRoleCard.click())
    await flushUi()
    expect(wsDialog.textContent).toContain('工作区重构任务')

    // 失焦关闭后重新点「工作区」，仍在 核心研发工作区 / 架构师 会话页
    const backdrop3 = document.body.querySelector('.MuiBackdrop-root') as HTMLElement
    act(() => backdrop3.click())
    await flushUi(320)

    act(() => workspacesBtn.click())
    await flushUi()
    const reopenedWsDialog = document.body.querySelector('[data-entity-browser-dialog="1"]') as HTMLElement
    expect(reopenedWsDialog.textContent).toContain('工作区重构任务')

    // 6. 点击会话行：关闭模态窗进入会话，但记忆不丢失
    const wsSessionRow = reopenedWsDialog.querySelector('[data-home-session-row="ws-chat-1"]') as HTMLElement
    act(() => wsSessionRow.click())
    await flushUi(320)
    expect(document.body.querySelector('[data-entity-browser-dialog="1"]')).toBeNull()

    // 再次打开「角色」仍停在之前记忆的「代码审查」页
    act(() => rolesBtn.click())
    await flushUi()
    const roleAgain = document.body.querySelector('[data-entity-browser-dialog="1"]') as HTMLElement
    expect(roleAgain.textContent).toContain('代码审查清单')
  })

  it('在主页点击热力图活跃格子打开当日会话模态窗，点击会话后自动关闭弹窗并跳转回对应会话视图', async () => {
    const { controller, state, setActiveWorkspace } = createHarnessController()
    const todayNoon = new Date()
    todayNoon.setHours(12, 0, 0, 0)
    const todayMs = todayNoon.getTime()
    // 把工作区会话时间设为今天，使其落在主页 52 周热力图今日格子中
    state.data.chatsByWorkspace['ws-core::role-a'].chatMetas[0].updatedAt = todayMs
    state.data.chatsByWorkspace['ws-core::role-a'].chatMetas[0].createdAt = todayMs
    state.data.chatsByWorkspace['ws-core::role-a'].chats[0].updatedAt = todayMs
    state.data.chatsByWorkspace['ws-core::role-a'].chats[0].createdAt = todayMs
    state.data.chatsByWorkspace['ws-core::role-a'].chats[0].messages[0].createdAt = todayMs
    state.data.chatsByWorkspace['ws-core::role-a'].chats[0].messages[0].updatedAt = todayMs

    act(() => {
      root.render(
        <AiChatApp
          controller={controller}
          bootstrap={{ businessAvailable: true } as any}
          releaseViews={{ tool: {}, plugin: {} } as any}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    await flushUi()

    const header = host!.querySelector('header.MuiAppBar-root') as HTMLElement
    const homeBtn = header.querySelector('button[aria-label="主页"]') as HTMLButtonElement
    act(() => homeBtn.click())
    await flushUi()

    const heatmap = host!.querySelector('[data-home-heatmap="1"]') as HTMLElement
    expect(heatmap).toBeTruthy()
    const todayCell = heatmap.querySelector('[data-heatmap-today="1"]') as HTMLElement
    expect(todayCell).toBeTruthy()
    expect(Number(todayCell.getAttribute('data-heatmap-count'))).toBeGreaterThan(0)

    act(() => todayCell.click())
    await flushUi()

    const dayDialog = document.body.querySelector('[data-heatmap-day-dialog="1"]') as HTMLElement
    expect(dayDialog).toBeTruthy()
    expect(dayDialog.textContent).toContain('工作区重构任务')

    const sessionRow = dayDialog.querySelector(
      '[data-heatmap-session-row="workspace:ws-core::role-a:ws-chat-1"]',
    ) as HTMLElement
    expect(sessionRow).toBeTruthy()
    act(() => sessionRow.click())
    await flushUi(320)

    expect(setActiveWorkspace).toHaveBeenCalledWith('ws-core')
    expect(host!.querySelector('[data-home-surface="1"]')).toBeNull()
    expect(document.body.querySelector('[data-heatmap-day-dialog="1"]')).toBeNull()
    expect(homeBtn.getAttribute('aria-pressed')).toBe('false')
  })
})

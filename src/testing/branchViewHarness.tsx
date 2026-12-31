import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { vi } from 'vitest'
import { createChatOperations } from '../controller/chatOperations'
import { createEbRunEventConsumer } from '../controller/ebRunEvents'
import { AI_CHAT_DIRECT_EVENT } from '../protocol/aiChatProtocol'
import { normalizeStoredChat } from '../storage/normalizeStoredChat'
import { refreshScopes } from '../domain/uiRefreshScope'
import { AiChatApp } from '../ui/App'
import { createUiCore } from '../ui/uiCore'

export type WireMessage = {
  id: string
  type: 'user' | 'assistant'
  content: string
  parentMessageId: string
  branchId?: string
  createdAt: number
  updatedAt?: number
  error?: { code: string; message: string }
}

export type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (err: unknown) => void
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function wireSession(id: string, messages: WireMessage[], title = '分支测试会话') {
  const lastAt = messages.reduce((max, item) => Math.max(max, Number(item.updatedAt || item.createdAt || 0)), 1_700_000_000_000)
  // 真实 eucli-box 线格式：不携带客户端 branching 对象，拓扑只由 parentMessageId 决定。
  return {
    id,
    title,
    status: 'idle',
    version: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: lastAt,
    messages: messages.map((item) => ({
      id: item.id,
      type: item.type,
      content: item.content,
      parentMessageId: item.parentMessageId,
      branchId: item.branchId || 'main',
      createdAt: item.createdAt,
      updatedAt: item.updatedAt ?? item.createdAt,
      ...(item.error ? { error: item.error } : {}),
    })),
  }
}

export function buildBranchHarness(options: {
  sessions: Array<{ id: string; messages: WireMessage[]; title?: string }>
  activeChatId?: string
  onReloadSession?: (sessionId: string, applyDefault: () => any) => Promise<any>
  onNetRequest?: (req: any, helpers: {
    serverSessions: Map<string, any>
    emitRunEvent: (event: any) => void
    applyServerSessionToClient: (sessionId: string) => any
  }) => Promise<any>
}) {
  const uiCore = createUiCore()
  const directListeners = new Set<(event: any) => void>()
  const serverSessions = new Map<string, any>()
  const normalizedChats: any[] = []
  const chatMetas: any[] = []

  for (const item of options.sessions) {
    const raw = wireSession(item.id, item.messages, item.title)
    serverSessions.set(item.id, raw)
    const normalized = normalizeStoredChat(structuredClone(raw), 'role')
    normalized.sessionVersion = raw.version
    normalizedChats.push(normalized)
    chatMetas.push({
      id: raw.id,
      title: raw.title,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      lastMessagePreview: '',
      messageCount: raw.messages.length,
      hasPending: false,
      runStatus: 'idle',
      runStatusChangedAt: raw.updatedAt,
      listAnchorAt: raw.updatedAt,
      contextTokens: 0,
    })
  }

  const activeChatId = options.activeChatId || normalizedChats[0]?.id || ''
  const sentRunRequests: any[] = []
  const runProbeWaiters = new Map<string, Deferred<any>>()

  const state: any = {
    loading: false,
    modal: '',
    activeRunCards: [],
    settledRuns: {},
    runInterjectionsByRunId: {},
    restoredInterjectionBatches: [],
    followRunIntent: null,
    branchDraft: null,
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
    providerCapabilities: { value: { protocols: [], reasoningEfforts: [], permissionModes: [] } },
    sessionComposerDrafts: { [`role:role-1:session:${activeChatId}`]: { input: '', images: [] } },
    activeSessionComposerDraftKey: `role:role-1:session:${activeChatId}`,
    draft: {
      activeTargetKind: 'role',
      activeRoleId: 'role-1',
      activeWorkspaceId: '',
      input: '',
      images: [],
    },
    data: {
      version: 2,
      roles: [
        {
          id: 'role-1',
          name: '测试角色',
          createdAt: 1,
          updatedAt: 1,
          modelCandidates: [{ id: 'c1', providerId: 'p1', modelId: 'm1' }],
          defaultModelCandidateId: 'c1',
        },
      ],
      workspaces: [],
      favorites: { folders: [], chatRefsByFolderId: {} },
      desks: { entries: [], groups: [] },
      settings: {
        providers: [{ id: 'p1', name: 'Provider', baseUrl: 'http://127.0.0.1', apiKey: '', models: ['m1'] }],
        colorTheme: { activePresetId: 'moss-green', importedPresets: [] },
        branchTree: { dir: 'lr', view: 'right', followSelected: false, modalHotkey: '' },
        workProcessDisplayEnabled: false,
        messageOffscreenSkipEnabled: false,
        reasoningDisplayMode: 'collapse-when-done',
        reasoningRenderEnabled: false,
      },
      ui: {
        activeTargetKind: 'role',
        activeRoleId: 'role-1',
      },
      chatsByRole: {
        'role-1': {
          activeChatId,
          chatMetas,
          chats: normalizedChats,
        },
      },
      chatsByWorkspace: {},
    },
  }

  const subscribeDirectEvents = (listener: (event: any) => void) => {
    directListeners.add(listener)
    return () => directListeners.delete(listener)
  }

  const emitDirect = (name: string, payload: any) => {
    for (const listener of Array.from(directListeners)) {
      listener({ name, payload })
    }
  }

  const emitRunEvent = (event: any) => {
    emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, event)
  }

  const applyServerSessionToClient = (sessionId: string) => {
    const raw = serverSessions.get(sessionId)
    if (!raw) return null
    const next = normalizeStoredChat(structuredClone(raw), 'role')
    next.sessionVersion = raw.version
    const box = state.data.chatsByRole['role-1']
    const index = box.chats.findIndex((item: any) => item.id === sessionId)
    if (index >= 0) box.chats[index] = next
    else box.chats.push(next)
    return next
  }

  const ebRunEvents = createEbRunEventConsumer({
    getState: () => state,
    emitScope: uiCore.emitScope,
    subscribeDirectEvents,
  })
  ebRunEvents.start()

  const runProbe: any = {
    track: vi.fn((initial: any) => {
      const waiter = runProbeWaiters.get(initial.id) || createDeferred<any>()
      runProbeWaiters.set(initial.id, waiter)
      return waiter.promise
    }),
    noteActivity: vi.fn(),
    probeNow: vi.fn(),
    probeAll: vi.fn(),
    stop: vi.fn(),
    activeCount: () => 0,
  }

  const netRequest = vi.fn(async (req: any) => {
    if (req.method === 'POST' && req.path === '/api/runs') {
      sentRunRequests.push(structuredClone(req.body))
    }
    if (options.onNetRequest) {
      const custom = await options.onNetRequest(req, {
        serverSessions,
        emitRunEvent,
        applyServerSessionToClient,
      })
      if (custom !== undefined) return custom
    }
    const delSingle = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/messages\/([^/]+)$/.exec(String(req.path || ''))
    if (req.method === 'DELETE' && delSingle) {
      const sessionId = decodeURIComponent(delSingle[2])
      const mid = decodeURIComponent(delSingle[3])
      const session = serverSessions.get(sessionId)
      const target = session?.messages.find((m: any) => m.id === mid)
      const parentId = String(target?.parentMessageId || '')
      session.messages = session.messages
        .filter((m: any) => m.id !== mid)
        .map((m: any) => (m.parentMessageId === mid ? { ...m, parentMessageId: parentId } : m))
      session.version += 1
      return { body: structuredClone(session) }
    }
    const delSubtree = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/messages\/([^/]+)\/subtree$/.exec(String(req.path || ''))
    if (req.method === 'DELETE' && delSubtree) {
      const sessionId = decodeURIComponent(delSubtree[2])
      const mid = decodeURIComponent(delSubtree[3])
      const session = serverSessions.get(sessionId)
      const removeIds = new Set<string>([mid])
      let grew = true
      while (grew) {
        grew = false
        for (const m of session.messages) {
          if (!removeIds.has(m.id) && removeIds.has(m.parentMessageId)) {
            removeIds.add(m.id)
            grew = true
          }
        }
      }
      session.messages = session.messages.filter((m: any) => !removeIds.has(m.id))
      session.version += 1
      return { body: structuredClone(session) }
    }
    throw new Error(`unexpected netRequest: ${req.method} ${req.path}`)
  })

  const chatOps = createChatOperations({
    getState: () => state,
    netRequest,
    showToast: vi.fn(),
    emitScope: uiCore.emitScope,
    scrollToBottomSoon: () => {},
    readImageFileAsDataUrl: async () => '',
    ensureActiveChatLoaded: async () => {
      const box = state.data.chatsByRole['role-1']
      return box.chats.find((c: any) => c.id === box.activeChatId) || null
    },
    reloadRoleSession: async (_roleId: string, sessionId: string) => {
      if (options.onReloadSession) {
        return options.onReloadSession(sessionId, () => applyServerSessionToClient(sessionId))
      }
      return applyServerSessionToClient(sessionId)
    },
    runProbe,
  })

  const activeChat = () => {
    const box = state.data.chatsByRole['role-1']
    return box.chats.find((c: any) => c.id === box.activeChatId) || null
  }

  const controller: any = {
    getState: () => state,
    getSnapshot: uiCore.getVer,
    getScopeVer: uiCore.getScopeVer,
    subscribe: uiCore.subscribe,
    subscribeScope: uiCore.subscribeScope,
    emitScope: uiCore.emitScope,
    activeRole: () => state.data.roles[0],
    activeChat,
    getComposerDraft: () => {
      const key = state.activeSessionComposerDraftKey
      return state.sessionComposerDrafts[key] || { input: state.draft.input, images: state.draft.images }
    },
    getRunInterjections: () => [],
    getMessageById: (mid: string) => activeChat()?.messages.find((m: any) => m.id === mid) || null,
    renderAssistantInto: vi.fn((el: HTMLElement, text: string) => {
      el.textContent = String(text || '')
    }),
    fmtTime: () => '12:00',
    capabilities: { ui: { showToast: vi.fn() }, clipboard: {} },
    actions: {
      setComposerInput: (next: string) => {
        const key = state.activeSessionComposerDraftKey
        state.sessionComposerDrafts[key] = { input: next, images: [] }
        state.draft.input = next
      },
      send: () => chatOps.sendChat(),
      sendFromMid: (forkFromMid: string, opts?: any) => chatOps.sendChat({ ...(opts || {}), forkFromMid }),
      stop: (runId?: string) => chatOps.stopSending(runId),
      regenerateAssistant: (mid: string, opts?: any) => chatOps.regenerateAssistantMessage(mid, opts),
      replyFromUserMessage: (mid: string, opts?: any) => chatOps.replyFromUserMessage(mid, opts),
      createBranchFromAssistant: (mid: string) => chatOps.createParallelBranchFromAssistantMessage(mid),
      switchBranchSibling: (mid: string, delta: number) => chatOps.switchBranchByAssistantSibling(mid, delta),
      setActiveBranch: (branchId: string) => chatOps.setActiveBranch(branchId),
      deleteMessage: (mid: string) => chatOps.deleteMessage(mid),
      deleteMessageSubtree: (mid: string) => chatOps.deleteMessageSubtree(mid),
      setActiveChat: (chatId: string) => {
        const box = state.data.chatsByRole['role-1']
        box.activeChatId = chatId
        state.activeSessionComposerDraftKey = `role:role-1:session:${chatId}`
        state.sessionComposerDrafts[state.activeSessionComposerDraftKey] ||= { input: '', images: [] }
        uiCore.emitScope(refreshScopes.navigation())
        uiCore.emitScope(refreshScopes.chatList('role', 'role-1'))
        uiCore.emitScope(refreshScopes.session('role', 'role-1', chatId))
      },
      checkToolWorkDirectoryPrompt: () => {},
      prewarmRenderCache: () => ({ cancel: () => {} }),
    },
  }

  return {
    state,
    controller,
    chatOps,
    serverSessions,
    sentRunRequests,
    emitRunEvent,
    applyServerSessionToClient,
    settleRunProbe: (runId: string, finalState: any) => {
      const waiter = runProbeWaiters.get(runId) || createDeferred<any>()
      runProbeWaiters.set(runId, waiter)
      waiter.resolve(finalState)
    },
    stop: () => {
      ebRunEvents.stop()
    },
  }
}

export async function settle(ms = 35) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

export function visibleMids(host: HTMLElement): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const el of Array.from(host.querySelectorAll('[data-mid]'))) {
    const mid = String(el.getAttribute('data-mid') || '').trim()
    if (!mid || seen.has(mid)) continue
    seen.add(mid)
    out.push(mid)
  }
  return out
}

export function openBranchTree(host: HTMLElement) {
  const btn = host.querySelector('button[aria-label="展开分支树"]') as HTMLButtonElement | null
  if (!btn) throw new Error('未找到「展开分支树」按钮')
  act(() => {
    btn.click()
  })
}

export function clickTreeNodeByText(host: HTMLElement, textSnippet: string) {
  const nodes = Array.from(host.querySelectorAll('[data-tree-node="1"]'))
  const matched = nodes.find((node) => (node.textContent || '').includes(textSnippet))
  if (!matched) {
    throw new Error(`未在分支树中找到文本包含「${textSnippet}」的节点，现有节点：${nodes.map((n) => n.textContent).join(' | ')}`)
  }
  act(() => {
    matched.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

export function revealRowActions(host: HTMLElement, mid: string): HTMLElement {
  const row = host.querySelector(`[data-mid="${mid}"]`) as HTMLElement | null
  if (!row) throw new Error(`未找到消息行 data-mid="${mid}"`)
  act(() => {
    row.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    row.dispatchEvent(new FocusEvent('focus', { bubbles: false }))
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    row.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
  })
  return row
}

export function mountBranchApp(controller: any) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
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
  return {
    host,
    unmount: () => {
      act(() => {
        root.unmount()
      })
      host.remove()
    },
  }
}

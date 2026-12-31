// @vitest-environment happy-dom
//
// 回归：运行中插话落盘广播与后台会话快照并发对账时，
// 已出现的用户插话绝不能被在途旧快照抹掉，工作过程缩略栏也不得因此重新展开。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEbRunEventConsumer } from '../controller/ebRunEvents'
import { isAssistantGenerating } from '../domain/assistantRunState'
import { isRuntimeMessageInFlight } from '../domain/runtimeMessageMarker'
import { AI_CHAT_DIRECT_EVENT } from '../protocol/aiChatProtocol'
import { createLazyChatStore } from '../storage/lazyChatStore'
import { normalizeStoredChat } from '../storage/normalizeStoredChat'
import { AiChatApp } from './App'
import { createUiCore } from './uiCore'
import { createUiPolling } from './uiPolling'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function buildInterjectionScenario(reloadChatBodyImpl: () => Promise<any>) {
  const uiCore = createUiCore()
  const directListeners = new Set<(event: any) => void>()

  const normalizedChat = normalizeStoredChat(
    {
      id: 'chat-1',
      title: '插话复现会话',
      status: 'running',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_100,
      version: 1,
      messages: [
        {
          id: 'u-1',
          type: 'user',
          role: 'user',
          content: '帮我检查项目状态',
          parentMessageId: '',
          branchId: 'main',
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_000_000,
        },
      ],
      branching: {
        schemaVersion: 1,
        activeBranchId: 'main',
        branches: [{ id: 'main', name: '主线', headMid: 'u-1', createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, forkFromMid: '' }],
      },
    },
    'role',
  )
  normalizedChat.sessionVersion = 1

  const state: any = {
    loading: false,
    modal: '',
    activeRunCards: [],
    settledRuns: {},
    runInterjectionsByRunId: {},
    followRunIntent: {
      runId: 'run-1',
      targetKind: 'role',
      targetId: 'role-1',
      sessionId: 'chat-1',
      previousMessageIds: new Set<string>(),
      anchorMid: 'u-1',
      inputMessageId: 'u-1',
      lastMessageId: 'u-1',
    },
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
    sessionComposerDrafts: { 'role:role-1:session:chat-1': { input: '', images: [] } },
    activeSessionComposerDraftKey: 'role:role-1:session:chat-1',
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
        workProcessDisplayEnabled: true,
        workProcessDisplayMode: 'collapse-when-done',
        workProcessInnerScrollEnabled: false,
        workProcessInnerScrollHeight: 420,
        workProcessInnerScrollWidth: 85,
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
          activeChatId: 'chat-1',
          chatMetas: [
            {
              id: 'chat-1',
              title: '插话复现会话',
              createdAt: 1_700_000_000_000,
              updatedAt: 1_700_000_000_100,
              lastMessagePreview: '帮我检查项目状态',
              messageCount: 1,
              hasPending: true,
              runStatus: 'running',
              runStatusChangedAt: 1_700_000_000_100,
              listAnchorAt: 1_700_000_000_100,
              contextTokens: 0,
            },
          ],
          chats: [normalizedChat],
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

  const lazyStore = createLazyChatStore({
    storage: { get: async () => null, set: async () => {} },
    getState: () => state,
    loadSplitMeta: async () => ({ roleFolders: { 'role-1': 'role-1' } }),
    getSplitMetaCache: () => ({ roleFolders: { 'role-1': 'role-1' } }),
    loadChatIndex: async () => null,
  })

  const ebRunEvents = createEbRunEventConsumer({
    getState: () => state,
    emitScope: uiCore.emitScope,
    subscribeDirectEvents,
  })
  ebRunEvents.start()

  const uiPolling = createUiPolling({
    getState: () => state,
    emitScope: uiCore.emitScope,
    subscribeDirectEvents,
    activeTargetKind: () => 'role',
    activeChatFromData: () => state.data.chatsByRole['role-1'].chats[0],
    refreshChatIndex: async () => null,
    reloadChatBody: reloadChatBodyImpl,
    upsertLoadedChat: (kind, targetId, chat) => lazyStore.upsertLoadedChat(kind, targetId, chat),
    syncWorkspaceChatById: async () => false,
    refreshWorkspaceChats: async () => null,
  })
  uiPolling.startUiPollers()

  const controller: any = {
    getState: () => state,
    getSnapshot: uiCore.getVer,
    getScopeVer: uiCore.getScopeVer,
    subscribe: uiCore.subscribe,
    subscribeScope: uiCore.subscribeScope,
    emitScope: uiCore.emitScope,
    activeRole: () => state.data.roles[0],
    activeChat: () => state.data.chatsByRole['role-1'].chats[0],
    getComposerDraft: () => ({ input: state.draft.input, images: state.draft.images }),
    getRunInterjections: () => [],
    getMessageById: (mid: string) => {
      const chat = state.data.chatsByRole['role-1'].chats[0]
      return chat.messages.find((m: any) => m.id === mid) || null
    },
    renderAssistantInto: vi.fn((el: HTMLElement, text: string) => {
      el.textContent = String(text || '')
    }),
    fmtTime: () => '21:20',
    capabilities: { ui: {}, clipboard: {} },
    actions: {
      setComposerInput: (next: string) => {
        state.draft.input = next
      },
      checkToolWorkDirectoryPrompt: () => {},
      prewarmRenderCache: () => ({ cancel: () => {} }),
    },
  }

  return {
    state,
    controller,
    emitDirect,
    chat: () => state.data.chatsByRole['role-1'].chats[0],
    stop: () => {
      ebRunEvents.stop()
      uiPolling.stopUiPollers()
    },
  }
}

async function settleFrames(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function sessionChangeEvent(version: number, changeType: 'message_added' | 'session_persisted' = 'message_added') {
  return {
    targetKind: changeType === 'session_persisted' ? 'session' : 'message',
    location: { kind: 'role', roleId: 'role-1', workspaceId: '', sessionId: 'chat-1' },
    changeType,
    version,
    occurredAt: new Date(1_700_000_000_000 + version * 100).toISOString(),
  }
}

describe('AiChatApp 运行中插话与工作过程缩略栏稳定性', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  afterEach(() => {
    if (root) {
      void act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  it('工具回合连续落盘触发在途旧快照回落时，已插入的用户插话不消失且工作过程缩略栏不重新展开', async () => {
    const baseUser = {
      id: 'u-1',
      type: 'user',
      content: '帮我检查项目状态',
      parentMessageId: '',
      branchId: 'main',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    }
    const toolRunningAssistant = {
      id: 'a-1',
      type: 'assistant',
      content: '',
      parts: [
        {
          id: 'part-tool-1',
          callId: 'call-1',
          type: 'tool',
          toolName: 'file_reader',
          state: 'running',
          input: { path: 'README.md' },
        },
      ],
      parentMessageId: 'u-1',
      branchId: 'main',
      createdAt: 1_700_000_000_200,
      updatedAt: 1_700_000_000_300,
    }
    const toolCompletedAssistant = {
      ...toolRunningAssistant,
      parts: [
        {
          ...toolRunningAssistant.parts[0],
          state: 'completed',
          result: { id: 'res-1', actionId: 'call-1', toolName: 'file_reader', status: 'success', content: 'ok', durationMs: 80 },
        },
      ],
      updatedAt: 1_700_000_000_500,
    }
    const interjectionUser = {
      id: 'u-interject-1',
      type: 'user',
      content: '顺便把配置也检查一下',
      parentMessageId: 'a-1',
      branchId: 'main',
      createdAt: 1_700_000_000_600,
      updatedAt: 1_700_000_000_600,
    }

    // 模拟真实工具回合里的 4 次连续拉取：
    // 前 3 次拉取分别读到 v2 / v4 / v5（均尚不含插话 u-interject-1），
    // 第 3 次拉取在途期间内核写入 v6（含 u-interject-1）并广播 run_message_update；
    // 第 4 次拉取应能继续追到 v6 并确认落盘。
    const gates: Array<Deferred<any>> = [createDeferred(), createDeferred(), createDeferred(), createDeferred()]
    let pullIndex = 0
    const sc = buildInterjectionScenario(() => {
      const idx = pullIndex
      pullIndex += 1
      if (idx < gates.length) return gates[idx].promise
      return Promise.resolve({
        id: 'chat-1',
        title: '插话复现会话',
        status: 'running',
        version: 6,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_600,
        messages: [baseUser, toolCompletedAssistant, interjectionUser],
      })
    })

    try {
      host = document.createElement('div')
      document.body.appendChild(host)
      root = createRoot(host)

      act(() => {
        root.render(
          <AiChatApp
            controller={sc.controller}
            bootstrap={{ businessAvailable: true } as any}
            releaseViews={{ tool: {}, plugin: {} } as any}
            onReleaseRefresh={() => {}}
          />,
        )
      })
      await settleFrames()

      // 1. 运行启动并进入工具调用（工作过程应展开）
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_started',
          runId: 'run-1',
          payload: {
            id: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u-1',
            lastMessageId: 'u-1',
            status: 'running',
            stream: true,
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_delta',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a-1',
            parentMessageId: 'u-1',
            messageType: 'assistant',
            messageCreatedAt: 1_700_000_000_200,
            stream: true,
            status: 'running',
            partsDelta: toolRunningAssistant.parts,
          },
        })
      })
      await settleFrames()
      expect(host.querySelector('[data-tool-process-divider="start"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandLessIcon"]')).not.toBeNull()

      // 2. 工具回合连续落盘 v2 → v3 → v4 → v5（不含插话），在同一条对账链内推进前 3 轮拉取
      //    （每轮在途期间都有下一版落盘到达，模拟真实工具回合连续 saveRunSession）
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxSessionChange, sessionChangeEvent(2))
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxSessionChange, sessionChangeEvent(3))
      })
      gates[0].resolve({
        id: 'chat-1',
        title: '插话复现会话',
        status: 'running',
        version: 2,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_200,
        messages: [baseUser, toolRunningAssistant],
      })
      await settleFrames()

      // 第 2 轮拉取（wanted=3）在途期间：工具完成，v4/v5 落盘、assistant_message_update 到达
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxSessionChange, sessionChangeEvent(4))
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxSessionChange, sessionChangeEvent(5))
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_update',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: toolCompletedAssistant,
            createdAt: 1_700_000_000_500,
          },
        })
      })
      gates[1].resolve({
        id: 'chat-1',
        title: '插话复现会话',
        status: 'running',
        version: 3,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_300,
        messages: [baseUser, toolRunningAssistant],
      })
      await settleFrames()

      // 3. 第 3 轮拉取（wanted=5）已在途；安全点消费插话：写入 v6（含 u-interject-1），
      //    广播 session_changed(v6) 与 run_message_update(u-interject-1)
      expect(pullIndex).toBe(3)
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxSessionChange, sessionChangeEvent(6))
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_message_update',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: interjectionUser,
            createdAt: 1_700_000_000_600,
          },
        })
      })
      await settleFrames()

      // 此时插话已呈现，且前一段已完成的工作过程应已收起（箭头朝下 ExpandMoreIcon，不再是展开态 ExpandLessIcon）
      expect(host.querySelector('[data-mid="u-interject-1"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandMoreIcon"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandLessIcon"]')).toBeNull()

      // 4. 在途的第 3 轮拉取此时返回旧快照 v5（尚不含 u-interject-1）！
      gates[2].resolve({
        id: 'chat-1',
        title: '插话复现会话',
        status: 'running',
        version: 5,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_500,
        messages: [baseUser, toolCompletedAssistant],
      })
      await settleFrames()

      // 核心断言 A：旧快照回落瞬间，内存与 DOM 中的用户插话均不得消失，且工作过程缩略栏绝不能重新展开！
      expect(sc.chat().messages.some((m: any) => m.id === 'u-interject-1')).toBe(true)
      expect(host.querySelector('[data-mid="u-interject-1"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandMoreIcon"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandLessIcon"]')).toBeNull()

      // 核心断言 B：对账链必须继续追完 v6（不能在第 3 轮截断丢弃 v6）！
      expect(pullIndex).toBeGreaterThanOrEqual(4)
      gates[3].resolve({
        id: 'chat-1',
        title: '插话复现会话',
        status: 'running',
        version: 6,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_600,
        messages: [baseUser, toolCompletedAssistant, interjectionUser],
      })
      await settleFrames()

      // v6 落地确认后：插话仍在、缩略栏保持收起、sessionVersion 追平到 6、且插话不再残留 runtimeOnly 标记。
      expect(host.querySelector('[data-mid="u-interject-1"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandMoreIcon"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandLessIcon"]')).toBeNull()
      expect(sc.chat().sessionVersion).toBe(6)
      const confirmedInterjection = sc.chat().messages.find((m: any) => m.id === 'u-interject-1')
      expect(confirmedInterjection).toBeTruthy()
      expect(isRuntimeMessageInFlight(confirmedInterjection)).toBe(false)

      // 5. 后续 AI 针对插话开始回复并收口：插话与新回复连续呈现，前段工作过程全程保持收起不抖动。
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_delta',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a-2',
            parentMessageId: 'u-interject-1',
            messageType: 'assistant',
            messageCreatedAt: 1_700_000_000_800,
            contentDelta: '好的，配置我也一并检查完了。',
            stream: true,
            status: 'running',
          },
        })
      })
      await settleFrames()
      expect(host.querySelector('[data-mid="u-interject-1"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="a-2"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandMoreIcon"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandLessIcon"]')).toBeNull()

      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_completed',
          runId: 'run-1',
          payload: {
            id: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u-interject-1',
            lastMessageId: 'a-2',
            status: 'completed',
          },
        })
      })
      await settleFrames()
      expect(host.querySelector('[data-mid="u-interject-1"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="a-2"]')).not.toBeNull()
      expect(sc.chat().messages.every((m: any) => !isRuntimeMessageInFlight(m))).toBe(true)
    } finally {
      sc.stop()
    }
  })

  it('纯文本回合后插话落盘时，前一条同运行助手消息应立即收敛不再停留在生成中', async () => {
    const sc = buildInterjectionScenario(async () => null)
    try {
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_started',
          runId: 'run-1',
          payload: {
            id: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u-1',
            lastMessageId: 'u-1',
            status: 'running',
            stream: true,
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_delta',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a-text-1',
            parentMessageId: 'u-1',
            messageType: 'assistant',
            messageCreatedAt: 1_700_000_000_200,
            contentDelta: '第一轮纯文本答复',
            stream: true,
            status: 'running',
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_message_update',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: {
              id: 'u-interject-2',
              type: 'user',
              content: '追问一点',
              parentMessageId: 'a-text-1',
              branchId: 'main',
              createdAt: 1_700_000_000_400,
              updatedAt: 1_700_000_000_400,
            },
            createdAt: 1_700_000_000_400,
          },
        })
      })
      await settleFrames()

      const prevAssistant = sc.chat().messages.find((m: any) => m.id === 'a-text-1')
      expect(prevAssistant).toBeTruthy()
      expect(isAssistantGenerating(prevAssistant)).toBe(false)
    } finally {
      sc.stop()
    }
  })

  it('AI 交付最终回复后突发异步工具返回与二次工具调用（含跨运行续跑与同运行安全点回灌），旧最终回复始终保持在折叠夹外', async () => {
    const sc = buildInterjectionScenario(async () => null)
    try {
      host = document.createElement('div')
      document.body.appendChild(host)
      root = createRoot(host)
      act(() => {
        root.render(
          <AiChatApp
            controller={sc.controller}
            bootstrap={{ businessAvailable: true } as any}
            releaseViews={{ tool: {}, plugin: {} } as any}
            onReleaseRefresh={() => {}}
          />,
        )
      })
      await settleFrames()

      // 1. Run 1：先执行一次工具回合 a-tool-1，再交付第一份最终回复 a-final-1 并正常收口
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_started',
          runId: 'run-1',
          payload: { id: 'run-1', roleId: 'role-1', sessionId: 'chat-1', inputMessageId: 'u-1', lastMessageId: 'u-1', status: 'running', stream: true },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_update',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: {
              id: 'a-tool-1',
              type: 'assistant',
              content: '已启动后台构建任务',
              parentMessageId: 'u-1',
              branchId: 'main',
              parts: [
                { id: 't-1', type: 'tool', callId: 'c-1', toolName: 'run_build', state: 'completed', result: { status: 'success', content: 'accepted' } },
              ],
              createdAt: 1_700_000_000_200,
              updatedAt: 1_700_000_000_200,
            },
            createdAt: 1_700_000_000_200,
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_delta',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a-final-1',
            parentMessageId: 'a-tool-1',
            messageType: 'assistant',
            messageCreatedAt: 1_700_000_000_300,
            contentDelta: '这是第一份最终回复：后台构建已启动。',
            stream: true,
            status: 'running',
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_completed',
          runId: 'run-1',
          payload: { id: 'run-1', roleId: 'role-1', sessionId: 'chat-1', inputMessageId: 'u-1', lastMessageId: 'a-final-1', status: 'completed' },
        })
      })
      await settleFrames()

      // 首轮收口后：a-tool-1 收进第 1 段折叠夹，a-final-1 稳稳在夹外可见
      expect(host.querySelectorAll('[data-tool-process-divider="start"]').length).toBe(1)
      expect(host.querySelector('[data-mid="a-tool-1"]')).toBeNull()
      expect(host.querySelector('[data-mid="a-final-1"]')).not.toBeNull()

      // 2. Run 2（异步任务完成触发续跑）：先插入 async_tool_result，再发起新一轮工具调用 a-tool-2 与第二份最终回复 a-final-2
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_started',
          runId: 'run-2',
          payload: { id: 'run-2', roleId: 'role-1', sessionId: 'chat-1', inputMessageId: 'a-final-1', lastMessageId: 'a-final-1', status: 'running', stream: true },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_message_update',
          runId: 'run-2',
          payload: {
            runId: 'run-2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: {
              id: 'async-res-1',
              type: 'async_tool_result',
              content: '<eucli-box-async-tool-result task-id="build-1">ok</eucli-box-async-tool-result>',
              parentMessageId: 'a-final-1',
              branchId: 'main',
              createdAt: 1_700_000_000_400,
              updatedAt: 1_700_000_000_400,
            },
            createdAt: 1_700_000_000_400,
          },
        })
      })
      await settleFrames()

      // 关键断言：异步工具结果刚插入后，a-final-1 绝不被倒夹进折叠夹，第 1 段仍保持收起！
      expect(host.querySelectorAll('[data-tool-process-divider="start"]').length).toBe(1)
      expect(host.querySelector('[data-mid="a-final-1"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="async-res-1"]')).not.toBeNull()
      expect(host.querySelector('[data-tool-process-divider="start"] [data-testid="ExpandMoreIcon"]')).not.toBeNull()

      // Run 2 执行第二轮工具并交付第二份最终回复，且紧接着在同一次 run-2 的安全点又回灌一条 async-res-2
      act(() => {
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_update',
          runId: 'run-2',
          payload: {
            runId: 'run-2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: {
              id: 'a-tool-2',
              type: 'assistant',
              content: '验收构建产物',
              parentMessageId: 'async-res-1',
              branchId: 'main',
              parts: [
                { id: 't-2', type: 'tool', callId: 'c-2', toolName: 'check_artifact', state: 'completed', result: { status: 'success', content: 'verified' } },
              ],
              createdAt: 1_700_000_000_500,
              updatedAt: 1_700_000_000_500,
            },
            createdAt: 1_700_000_000_500,
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'assistant_message_delta',
          runId: 'run-2',
          payload: {
            runId: 'run-2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a-final-2',
            parentMessageId: 'a-tool-2',
            messageType: 'assistant',
            messageCreatedAt: 1_700_000_000_600,
            contentDelta: '这是第二份最终回复：产物验收通过。',
            stream: true,
            status: 'running',
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_message_update',
          runId: 'run-2',
          payload: {
            runId: 'run-2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            message: {
              id: 'async-res-2',
              type: 'async_tool_result',
              content: '<eucli-box-async-tool-result task-id="build-2">done</eucli-box-async-tool-result>',
              parentMessageId: 'a-final-2',
              branchId: 'main',
              createdAt: 1_700_000_000_700,
              updatedAt: 1_700_000_000_700,
            },
            createdAt: 1_700_000_000_700,
          },
        })
        sc.emitDirect(AI_CHAT_DIRECT_EVENT.eucliBoxRunEvent, {
          type: 'run_completed',
          runId: 'run-2',
          payload: { id: 'run-2', roleId: 'role-1', sessionId: 'chat-1', inputMessageId: 'a-final-1', lastMessageId: 'async-res-2', status: 'completed' },
        })
      })
      await settleFrames()

      // 两段工作过程独立折叠，第一份与第二份最终回复（含同运行安全点回灌后的 a-final-2）全部在夹外可见！
      const dividers = host.querySelectorAll('[data-tool-process-divider="start"]')
      expect(dividers.length).toBe(2)
      expect(dividers[0].textContent).toContain('1 轮 · 1 次工具调用')
      expect(dividers[1].textContent).toContain('1 轮 · 1 次工具调用')
      expect(host.querySelector('[data-mid="a-tool-1"]')).toBeNull()
      expect(host.querySelector('[data-mid="a-tool-2"]')).toBeNull()
      expect(host.querySelector('[data-mid="a-final-1"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="async-res-1"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="a-final-2"]')).not.toBeNull()
      expect(host.querySelector('[data-mid="async-res-2"]')).not.toBeNull()
    } finally {
      sc.stop()
    }
  })
})

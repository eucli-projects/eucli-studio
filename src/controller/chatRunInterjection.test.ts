// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { createChatOperations } from './chatOperations'
import { createEbRunEventConsumer } from './ebRunEvents'
import { registerEbRoleRunCard } from '../domain/activeRunCards'
import { readRunInterjectionQueue } from '../domain/runInterjectionQueue'
import { COMPOSER_REFRESH_SCOPE, refreshScopes } from '../domain/uiRefreshScope'

const SAMPLE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function createRunHarness(netRequestImpl: (req: any) => Promise<any>) {
  const state: any = {
    loading: false,
    activeRunCards: [],
    settledRuns: {},
    runInterjectionsByRunId: {},
    activeSessionComposerDraftKey: 'role:role-a:session:chat-1',
    sessionComposerDrafts: {
      'role:role-a:session:chat-1': { input: '', images: [] },
    },
    draft: {
      activeTargetKind: 'role',
      activeRoleId: 'role-a',
      activeWorkspaceId: '',
      input: '',
      images: [],
    },
    data: {
      ui: { activeTargetKind: 'role', activeRoleId: 'role-a', activeWorkspaceId: '' },
      roles: [{ id: 'role-a', name: '角色 A', modelCandidates: [], toolPolicy: { tools: [], nativeTools: [], runModes: {} } }],
      workspaces: [],
      chatsByRole: {
        'role-a': {
          activeChatId: 'chat-1',
          chatMetas: [{ id: 'chat-1', title: '测试会话', createdAt: 1, updatedAt: 1 }],
          chats: [
            {
              id: 'chat-1',
              title: '测试会话',
              branching: { activeBranchId: 'main', branches: [{ id: 'main', headMid: 'a1' }] },
              messages: [
                { id: 'u1', type: 'user', role: 'user', content: '初始提问', branchId: 'main', parentMid: '', createdAt: 1, updatedAt: 1 },
                { id: 'a1', type: 'assistant', role: 'assistant', content: '正在回答…', branchId: 'main', parentMid: 'u1', createdAt: 2, updatedAt: 2 },
              ],
            },
          ],
        },
      },
      chatsByWorkspace: {},
    },
  }
  const emitScope = vi.fn()
  const showToast = vi.fn()
  const netRequest = vi.fn(netRequestImpl)
  const runProbe: any = {
    track: vi.fn(async (initial: any) => ({ ...initial, status: 'completed' })),
    noteActivity: vi.fn(),
    probeNow: vi.fn(),
    probeAll: vi.fn(),
    stop: vi.fn(),
    activeCount: () => 0,
  }
  const ops = createChatOperations({
    getState: () => state,
    netRequest,
    showToast,
    emitScope,
    scrollToBottomSoon: () => {},
    readImageFileAsDataUrl: async () => SAMPLE_PNG,
    ensureActiveChatLoaded: async () => state.data.chatsByRole['role-a'].chats[0],
    reloadRoleSession: async () => state.data.chatsByRole['role-a'].chats[0],
    runProbe,
  })
  return { state, ops, netRequest, emitScope, showToast, runProbe }
}

describe('运行中插话机制：统一入口原子裁决与事件消费', () => {
  it('运行中发送消息统一走 POST /api/runs，内核返回 interjected 时更新队列投影、不重复起探针且保留原运行卡', async () => {
    const harness = createRunHarness(async (req) => {
      if (req.method === 'POST' && req.path === '/api/runs') {
        return {
          body: {
            id: 'run-1',
            roleId: 'role-a',
            sessionId: 'chat-1',
            status: 'running',
            stream: true,
            deliveryMode: 'interjected',
            interjection: {
              runId: 'run-1',
              sessionId: 'chat-1',
              revision: 1,
              item: { id: 'inj-1', message: '补充一下细节', attachments: [{ kind: 'image', name: 'pic.png', mime: 'image/png' }], createdAt: '2026-12-27T00:00:00Z' },
              items: [{ id: 'inj-1', message: '补充一下细节', attachments: [{ kind: 'image', name: 'pic.png', mime: 'image/png' }], createdAt: '2026-12-27T00:00:00Z' }],
              updatedAt: '2026-12-27T00:00:00Z',
            },
          },
        }
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })

    registerEbRoleRunCard(harness.state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'a1',
      anchorMessageId: 'u1',
      status: 'running',
    })
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = {
      input: '补充一下细节',
      images: [{ id: 'img-1', name: 'pic.png', dataUrl: SAMPLE_PNG }],
    }
    harness.state.draft.input = '补充一下细节'
    harness.state.draft.images = [{ id: 'img-1', name: 'pic.png', dataUrl: SAMPLE_PNG }]

    await harness.ops.sendChat({ forkFromMid: 'a1' })

    expect(harness.netRequest).toHaveBeenCalledTimes(1)
    expect(harness.netRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: '/api/runs',
        body: expect.objectContaining({
          roleId: 'role-a',
          sessionId: 'chat-1',
          message: '补充一下细节',
          attachments: [expect.objectContaining({ kind: 'image', name: 'pic.png', dataUrl: SAMPLE_PNG })],
        }),
      }),
    )
    expect(harness.netRequest.mock.calls[0][0].body.parentMessageId).toBeUndefined()
    expect(harness.runProbe.track).not.toHaveBeenCalled()
    expect(harness.state.activeRunCards).toHaveLength(1)
    expect(readRunInterjectionQueue(harness.state, 'run-1')).toHaveLength(1)
    expect(harness.state.draft.input).toBe('')
    expect(harness.state.draft.images).toEqual([])
    expect(harness.emitScope).toHaveBeenCalledWith(COMPOSER_REFRESH_SCOPE)
  })

  it('连续快速插话：第一条请求在途期间输入第二条，第一条返回后绝不清空第二条草稿', async () => {
    const firstGate: { resolve?: (value: any) => void } = {}
    const harness = createRunHarness((req) => {
      if (req.method === 'POST' && req.path === '/api/runs') {
        if (req.body?.message === '第一条') {
          return new Promise((resolve) => {
            firstGate.resolve = resolve
          })
        }
        return Promise.resolve({
          body: {
            id: 'run-1',
            roleId: 'role-a',
            sessionId: 'chat-1',
            status: 'running',
            deliveryMode: 'interjected',
            interjection: {
              runId: 'run-1',
              sessionId: 'chat-1',
              revision: 2,
              item: { id: 'inj-2', message: '第二条', attachments: [], createdAt: '2026-12-27T00:00:01Z' },
              items: [
                { id: 'inj-1', message: '第一条', attachments: [], createdAt: '2026-12-27T00:00:00Z' },
                { id: 'inj-2', message: '第二条', attachments: [], createdAt: '2026-12-27T00:00:01Z' },
              ],
              updatedAt: '2026-12-27T00:00:01Z',
            },
          },
        })
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })

    registerEbRoleRunCard(harness.state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'a1',
      anchorMessageId: 'u1',
      status: 'running',
    })
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = { input: '第一条', images: [] }
    harness.state.draft.input = '第一条'

    // 发起第一条插话（此时请求仍在途）
    const firstSend = harness.ops.sendChat({ forkFromMid: 'a1' })
    await vi.waitFor(() => {
      expect(firstGate.resolve).toBeDefined()
    })

    // 第一条发出瞬间草稿应已清空，用户立刻输入第二条
    expect(harness.state.draft.input).toBe('')
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = { input: '第二条', images: [] }
    harness.state.draft.input = '第二条'

    // 第一条请求此时才返回：绝不能把用户刚打的「第二条」抹掉
    firstGate.resolve?.({
      body: {
        id: 'run-1',
        roleId: 'role-a',
        sessionId: 'chat-1',
        status: 'running',
        deliveryMode: 'interjected',
        interjection: {
          runId: 'run-1',
          sessionId: 'chat-1',
          revision: 1,
          item: { id: 'inj-1', message: '第一条', attachments: [], createdAt: '2026-12-27T00:00:00Z' },
          items: [{ id: 'inj-1', message: '第一条', attachments: [], createdAt: '2026-12-27T00:00:00Z' }],
          updatedAt: '2026-12-27T00:00:00Z',
        },
      },
    })
    await firstSend

    expect(harness.state.draft.input).toBe('第二条')
  })

  it('发送瞬间旧运行刚好结束时，单一 POST /api/runs 由内核直接新起运行，无需二次回退请求', async () => {
    const calls: Array<{ method: string; path: string }> = []
    const harness = createRunHarness(async (req) => {
      calls.push({ method: req.method, path: req.path })
      if (req.method === 'POST' && req.path === '/api/runs') {
        return {
          body: {
            id: 'run-2',
            roleId: 'role-a',
            sessionId: 'chat-1',
            inputMessageId: 'u2',
            lastMessageId: 'u2',
            status: 'running',
            stream: true,
            deliveryMode: 'started',
          },
        }
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })

    registerEbRoleRunCard(harness.state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'a1',
      anchorMessageId: 'u1',
      status: 'running',
    })
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = { input: '别丢我的消息', images: [] }
    harness.state.draft.input = '别丢我的消息'

    await harness.ops.sendChat({ forkFromMid: 'a1' })

    expect(calls).toEqual([{ method: 'POST', path: '/api/runs' }])
    expect(harness.runProbe.track).toHaveBeenCalledTimes(1)
    expect(harness.state.draft.input).toBe('')
    expect(harness.showToast).not.toHaveBeenCalledWith(expect.anything(), { kind: 'error' })
  })

  it('不可插话的运行（runtime.interjection_unsupported）由内核拒绝后报错提示并无损恢复草稿', async () => {
    const calls: Array<{ method: string; path: string }> = []
    const harness = createRunHarness(async (req) => {
      calls.push({ method: req.method, path: req.path })
      if (req.method === 'POST' && req.path === '/api/runs') {
        const err: any = new Error('current run does not accept interjections')
        err.code = 'runtime.interjection_unsupported'
        throw err
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })

    registerEbRoleRunCard(harness.state, {
      runId: 'run-compact',
      roleId: 'role-a',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'a1',
      anchorMessageId: 'u1',
      status: 'running',
    })
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = { input: '压缩时别丢字', images: [] }
    harness.state.draft.input = '压缩时别丢字'

    await harness.ops.sendChat({ forkFromMid: 'a1' })

    expect(calls).toEqual([{ method: 'POST', path: '/api/runs' }])
    expect(harness.state.draft.input).toBe('压缩时别丢字')
    expect(harness.showToast).toHaveBeenCalledWith(expect.stringContaining('不支持'), { kind: 'error' })
  })

  it('显式历史分叉草稿（branchDraft）与多分支发送透传 parentMessageId 给内核', async () => {
    const sentBodies: any[] = []
    const harness = createRunHarness(async (req) => {
      if (req.method === 'POST' && req.path === '/api/runs') {
        sentBodies.push(req.body)
        return {
          body: {
            id: 'run-branch',
            roleId: 'role-a',
            sessionId: 'chat-1',
            inputMessageId: 'u-fork',
            lastMessageId: 'u-fork',
            status: 'running',
            stream: true,
            deliveryMode: 'started',
          },
        }
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })
    harness.state.branchDraft = { roleId: 'role-a', chatId: 'chat-1', forkFromMid: 'u1' }
    harness.state.sessionComposerDrafts['role:role-a:session:chat-1'] = { input: '从 u1 开新分支', images: [] }
    harness.state.draft.input = '从 u1 开新分支'

    await harness.ops.sendChat({ forkFromMid: 'a1' })

    expect(sentBodies).toHaveLength(1)
    expect(sentBodies[0].parentMessageId).toBe('u1')
    expect(harness.state.branchDraft).toBeNull()
  })

  it('支持消费前撤销单条与一键清空插话队列', async () => {
    const harness = createRunHarness(async (req) => {
      if (req.method === 'DELETE' && req.path === '/api/runs/run-1/interjections/inj-1') {
        return {
          body: {
            runId: 'run-1',
            sessionId: 'chat-1',
            revision: 2,
            items: [{ id: 'inj-2', message: '保留项', attachments: [], createdAt: '2026-12-27T00:00:01Z' }],
          },
        }
      }
      if (req.method === 'DELETE' && req.path === '/api/runs/run-1/interjections') {
        return {
          body: {
            runId: 'run-1',
            sessionId: 'chat-1',
            revision: 3,
            items: [],
          },
        }
      }
      throw new Error(`unexpected request: ${req.method} ${req.path}`)
    })

    await harness.ops.removeRunInterjection('run-1', 'inj-1')
    expect(readRunInterjectionQueue(harness.state, 'run-1').map((i) => i.id)).toEqual(['inj-2'])

    await harness.ops.clearRunInterjections('run-1')
    expect(readRunInterjectionQueue(harness.state, 'run-1')).toEqual([])
  })

  it('事件消费者处理队列更新、退回回填草稿，以及消费后广播的用户插话消息', async () => {
    const state: any = {
      data: {
        ui: { activeTargetKind: 'role', activeRoleId: 'role-a' },
        roles: [{ id: 'role-a', name: '角色 A' }],
        workspaces: [],
        chatsByRole: {
          'role-a': {
            activeChatId: 'chat-1',
            chatMetas: [{ id: 'chat-1', title: '测试', createdAt: 1, updatedAt: 1 }],
            chats: [
              {
                id: 'chat-1',
                title: '测试',
                branching: { activeBranchId: 'main', branches: [{ id: 'main', headMid: 'a1' }] },
                messages: [
                  { id: 'u1', type: 'user', role: 'user', content: 'hi', branchId: 'main', parentMid: '', createdAt: 1, updatedAt: 1 },
                  { id: 'a1', type: 'assistant', role: 'assistant', content: 'reply 1', branchId: 'main', parentMid: 'u1', createdAt: 2, updatedAt: 2 },
                ],
              },
            ],
          },
        },
        chatsByWorkspace: {},
      },
      activeRunCards: [],
      settledRuns: {},
      runInterjectionsByRunId: {},
      activeSessionComposerDraftKey: 'role:role-a:session:chat-1',
      sessionComposerDrafts: { 'role:role-a:session:chat-1': { input: '', images: [] } },
      draft: { activeTargetKind: 'role', activeRoleId: 'role-a', input: '', images: [] },
    }
    const emitScope = vi.fn()
    const consumer = createEbRunEventConsumer({ getState: () => state, emitScope })

    // 1. 收到消费后广播的独立用户插话消息（run_message_update, type=user）
    consumer.applyRunEvent({
      id: 'evt-user-1',
      runId: 'run-1',
      type: 'run_message_update',
      payload: {
        runId: 'run-1',
        roleId: 'role-a',
        sessionId: 'chat-1',
        status: 'running',
        stream: true,
        message: {
          id: 'u-interject-1',
          type: 'user',
          content: '插话落盘消息',
          parentMessageId: 'a1',
          branchId: 'main',
          attachments: [{ id: 'att-1', kind: 'image', name: 'shot.png', path: 'sessions/roles/role-a/chat-1/attachments/att-1/image.png' }],
          createdAt: 10,
          updatedAt: 10,
        },
        createdAt: 10,
      },
    })

    const chat = state.data.chatsByRole['role-a'].chats[0]
    const appended = chat.messages.find((m: any) => m.id === 'u-interject-1')
    expect(appended).toBeTruthy()
    expect(appended.role).toBe('user')
    expect(appended.type).toBe('user')
    expect(appended.content).toBe('插话落盘消息')
    expect(appended.images).toEqual(['sessions/roles/role-a/chat-1/attachments/att-1/image.png'])
    expect(chat.branching.branches[0].headMid).toBe('u-interject-1')

    // 2. 收到运行取消退回事件：清空队列并回填草稿
    consumer.applyRunEvent({
      id: 'evt-ret-1',
      runId: 'run-1',
      type: 'run_interjection_queue_updated',
      payload: {
        runId: 'run-1',
        roleId: 'role-a',
        sessionId: 'chat-1',
        action: 'returned',
        revision: 4,
        items: [],
        returnedItems: [
          {
            id: 'inj-ret-1',
            message: '取消时退回的文本',
            attachments: [{ kind: 'image', name: 'ret.png', mime: 'image/png', dataUrl: SAMPLE_PNG }],
            createdAt: 20,
          },
        ],
        reason: 'cancelled',
      },
    })

    await new Promise((resolve) => setTimeout(resolve, 32))
    expect(readRunInterjectionQueue(state, 'run-1')).toEqual([])
    expect(state.draft.input).toBe('取消时退回的文本')
    expect(state.draft.images).toHaveLength(1)
    expect(state.draft.images[0].dataUrl).toBe(SAMPLE_PNG)
    expect(emitScope).toHaveBeenCalledWith(COMPOSER_REFRESH_SCOPE)
    expect(emitScope).toHaveBeenCalledWith(refreshScopes.session('role', 'role-a', 'chat-1'))

    consumer.stop()
  })
})

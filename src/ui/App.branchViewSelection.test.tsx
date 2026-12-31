// @vitest-environment happy-dom
//
// 会话分支视图切换与运行落点端到端行为契约（运行跟随 / 分叉续发 / 并发隔离 / 新建分支草稿）：
// 严格模拟真实 eucli-box 线格式（无 branching 字段、run_started 早于消息准备发出且带空消息 ID）。
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { refreshScopes } from '../domain/uiRefreshScope'
import {
  buildBranchHarness,
  clickTreeNodeByText,
  createDeferred,
  mountBranchApp,
  openBranchTree,
  settle,
  visibleMids,
} from '../testing/branchViewHarness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('AiChatApp 会话分支视图运行落点与分叉发送回归套件', () => {
  let mounted: ReturnType<typeof mountBranchApp> | null = null

  afterEach(() => {
    mounted?.unmount()
    mounted = null
  })

  function mount(controller: any) {
    mounted = mountBranchApp(controller)
    return mounted.host
  }

  it('场景 1：单轮会话重新回复（u1 -> a1），新回复 a1-new 到达后立即切到新回复', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '你好', parentMessageId: '', branchId: 'main', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '旧回复', parentMessageId: 'u1', branchId: 'main', createdAt: 2000 },
          ],
        },
      ],
      onNetRequest: async (req, { emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          emitRunEvent({
            type: 'run_started',
            runId: 'run-regen-1',
            payload: {
              id: 'run-regen-1',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: '',
              lastMessageId: '',
              status: 'running',
              stream: true,
            },
          })
          return {
            body: {
              id: 'run-regen-1',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'u1',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      let runPromise!: Promise<any>
      await act(async () => {
        runPromise = sc.controller.actions.regenerateAssistant('a1')
      })
      await settle()

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-regen-1',
          payload: {
            runId: 'run-regen-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a1-new',
            parentMessageId: 'u1',
            branchId: 'branch-a1-new',
            messageType: 'assistant',
            messageCreatedAt: 3000,
            contentDelta: '全新回复内容',
            stream: true,
            status: 'running',
            createdAt: 3000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1-new'])

      sc.serverSessions.get('chat-1').messages.push({
        id: 'a1-new',
        type: 'assistant',
        content: '全新回复内容',
        parentMessageId: 'u1',
        branchId: 'branch-a1-new',
        createdAt: 3000,
        updatedAt: 3100,
      })
      await act(async () => {
        sc.settleRunProbe('run-regen-1', {
          id: 'run-regen-1',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u1',
          lastMessageId: 'a1-new',
          status: 'completed',
        })
        await runPromise
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1-new'])
    } finally {
      sc.stop()
    }
  })

  it('场景 2：多轮会话中段重新回复（u1 -> a1 -> u2 -> a2 中重生成 a1），视图切到 u1 -> a1-new', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '第一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '第一答旧版', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '第二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '第二答', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req, { emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          emitRunEvent({
            type: 'run_started',
            runId: 'run-regen-mid',
            payload: {
              id: 'run-regen-mid',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'u1',
              status: 'running',
              stream: true,
            },
          })
          return {
            body: {
              id: 'run-regen-mid',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'u1',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      let runPromise!: Promise<any>
      await act(async () => {
        runPromise = sc.controller.actions.regenerateAssistant('a1')
      })
      await settle()

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-regen-mid',
          payload: {
            runId: 'run-regen-mid',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a1-v2',
            parentMessageId: 'u1',
            branchId: 'branch-a1-v2',
            messageType: 'assistant',
            messageCreatedAt: 5000,
            contentDelta: '第一答新版',
            stream: true,
            status: 'running',
            createdAt: 5000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1-v2'])

      sc.serverSessions.get('chat-1').messages.push({
        id: 'a1-v2',
        type: 'assistant',
        content: '第一答新版',
        parentMessageId: 'u1',
        branchId: 'branch-a1-v2',
        createdAt: 5000,
        updatedAt: 5100,
      })
      await act(async () => {
        sc.settleRunProbe('run-regen-mid', {
          id: 'run-regen-mid',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u1',
          lastMessageId: 'a1-v2',
          status: 'completed',
        })
        await runPromise
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1-v2'])
    } finally {
      sc.stop()
    }
  })

  it('场景 3：从中间节点 a1 分叉发消息，即使 run_started 先携空 ID 到达，也不弹回旧枝 a2 且跟到 u3 -> a3', async () => {
    const startGate = createDeferred<any>()
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '起点问题', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '分叉锚点A1', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '旧线二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '旧线二答', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req, { emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          emitRunEvent({
            type: 'run_started',
            runId: 'run-fork-1',
            payload: {
              id: 'run-fork-1',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: '',
              lastMessageId: '',
              status: 'running',
              stream: true,
            },
          })
          return startGate.promise
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      openBranchTree(container)
      await settle()
      clickTreeNodeByText(container, '分叉锚点A1')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      sc.controller.actions.setComposerInput('新分叉三问')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.sendFromMid('a1')
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      sc.serverSessions.get('chat-1').messages.push({
        id: 'u3',
        type: 'user',
        content: '新分叉三问',
        parentMessageId: 'a1',
        branchId: 'branch-u3',
        createdAt: 5000,
        updatedAt: 5000,
      })
      await act(async () => {
        startGate.resolve({
          body: {
            id: 'run-fork-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u3',
            lastMessageId: 'u3',
            status: 'running',
            stream: true,
            deliveryMode: 'started',
          },
        })
      })
      await settle()
      expect(sc.sentRunRequests[0].parentMessageId).toBe('a1')
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', '__ui_active_run_tail_pending:run-fork-1'])

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-fork-1',
          payload: {
            runId: 'run-fork-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a3',
            parentMessageId: 'u3',
            branchId: 'branch-u3',
            messageType: 'assistant',
            messageCreatedAt: 6000,
            contentDelta: '新分叉三答',
            stream: true,
            status: 'running',
            createdAt: 6000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      sc.serverSessions.get('chat-1').messages.push({
        id: 'a3',
        type: 'assistant',
        content: '新分叉三答',
        parentMessageId: 'u3',
        branchId: 'branch-u3',
        createdAt: 6000,
        updatedAt: 6100,
      })
      await act(async () => {
        sc.settleRunProbe('run-fork-1', {
          id: 'run-fork-1',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'a3',
          status: 'completed',
        })
        await sendPromise
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])
    } finally {
      sc.stop()
    }
  })

  it('场景 4：无 branching 线格式多分支会话在分支 2 末尾续发时，必须透传 parentMessageId=a3，绝不串挂回 main(a2)', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', branchId: 'main', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', branchId: 'main', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '枝1二问', parentMessageId: 'a1', branchId: 'main', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '枝1二答', parentMessageId: 'u2', branchId: 'main', createdAt: 4000 },
            { id: 'u3', type: 'user', content: '枝2二问', parentMessageId: 'a1', branchId: 'branch-u3', createdAt: 5000 },
            { id: 'a3', type: 'assistant', content: '枝2二答', parentMessageId: 'u3', branchId: 'branch-u3', createdAt: 6000 },
          ],
        },
      ],
      onNetRequest: async (req, { serverSessions }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          const parent = String(req.body.parentMessageId || '')
          const actualParent = parent || 'a2'
          serverSessions.get('chat-1').messages.push({
            id: 'u4',
            type: 'user',
            content: req.body.message,
            parentMessageId: actualParent,
            branchId: actualParent === 'a3' ? 'branch-u3' : 'main',
            createdAt: 7000,
            updatedAt: 7000,
          })
          return {
            body: {
              id: 'run-cont-1',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u4',
              lastMessageId: 'u4',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      sc.controller.actions.setComposerInput('沿分支2继续')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.sendFromMid('a3')
      })
      await settle()
      expect(sc.sentRunRequests[0].parentMessageId).toBe('a3')
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3', 'u4'])

      await act(async () => {
        sc.settleRunProbe('run-cont-1', {
          id: 'run-cont-1',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u4',
          lastMessageId: 'u4',
          status: 'completed',
        })
        await sendPromise
      })
    } finally {
      sc.stop()
    }
  })

  it('场景 5：运行中切去看别的分支，既不被拽回，也不会把运行中占位圈串显到空闲分支', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '枝1二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '枝1旧答A2', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req, { serverSessions, emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          serverSessions.get('chat-1').messages.push({
            id: 'u3',
            type: 'user',
            content: req.body.message,
            parentMessageId: 'a1',
            branchId: 'branch-u3',
            createdAt: 5000,
            updatedAt: 5000,
          })
          emitRunEvent({
            type: 'run_started',
            runId: 'run-b2',
            payload: {
              id: 'run-b2',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u3',
              lastMessageId: 'u3',
              status: 'running',
              stream: true,
            },
          })
          return {
            body: {
              id: 'run-b2',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u3',
              lastMessageId: 'u3',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      openBranchTree(container)
      await settle()

      sc.controller.actions.setComposerInput('分支2提问')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.sendFromMid('a1')
      })
      await settle()
      expect(visibleMids(container)).toContain('u3')

      clickTreeNodeByText(container, '枝1旧答A2')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-b2',
          payload: {
            runId: 'run-b2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a3',
            parentMessageId: 'u3',
            branchId: 'branch-u3',
            messageType: 'assistant',
            messageCreatedAt: 6000,
            contentDelta: '分支2输出中',
            stream: true,
            status: 'running',
            createdAt: 6000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      await act(async () => {
        sc.settleRunProbe('run-b2', {
          id: 'run-b2',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'a3',
          status: 'completed',
        })
        await sendPromise
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])
    } finally {
      sc.stop()
    }
  })

  it('场景 6：重新回复尚未产出新消息前用户主动切去别的节点，新回复到达后不再抢回视线', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答旧版', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '二问U2', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '二答A2', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req, { emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          emitRunEvent({
            type: 'run_started',
            runId: 'run-regen-handoff',
            payload: {
              id: 'run-regen-handoff',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'u1',
              status: 'running',
              stream: true,
            },
          })
          return {
            body: {
              id: 'run-regen-handoff',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'u1',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      openBranchTree(container)
      await settle()

      let runPromise!: Promise<any>
      await act(async () => {
        runPromise = sc.controller.actions.regenerateAssistant('a1')
      })
      await settle()

      clickTreeNodeByText(container, '二问U2')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2'])

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-regen-handoff',
          payload: {
            runId: 'run-regen-handoff',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a1-late',
            parentMessageId: 'u1',
            branchId: 'branch-a1-late',
            messageType: 'assistant',
            messageCreatedAt: 5000,
            contentDelta: '迟到的新回复',
            stream: true,
            status: 'running',
            createdAt: 5000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2'])

      await act(async () => {
        sc.settleRunProbe('run-regen-handoff', {
          id: 'run-regen-handoff',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u1',
          lastMessageId: 'a1-late',
          status: 'completed',
        })
        await runPromise
      })
    } finally {
      sc.stop()
    }
  })

  it('场景 7：重新回复极速失败（运行卡在渲染前已摘除），视图仍切到失败的新助手消息 a1-err', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '你好', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '旧回复', parentMessageId: 'u1', createdAt: 2000 },
          ],
        },
      ],
      onNetRequest: async (req, { serverSessions, emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          serverSessions.get('chat-1').messages.push({
            id: 'a1-err',
            type: 'assistant',
            content: '',
            parentMessageId: 'u1',
            branchId: 'branch-a1-err',
            createdAt: 3000,
            updatedAt: 3000,
            error: { code: 'provider.rate_limited', message: '429 Too Many Requests' },
          })
          emitRunEvent({
            type: 'run_failed',
            runId: 'run-fast-fail',
            payload: {
              id: 'run-fast-fail',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'a1-err',
              status: 'failed',
              reason: '429 Too Many Requests',
            },
          })
          return {
            body: {
              id: 'run-fast-fail',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u1',
              lastMessageId: 'a1-err',
              status: 'failed',
              reason: '429 Too Many Requests',
              stream: false,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      sc.settleRunProbe('run-fast-fail', {
        id: 'run-fast-fail',
        roleId: 'role-1',
        sessionId: 'chat-1',
        inputMessageId: 'u1',
        lastMessageId: 'a1-err',
        status: 'failed',
        reason: '429 Too Many Requests',
      })
      await act(async () => {
        await sc.controller.actions.regenerateAssistant('a1')
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1-err'])
    } finally {
      sc.stop()
    }
  })

  it('场景 14：同会话双分支并发运行时，另一分支的产出绝不抢走我新发起分支的落点', async () => {
    const startGate = createDeferred<any>()
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '分叉锚点A1', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '枝1二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '枝1运行中', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req) => {
        if (req.method === 'POST' && req.path === '/api/runs') return startGate.promise
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()

      act(() => {
        sc.emitRunEvent({
          type: 'run_started',
          runId: 'run-1',
          payload: {
            id: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u2',
            lastMessageId: 'a2',
            status: 'running',
            stream: true,
          },
        })
      })
      await settle()

      openBranchTree(container)
      await settle()
      clickTreeNodeByText(container, '分叉锚点A1')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      sc.controller.actions.setComposerInput('并发分支2提问')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.sendFromMid('a1')
      })
      await settle()

      await act(async () => {
        startGate.resolve({
          body: {
            id: 'run-2',
            roleId: 'role-1',
            sessionId: 'chat-1',
            inputMessageId: 'u3',
            lastMessageId: 'u3',
            status: 'running',
            stream: true,
            deliveryMode: 'started',
          },
        })
      })
      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-1',
          payload: {
            runId: 'run-1',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a2-2',
            parentMessageId: 'a2',
            branchId: 'main',
            messageType: 'assistant',
            messageCreatedAt: 5500,
            contentDelta: '分支1第二轮工具后回复',
            stream: true,
            status: 'running',
            createdAt: 5500,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).not.toContain('a2-2')

      sc.serverSessions.get('chat-1').messages.push(
        { id: 'a2-2', type: 'assistant', content: '分支1第二轮工具后回复', parentMessageId: 'a2', branchId: 'main', createdAt: 5500, updatedAt: 5500 },
        { id: 'u3', type: 'user', content: '并发分支2提问', parentMessageId: 'a1', branchId: 'branch-u3', createdAt: 5600, updatedAt: 5600 },
        { id: 'a3', type: 'assistant', content: '并发分支2答复', parentMessageId: 'u3', branchId: 'branch-u3', createdAt: 6000, updatedAt: 6000 },
      )
      act(() => {
        sc.applyServerSessionToClient('chat-1')
        sc.controller.emitScope(refreshScopes.session('role', 'role-1', 'chat-1'))
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      await act(async () => {
        sc.settleRunProbe('run-2', {
          id: 'run-2',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'a3',
          status: 'completed',
        })
        await sendPromise
      })
    } finally {
      sc.stop()
    }
  })

  it('场景 15：POST /api/runs 返回 u3 但会话尚未刷新完成时，绝不先跳旧枝 a2，等 u3 落入后再一次搬位跟到 a3', async () => {
    const reloadGate = createDeferred<void>()
    let reloadCount = 0
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '分叉锚点A1', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '旧枝二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '旧枝二答', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onReloadSession: async (_sessionId, applyDefault) => {
        reloadCount += 1
        if (reloadCount === 1) await reloadGate.promise
        return applyDefault()
      },
      onNetRequest: async (req, { emitRunEvent }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          emitRunEvent({
            type: 'run_started',
            runId: 'run-slow-reload',
            payload: {
              id: 'run-slow-reload',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: '',
              lastMessageId: '',
              status: 'running',
              stream: true,
            },
          })
          return {
            body: {
              id: 'run-slow-reload',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u3',
              lastMessageId: 'u3',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      openBranchTree(container)
      await settle()
      clickTreeNodeByText(container, '分叉锚点A1')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      sc.controller.actions.setComposerInput('慢刷分叉问题')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.sendFromMid('a1')
      })
      await settle()

      // POST /api/runs 已返回且写好 intent，但 reload 还没回来，u3 尚不在本地消息树里：
      // 绝不跳去旧枝 a2，且显示我发起运行的等待占位圈
      expect(visibleMids(container)).toEqual(['u1', 'a1', '__ui_active_run_tail_pending:run-slow-reload'])

      // 会话刷新放行并落入 u3
      sc.serverSessions.get('chat-1').messages.push({
        id: 'u3',
        type: 'user',
        content: '慢刷分叉问题',
        parentMessageId: 'a1',
        branchId: 'branch-u3',
        createdAt: 5000,
        updatedAt: 5000,
      })
      await act(async () => {
        reloadGate.resolve()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', '__ui_active_run_tail_pending:run-slow-reload'])

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-slow-reload',
          payload: {
            runId: 'run-slow-reload',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a3',
            parentMessageId: 'u3',
            branchId: 'branch-u3',
            messageType: 'assistant',
            messageCreatedAt: 6000,
            contentDelta: '慢刷分叉回复',
            stream: true,
            status: 'running',
            createdAt: 6000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      await act(async () => {
        sc.settleRunProbe('run-slow-reload', {
          id: 'run-slow-reload',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'a3',
          status: 'completed',
        })
        await sendPromise
      })
    } finally {
      sc.stop()
    }
  })

  it('场景 16：在第二轮助手消息 a2 右键「新建分支」建立 branchDraft 落到 a1 并交还旧运行，发送后跟到 u3 -> a3', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '旧二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '旧二答', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req, { serverSessions }) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          serverSessions.get('chat-1').messages.push({
            id: 'u3',
            type: 'user',
            content: req.body.message,
            parentMessageId: String(req.body.parentMessageId || ''),
            branchId: 'branch-u3',
            createdAt: 5000,
            updatedAt: 5000,
          })
          return {
            body: {
              id: 'run-draft-fork',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u3',
              lastMessageId: 'u3',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      // 右键第二轮助手消息 a2 打开菜单并点击「新建分支」→ 以其上一轮助手 a1 为分叉点建立草稿
      const rowA2 = container.querySelector('[data-mid="a2"]') as HTMLElement
      expect(rowA2).not.toBeNull()
      act(() => {
        rowA2.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
      })
      await settle()

      const forkMenuItem = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) =>
        el.textContent?.includes('新建分支'),
      ) as HTMLElement | undefined
      expect(forkMenuItem).toBeTruthy()
      await act(async () => {
        forkMenuItem!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      // 常规发送（不手动传 forkFromMid）自动消费 branchDraft.forkFromMid=a1
      sc.controller.actions.setComposerInput('草稿新枝消息')
      let sendPromise!: Promise<any>
      await act(async () => {
        sendPromise = sc.controller.actions.send()
      })
      await settle()
      expect(sc.sentRunRequests[0].parentMessageId).toBe('a1')
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3'])

      act(() => {
        sc.emitRunEvent({
          type: 'assistant_message_delta',
          runId: 'run-draft-fork',
          payload: {
            runId: 'run-draft-fork',
            roleId: 'role-1',
            sessionId: 'chat-1',
            messageId: 'a3',
            parentMessageId: 'u3',
            branchId: 'branch-u3',
            messageType: 'assistant',
            messageCreatedAt: 6000,
            contentDelta: '草稿新枝回复',
            stream: true,
            status: 'running',
            createdAt: 6000,
          },
        })
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      await act(async () => {
        sc.settleRunProbe('run-draft-fork', {
          id: 'run-draft-fork',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'a3',
          status: 'completed',
        })
        await sendPromise
      })
    } finally {
      sc.stop()
    }
  })
})

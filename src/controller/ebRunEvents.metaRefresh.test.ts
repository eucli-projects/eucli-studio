// @vitest-environment happy-dom
//
// 锁定「运行期元信息刷新不得被原地修改 + React.memo 吞掉」：
// 流式增量创建的消息起初没有模型、缓存率、上下文与耗时；
// 本轮模型结束后到达的非终态 assistant_message_update 带来这些元信息事实时，
// 必须替换该消息的对象引用并调度会话范围刷新，让 memo 化的 MessageRow 立即更新；
// 同结构重复到达则保持对象引用不变、不惊动列表与运行卡。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEbRunEventConsumer } from './ebRunEvents'
import { refreshScopes } from '../domain/uiRefreshScope'

const SESSION_SCOPE = refreshScopes.session('role', 'role-1', 'chat-1')

function createHarness() {
  const state: any = {
    data: {
      roles: [{ id: 'role-1', name: '角色 A' }],
      groups: [],
      workspaces: [],
      chatsByRole: {},
      chatsByGroup: {},
      chatsByWorkspace: {},
    },
    activeRunCards: [],
    settledRuns: {},
  }
  let listener: ((event: any) => void) | null = null
  const emitScope = vi.fn()
  const consumer = createEbRunEventConsumer({
    getState: () => state,
    emitScope,
    subscribeDirectEvents: (next) => {
      listener = next
      return () => {
        listener = null
      }
    },
  })
  consumer.start()
  const send = (type: string, payload: any) => {
    listener?.({ name: 'eucliBox.run.event', payload: { type, runId: String(payload?.runId || 'run-1'), payload } })
  }
  const messageById = (mid: string) => {
    const chat = state.data.chatsByRole['role-1']?.chats?.find((c: any) => c.id === 'chat-1')
    return chat?.messages?.find((m: any) => m.id === mid) || null
  }
  return { state, emitScope, send, messageById }
}

const flushFrames = async () => {
  await new Promise((resolve) => setTimeout(resolve, 32))
}

beforeEach(() => {
  vi.useRealTimers()
})

describe('运行期消息元信息到达时的引用替换与刷新', () => {
  it('非终态 assistant_message_update 补齐模型/缓存率/上下文/耗时时替换消息对象引用并刷新会话', async () => {
    const harness = createHarness()
    harness.send('run_started', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'u1',
      status: 'running',
    })
    harness.send('assistant_message_delta', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      messageId: 'm2',
      parentMessageId: 'u1',
      messageType: 'assistant',
      messageCreatedAt: 2,
      stream: true,
      contentDelta: '准备调用工具',
    })
    await flushFrames()

    const beforeRef = harness.messageById('m2')
    expect(beforeRef).not.toBeNull()
    expect(beforeRef.modelDurationMs).toBe(0)

    harness.emitScope.mockClear()
    harness.send('assistant_message_update', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      stream: true,
      status: 'running',
      message: {
        id: 'm2',
        type: 'assistant',
        role: 'assistant',
        content: '准备调用工具',
        parentMessageId: 'u1',
        createdAt: 2,
        updatedAt: 5,
        requestModel: { providerId: 'p1', providerName: '主供应商', modelId: 'gpt-6.3' },
        cacheRate: 0.996,
        contextTokens: 451000,
        firstTokenMs: 1200,
        modelDurationMs: 14200,
        parts: [{ id: 'p-text', type: 'text', text: '准备调用工具', durationMs: 600 }],
      },
    })
    await flushFrames()

    const afterRef = harness.messageById('m2')
    expect(afterRef).not.toBe(beforeRef)
    expect(afterRef.modelDurationMs).toBe(14200)
    expect(afterRef.firstTokenMs).toBe(1200)
    expect(afterRef.cacheRate).toBe(0.996)
    expect(afterRef.contextTokens).toBe(451000)
    expect(afterRef.requestModel).toEqual({ providerId: 'p1', providerName: '主供应商', modelId: 'gpt-6.3' })
    expect(harness.emitScope.mock.calls.map((c) => c[0])).toContain(SESSION_SCOPE)
  })
})

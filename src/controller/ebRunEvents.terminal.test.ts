// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createEbRunEventConsumer } from './ebRunEvents'
import { activeEbRunCardsForTarget } from '../domain/activeRunCards'
import { ASSISTANT_RUNNING_CONTENT, isAssistantGenerating } from '../domain/assistantRunState'
import { isRuntimeMessageInFlight } from '../domain/runtimeMessageMarker'

// 回归：真实事件链路上的终态收敛。
//
// 现场故障：AI 回复完成后停止按钮不消失、回复消失、只剩一直旋转的占位。
// 事件队列只按「顶层 type」判定终态，`assistant_message_update` 不属于终态事件，
// 背压下允许被丢弃。因此终态事件本身必须同时收敛 run 卡与该消息的生成标记，
// 不能依赖后续 update 事件。

function createHarness() {
  const state: any = {
    data: {
      roles: [{ id: 'role-1', name: '角色 A' }],
      workspaces: [],
      chatsByRole: {},
      chatsByWorkspace: {},
    },
    activeRunCards: [],
  }
  let listener: ((event: any) => void) | null = null
  const consumer = createEbRunEventConsumer({
    getState: () => state,
    emitScope: () => {},
    subscribeDirectEvents: (next) => {
      listener = next
      return () => {
        listener = null
      }
    },
  })
  consumer.start()
  const send = (type: string, payload: any) => {
    listener?.({ name: 'eucliBox.run.event', payload: { type, runId: payload?.runId || 'run-1', payload } })
  }
  return { state, consumer, send }
}

const flushFrames = async () => {
  await new Promise((resolve) => setTimeout(resolve, 32))
}

beforeEach(() => {
  vi.useRealTimers()
})

describe('事件链路的运行终态收敛', () => {
  it('终态事件同时摘卡并关闭消息生成标记（不依赖 update 事件）', async () => {
    const harness = createHarness()
    harness.send('run_started', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'u1',
      status: 'running',
      stream: true,
    })
    harness.send('assistant_message_delta', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      messageId: 'm2',
      parentMessageId: 'u1',
      messageType: 'assistant',
      messageCreatedAt: 2,
      contentDelta: '完整回复',
      stream: true,
    })
    await flushFrames()

    const chat = harness.state.data.chatsByRole['role-1'].chats[0]
    const message = chat.messages.find((m: any) => m.id === 'm2')
    expect(isAssistantGenerating(message)).toBe(true)
    expect(isRuntimeMessageInFlight(message)).toBe(true)
    expect(activeEbRunCardsForTarget(harness.state, 'role', 'role-1', 'chat-1')).toHaveLength(1)

    // 只有终态事件；没有后续 assistant_message_update。
    harness.send('run_completed', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'm2',
      status: 'completed',
    })
    await flushFrames()

    expect(activeEbRunCardsForTarget(harness.state, 'role', 'role-1', 'chat-1')).toHaveLength(0)
    expect(isAssistantGenerating(message)).toBe(false)
    expect(isRuntimeMessageInFlight(message)).toBe(false)
    expect(message.content).toBe('完整回复')
  })

  it('终态之后迟到的运行中事件不会复活卡片或消息', async () => {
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
      contentDelta: '完整回复',
    })
    harness.send('run_completed', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      lastMessageId: 'm2',
      status: 'completed',
    })
    await flushFrames()

    // 背压后重放 / 乱序到达的旧事件。
    harness.send('run_started', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      lastMessageId: 'm2',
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
      contentDelta: '迟到的片段',
    })
    await flushFrames()

    expect(activeEbRunCardsForTarget(harness.state, 'role', 'role-1', 'chat-1')).toHaveLength(0)
    const chat = harness.state.data.chatsByRole['role-1'].chats[0]
    const message = chat.messages.find((m: any) => m.id === 'm2')
    expect(isAssistantGenerating(message)).toBe(false)
    expect(message.content).not.toContain('迟到的片段')
  })

  it('占位文案不会成为最终正文', async () => {
    const harness = createHarness()
    harness.send('assistant_message_delta', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      messageId: 'm2',
      parentMessageId: 'u1',
      messageType: 'assistant',
      messageCreatedAt: 2,
    })
    harness.send('run_completed', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      lastMessageId: 'm2',
      status: 'completed',
    })
    await flushFrames()

    const chat = harness.state.data.chatsByRole['role-1'].chats[0]
    const message = chat.messages.find((m: any) => m.id === 'm2')
    expect(message.content).not.toBe(ASSISTANT_RUNNING_CONTENT)
    expect(isAssistantGenerating(message)).toBe(false)
  })

  it('同运行开启新一轮助手消息或异步工具返回时，先前仍在生成中的同运行助手消息立即收敛', async () => {
    const harness = createHarness()
    harness.send('run_started', {
      id: 'run-1',
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      inputMessageId: 'u1',
      lastMessageId: 'u1',
      status: 'running',
      stream: true,
    })
    harness.send('assistant_message_delta', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      messageId: 'a1',
      parentMessageId: 'u1',
      messageType: 'assistant',
      messageCreatedAt: 2,
      contentDelta: '第一轮内容',
      stream: true,
    })
    harness.send('assistant_message_delta', {
      runId: 'run-1',
      roleId: 'role-1',
      sessionId: 'chat-1',
      messageId: 'a2',
      parentMessageId: 'a1',
      messageType: 'assistant',
      messageCreatedAt: 4,
      contentDelta: '第二轮内容',
      stream: true,
    })
    await flushFrames()

    const chat = harness.state.data.chatsByRole['role-1'].chats[0]
    const a1 = chat.messages.find((m: any) => m.id === 'a1')
    const a2 = chat.messages.find((m: any) => m.id === 'a2')
    expect(isAssistantGenerating(a1)).toBe(false)
    expect(isAssistantGenerating(a2)).toBe(true)
  })

  it('旧内核重试广播误指回已完成历史助手消息时，不得重新把该历史消息点亮为生成中', async () => {
    const harness = createHarness()
    harness.state.data.chatsByRole['role-1'] = {
      activeChatId: 'chat-1',
      chatMetas: [{ id: 'chat-1', title: '会话', createdAt: 1, updatedAt: 2 }],
      chats: [
        {
          id: 'chat-1',
          title: '会话',
          createdAt: 1,
          updatedAt: 2,
          messages: [
            { id: 'u1', role: 'user', type: 'user', content: '你好', parentMid: '', branchId: 'main', createdAt: 1, updatedAt: 1 },
            { id: 'a-old', role: 'assistant', type: 'assistant', content: '上一轮已完成答复', parentMid: 'u1', branchId: 'main', createdAt: 2, updatedAt: 2 },
          ],
        },
      ],
    }

    harness.send('run_started', {
      id: 'run-2',
      runId: 'run-2',
      roleId: 'role-1',
      sessionId: 'chat-1',
      inputMessageId: 'a-old',
      lastMessageId: 'a-old',
      status: 'running',
      stream: true,
    })
    harness.send('assistant_message_update', {
      runId: 'run-2',
      roleId: 'role-1',
      sessionId: 'chat-1',
      status: 'running',
      stream: true,
      retry: {
        attempt: 1,
        maxAttempts: 3,
        delayMs: 3000,
        message: '模型请求失败，正在自动重试',
        failure: { code: 'provider.service_failed', message: '429' },
      },
      message: {
        id: 'a-old',
        type: 'assistant',
        content: '上一轮已完成答复',
        parentMessageId: 'u1',
        branchId: 'main',
        createdAt: 2,
        updatedAt: 2,
      },
      createdAt: 5,
    })
    await flushFrames()

    const chat = harness.state.data.chatsByRole['role-1'].chats[0]
    const oldAssistant = chat.messages.find((m: any) => m.id === 'a-old')
    expect(isAssistantGenerating(oldAssistant)).toBe(false)
  })
})

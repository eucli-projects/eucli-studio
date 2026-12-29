import { describe, expect, it } from 'vitest'
import { beginAssistantRun, finishAssistantRun, isAssistantGenerating } from './assistantRunState'
import { mergeChatFromStorage } from './chatStorageSync'
import { isRuntimeMessageInFlight, markRuntimeMessageInFlight } from './runtimeMessageMarker'

function assistant(id: string, content: string, updatedAt = 100) {
  return { id, role: 'assistant', type: 'assistant', content, branchId: 'main', parentMid: '', createdAt: updatedAt, updatedAt } as any
}

function chat(messages: any[], status = 'running') {
  return {
    id: 'chat-1',
    status,
    updatedAt: 100,
    branching: {
      schemaVersion: 1,
      activeBranchId: 'main',
      branches: [{ id: 'main', name: '主线', headMid: '', createdAt: 1, updatedAt: 100, forkFromMid: '' }],
    },
    messages,
  }
}

describe('运行期独占标记生命周期', () => {
  it('进入在途生成时立即建立标记，且不改变已呈现的正文', () => {
    const message = assistant('m1', '已显示的内容')

    beginAssistantRun(message, { generationId: 'run-1', stream: true, resetContent: false })

    expect(isRuntimeMessageInFlight(message)).toBe(true)
    expect(isAssistantGenerating(message)).toBe(true)
    expect(message.content).toBe('已显示的内容')
  })

  it('生成收敛为终态时立即清除标记', () => {
    const message = assistant('m1', '完整回复')
    beginAssistantRun(message, { generationId: 'run-1', stream: true, resetContent: false })

    finishAssistantRun(message, '完整回复', 'succeeded', 200)

    expect(isRuntimeMessageInFlight(message)).toBe(false)
    expect(isAssistantGenerating(message)).toBe(false)
    expect(message.content).toBe('完整回复')
  })

  it('后台快照已收口且包含对应消息时立即清除标记', () => {
    const local = assistant('m1', '在途片段', 200)
    beginAssistantRun(local, { generationId: 'run-1', stream: true, resetContent: false })

    mergeChatFromStorage(chat([assistant('m1', '后台正文', 900)], 'completed'), chat([local]))

    expect(isRuntimeMessageInFlight(local)).toBe(false)
  })

  it('后台仍在生成时不提前终结在途遮罩', () => {
    const local = assistant('m1', '在途片段', 200)
    beginAssistantRun(local, { generationId: 'run-1', stream: true, resetContent: false })

    mergeChatFromStorage(chat([assistant('m1', '后台旧占位', 100)], 'running'), chat([local]))

    expect(isRuntimeMessageInFlight(local)).toBe(true)
  })

  it('后台状态未知（窗口切片）时不以旧页终结在途遮罩', () => {
    const local = assistant('m1', '在途片段', 200)
    beginAssistantRun(local, { generationId: 'run-1', stream: true, resetContent: false })

    mergeChatFromStorage(chat([assistant('m1', '后台旧占位', 100)], ''), chat([local]))

    expect(isRuntimeMessageInFlight(local)).toBe(true)
  })

  it('后台快照未包含对应消息时保留标记', () => {
    const local = assistant('m2', '在途片段', 200)
    beginAssistantRun(local, { generationId: 'run-1', stream: true, resetContent: false })

    mergeChatFromStorage(chat([assistant('m1', '历史', 100)]), chat([local]))

    expect(isRuntimeMessageInFlight(local)).toBe(true)
  })

  it('标记写入不依赖异步时序：同一调用栈内即可读写', () => {
    const message = assistant('m1', '正文')

    expect(markRuntimeMessageInFlight(message)).toBe(true)
    expect(isRuntimeMessageInFlight(message)).toBe(true)
  })

  it('运行期广播的用户插话与异步工具返回：旧快照未含该消息时保留，新快照一旦确认即清除在途标记', () => {
    const interjection: any = {
      id: 'u-interject',
      role: 'user',
      type: 'user',
      content: '补充一条插话',
      branchId: 'main',
      parentMid: 'a1',
      createdAt: 200,
      updatedAt: 200,
    }
    const asyncResult: any = {
      id: 'async-1',
      role: 'assistant',
      type: 'async_tool_result',
      content: '后台结果',
      branchId: 'main',
      parentMid: 'a1',
      createdAt: 180,
      updatedAt: 180,
    }
    markRuntimeMessageInFlight(interjection)
    markRuntimeMessageInFlight(asyncResult)

    // 运行中拉到旧快照（不含这两条新消息）：必须保留且不消失。
    const staleMerged = mergeChatFromStorage(
      chat([assistant('a1', '上一轮', 100)], 'running'),
      chat([assistant('a1', '上一轮', 100), asyncResult, interjection], 'running'),
    )
    expect(staleMerged.messages.map((m: any) => m.id)).toEqual(['a1', 'async-1', 'u-interject'])
    expect(isRuntimeMessageInFlight(interjection)).toBe(true)
    expect(isRuntimeMessageInFlight(asyncResult)).toBe(true)

    // 紧接着运行中拉到已含这两条消息的新快照：立即确认清除在途标记（后续若被删不会复活）。
    const confirmedMerged = mergeChatFromStorage(
      chat([assistant('a1', '上一轮', 100), { ...asyncResult, runtimeOnly: undefined }, { ...interjection, runtimeOnly: undefined }], 'running'),
      staleMerged,
    )
    expect(confirmedMerged.messages.map((m: any) => m.id)).toEqual(['a1', 'async-1', 'u-interject'])
    expect(isRuntimeMessageInFlight(confirmedMerged.messages.find((m: any) => m.id === 'u-interject'))).toBe(false)
    expect(isRuntimeMessageInFlight(confirmedMerged.messages.find((m: any) => m.id === 'async-1'))).toBe(false)
  })
})

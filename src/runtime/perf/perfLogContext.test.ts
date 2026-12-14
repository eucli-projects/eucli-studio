import { beforeEach, describe, expect, it } from 'vitest'

import { resetSwitchSpanForTests } from '../../domain/switchSpan'
import { disableRenderProbe, enableRenderProbe, recordRender, resetRenderProbe } from '../../diagnostics/renderProbe'
import { createPerfLogContext } from './perfLogContext'

/** 一条会话：id 固定，消息条数可控。 */
function chatOf(messageCount: number) {
  return {
    id: 'chat-1',
    messages: Array.from({ length: messageCount }, (_unused, index) => ({ id: `m-${index}`, content: '正文' })),
  }
}

/** 正常形状：draft 与 data.ui 都指向 role-1 / chat-1。 */
function roleStateOf(messageCount: number) {
  return {
    data: {
      ui: { activeTargetKind: 'role', activeRoleId: 'role-1', activeGroupId: '', activeWorkspaceId: '' },
      chatsByRole: { 'role-1': { activeChatId: 'chat-1', chatMetas: [], chats: [chatOf(messageCount)] } },
    },
    draft: { activeTargetKind: 'role', activeRoleId: 'role-1', activeGroupId: '', activeWorkspaceId: '' },
  }
}

beforeEach(() => {
  // 这两个模块都持有模块级状态，用例之间必须回到干净起点，否则断言的是上一个用例的残留。
  resetRenderProbe()
  disableRenderProbe()
  resetSwitchSpanForTests()
})

describe('perfLogContext 会话身份', () => {
  it('正常形状下报出 kind / targetId / chatId / 消息条数', () => {
    const context = createPerfLogContext({ readState: () => roleStateOf(3) })
    expect(context.snapshot().session).toEqual({ kind: 'role', targetId: 'role-1', chatId: 'chat-1', messageCount: 3 })
  })

  it('工作区会话以 workspaceId::roleId 为 targetId', () => {
    const state = {
      data: {
        ui: { activeTargetKind: 'workspace', activeRoleId: 'role-a', activeWorkspaceId: 'ws-1' },
        chatsByWorkspace: {
          'ws-1::role-a': { activeChatId: 'chat-w', chatMetas: [], chats: [{ id: 'chat-w', messages: [{ id: 'm-0' }] }] },
        },
      },
      draft: { activeTargetKind: 'workspace', activeRoleId: 'role-a', activeWorkspaceId: 'ws-1' },
    }
    const context = createPerfLogContext({ readState: () => state })
    expect(context.snapshot().session).toEqual({
      kind: 'workspace',
      targetId: 'ws-1::role-a',
      chatId: 'chat-w',
      messageCount: 1,
    })
  })

  it('状态整个缺失时 session 为 null，不编一个默认会话', () => {
    for (const state of [undefined, null, {}, { data: null }, { data: { ui: null } }]) {
      const context = createPerfLogContext({ readState: () => state })
      expect(context.snapshot().session).toBeNull()
    }
  })

  it('选中字段是 null 时 session 为 null', () => {
    const state = {
      data: { ui: { activeTargetKind: null, activeRoleId: null }, chatsByRole: { 'role-1': { activeChatId: 'chat-1', chats: [chatOf(1)] } } },
      draft: { activeTargetKind: null, activeRoleId: null },
    }
    const context = createPerfLogContext({ readState: () => state })
    expect(context.snapshot().session).toBeNull()
  })

  it('activeChatId 指向尚未加载的会话时 session 为 null', () => {
    const state = roleStateOf(0)
    state.data.chatsByRole['role-1'].activeChatId = 'chat-not-loaded'
    const context = createPerfLogContext({ readState: () => state })
    expect(context.snapshot().session).toBeNull()
  })

  it('会话盒里没有选中 id 时 session 为 null', () => {
    const state = roleStateOf(2)
    state.data.chatsByRole['role-1'].activeChatId = ''
    const context = createPerfLogContext({ readState: () => state })
    expect(context.snapshot().session).toBeNull()
  })
})

describe('perfLogContext 环境字段', () => {
  it('没有 performance.memory 时 heapUsedMb 为 null', () => {
    // node 环境天然没有这个 Chromium 私有字段：拿不到就是 null，不是 0。
    expect((performance as { memory?: unknown }).memory).toBeUndefined()
    const context = createPerfLogContext({ readState: () => ({}) })
    expect(context.snapshot().heapUsedMb).toBeNull()
  })

  it('没有窗口时 dpr / hardwareConcurrency 取最小可用值，不是 0', () => {
    const context = createPerfLogContext({ readState: () => ({}) })
    const snapshot = context.snapshot()
    expect(snapshot.dpr).toBe(1)
    expect(snapshot.hardwareConcurrency).toBeGreaterThanOrEqual(1)
    expect(snapshot.visibility).toBe('visible')
  })

  it('renders 来自渲染探针的计数快照', () => {
    enableRenderProbe()
    recordRender('shell')
    recordRender('shell')
    recordRender('sidebar')
    const context = createPerfLogContext({ readState: () => ({}) })
    const { renders } = context.snapshot()
    expect(renders.shell).toBe(2)
    expect(renders.sidebar).toBe(1)
    expect(renders.composer).toBe(0)
  })

  it('没有进行中的切换时 switch 为 null', () => {
    const context = createPerfLogContext({ readState: () => ({}) })
    expect(context.snapshot().switch).toBeNull()
  })
})

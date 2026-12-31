import { describe, expect, it } from 'vitest'
import {
  EMPTY_SESSION_VIEW_STATE,
  reconcileSessionView,
  retreatSessionViewOnDelete,
  selectSessionViewNode,
  selectSessionViewSibling,
  type SessionViewReconcileInput,
} from './sessionViewSelection'
import type { RunFollowIntent } from './viewFollow'

type Msg = {
  id: string
  role: 'user' | 'assistant'
  parentMid: string
  createdAt: number
  meta?: { run?: { generationId?: string } }
}

function makeChat(id: string, messages: Msg[]) {
  return { id, messages }
}

function baseInput(overrides: Partial<SessionViewReconcileInput> = {}): SessionViewReconcileInput {
  return {
    chatId: 'c1',
    chat: makeChat('c1', [
      { id: 'u1', role: 'user', parentMid: '', createdAt: 1 },
      { id: 'a1', role: 'assistant', parentMid: 'u1', createdAt: 2 },
      { id: 'u2', role: 'user', parentMid: 'a1', createdAt: 3 },
      { id: 'a2', role: 'assistant', parentMid: 'u2', createdAt: 4 },
    ]),
    branchDraftKey: '',
    branchDraftForkMid: '',
    followIntent: null,
    activeSessionRunCards: [],
    ...overrides,
  }
}

describe('sessionViewSelection 会话分支视图状态机', () => {
  it('规则 2：首次进入与切换会话落到最晚消息，且一步收敛幂等、无变化不分配新状态', () => {
    const first = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput())
    expect(first.effectiveSelection).toEqual({ mid: 'a2', atEnd: true })
    expect(first.state.chatId).toBe('c1')

    const second = reconcileSessionView(first.state, baseInput())
    expect(second.state).toBe(first.state)

    // 切到另一会话（即使含同名节点 a1）必须重置并落到目标会话最晚消息
    const midSelected = selectSessionViewNode(first.state, baseInput().chat, 'a1', '')
    expect(midSelected.selection).toEqual({ mid: 'a1', atEnd: false })

    const chatB = makeChat('c2', [
      { id: 'u1', role: 'user', parentMid: '', createdAt: 1 },
      { id: 'a1', role: 'assistant', parentMid: 'u1', createdAt: 2 },
      { id: 'u9', role: 'user', parentMid: 'a1', createdAt: 9 },
    ])
    const switched = reconcileSessionView(midSelected, baseInput({ chatId: 'c2', chat: chatB }))
    expect(switched.effectiveSelection).toEqual({ mid: 'u9', atEnd: true })
    expect(switched.state.follow).toEqual({ placedRunId: '', handedOffRunId: '' })
  })

  it('规则 2 补全：空会话壳先进入、消息异步到达后立即锁定落点，不被后台旁枝劫持', () => {
    const emptyChat = makeChat('c1', [])
    const atEmpty = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput({ chat: emptyChat }))
    expect(atEmpty.effectiveSelection).toEqual({ mid: '', atEnd: false })

    const loadedChat = makeChat('c1', [
      { id: 'u1', role: 'user', parentMid: '', createdAt: 1 },
      { id: 'a1', role: 'assistant', parentMid: 'u1', createdAt: 2 },
      { id: 'u2', role: 'user', parentMid: 'a1', createdAt: 3 },
      { id: 'a2', role: 'assistant', parentMid: 'u2', createdAt: 4 },
      { id: 'u3', role: 'user', parentMid: 'a1', createdAt: 5 },
      { id: 'a3', role: 'assistant', parentMid: 'u3', createdAt: 6 },
    ])
    const pinned = reconcileSessionView(atEmpty.state, baseInput({ chat: loadedChat }))
    expect(pinned.effectiveSelection).toEqual({ mid: 'a3', atEnd: true })

    // 旁枝 a2 下面长出更新的 u4/a4，不得抢走已落定在 a3 的视线
    const grownOtherBranch = makeChat('c1', [
      ...loadedChat.messages,
      { id: 'u4', role: 'user', parentMid: 'a2', createdAt: 7 },
      { id: 'a4', role: 'assistant', parentMid: 'u4', createdAt: 8 },
    ])
    const afterBg = reconcileSessionView(pinned.state, baseInput({ chat: grownOtherBranch }))
    expect(afterBg.effectiveSelection).toEqual({ mid: 'a3', atEnd: true })
  })

  it('规则 3：分叉运行早到空 ID 卡不烧搬位，新节点就绪才搬一次，pendingOwnedRunId 同步撤除', () => {
    const init = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput())
    const atA1 = selectSessionViewNode(init.state, baseInput().chat, 'a1', '')
    const intent: RunFollowIntent = {
      runId: 'run-fork',
      targetKind: 'role',
      targetId: 'r1',
      sessionId: 'c1',
      previousMessageIds: new Set(['u1', 'a1', 'u2', 'a2']),
      anchorMid: 'a1',
      inputMessageId: 'u3',
      lastMessageId: '',
    }

    // 1. run_started 携带空 ID，u3 未到达：停在 a1，展示 pendingOwnedRunId
    const waiting = reconcileSessionView(
      atA1,
      baseInput({
        followIntent: intent,
        activeSessionRunCards: [{ runId: 'run-fork', inputMessageId: '', lastMessageId: '' }],
      }),
    )
    expect(waiting.effectiveSelection).toEqual({ mid: 'a1', atEnd: false })
    expect(waiting.state.follow.placedRunId).toBe('')
    expect(waiting.pendingOwnedRunId).toBe('run-fork')

    // 2. u3 落地：一次性搬位到 u3（atEnd=true），并立刻撤除 pendingOwnedRunId
    const withU3 = makeChat('c1', [
      ...baseInput().chat.messages,
      { id: 'u3', role: 'user', parentMid: 'a1', createdAt: 5 },
    ])
    const placed = reconcileSessionView(
      waiting.state,
      baseInput({
        chat: withU3,
        followIntent: intent,
        activeSessionRunCards: [{ runId: 'run-fork', inputMessageId: 'u3', lastMessageId: 'u3' }],
      }),
    )
    expect(placed.effectiveSelection).toEqual({ mid: 'u3', atEnd: true })
    expect(placed.state.follow.placedRunId).toBe('run-fork')
    expect(placed.pendingOwnedRunId).toBe('')

    // 3. a3 到达：不再二次搬位，由 atEnd 自然跟到 a3
    const withA3 = makeChat('c1', [
      ...withU3.messages,
      { id: 'a3', role: 'assistant', parentMid: 'u3', createdAt: 6 },
    ])
    const followed = reconcileSessionView(placed.state, baseInput({ chat: withA3, followIntent: intent }))
    expect(followed.effectiveSelection).toEqual({ mid: 'a3', atEnd: true })
    expect(followed.state).toBe(placed.state)
  })

  it('规则 1：新建分支草稿与切同级兄弟都立即交还运行跟随并撤除占位', () => {
    const init = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput())
    const intent: RunFollowIntent = {
      runId: 'run-1',
      targetKind: 'role',
      targetId: 'r1',
      sessionId: 'c1',
      previousMessageIds: new Set(['u1', 'a1', 'u2', 'a2']),
      anchorMid: 'u1',
      inputMessageId: 'u1',
      lastMessageId: 'u1',
    }
    const waiting = reconcileSessionView(init.state, baseInput({ followIntent: intent }))
    expect(waiting.pendingOwnedRunId).toBe('run-1')

    // 打开新建分支草稿到 a1：立即交还 run-1，落到 a1，撤除 pendingOwnedRunId
    const drafted = reconcileSessionView(
      waiting.state,
      baseInput({ followIntent: intent, branchDraftKey: 'draft-1', branchDraftForkMid: 'a1' }),
    )
    expect(drafted.effectiveSelection).toEqual({ mid: 'a1', atEnd: false })
    expect(drafted.state.follow.handedOffRunId).toBe('run-1')
    expect(drafted.pendingOwnedRunId).toBe('')

    // 随后 run-1 新产出 a1-new，绝不再抢回视线
    const withNew = makeChat('c1', [
      ...baseInput().chat.messages,
      { id: 'a1-new', role: 'assistant', parentMid: 'u1', createdAt: 5, meta: { run: { generationId: 'run-1' } } },
    ])
    const afterNew = reconcileSessionView(
      drafted.state,
      baseInput({ chat: withNew, followIntent: intent, branchDraftKey: 'draft-1', branchDraftForkMid: 'a1' }),
    )
    expect(afterNew.effectiveSelection).toEqual({ mid: 'a1', atEnd: false })

    // 切同级兄弟 a1-new：走 followFrom 并沿其分支到底
    const switched = selectSessionViewSibling(afterNew.state, withNew, 'a1-new', 'run-1')
    expect(switched.selection).toEqual({ mid: 'a1-new', atEnd: true })
  })

  it('规则 4：删除正在看的节点按剩余拓扑退回，删除无关分支纹丝不动', () => {
    const multiChat = makeChat('c1', [
      { id: 'u1', role: 'user', parentMid: '', createdAt: 1 },
      { id: 'a1', role: 'assistant', parentMid: 'u1', createdAt: 2 },
      { id: 'a1b', role: 'assistant', parentMid: 'u1', createdAt: 3 },
    ])
    const atA1b = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput({ chat: multiChat }))
    expect(atA1b.effectiveSelection).toEqual({ mid: 'a1b', atEnd: true })

    // 删除未看的兄弟 a1：不受影响
    const untouched = retreatSessionViewOnDelete(atA1b.state, multiChat, 'a1', 'single', '')
    expect(untouched.affected).toBe(false)
    expect(untouched.state).toBe(atA1b.state)

    // 删除正在看的 a1b：u1 下还有 a1，退回 u1 且 atEnd=false
    const retreatedMulti = retreatSessionViewOnDelete(atA1b.state, multiChat, 'a1b', 'single', '')
    expect(retreatedMulti.affected).toBe(true)
    expect(retreatedMulti.state.selection).toEqual({ mid: 'u1', atEnd: false })

    // 单线删除末尾 a2：u2 下再无子节点，退回 u2 且 atEnd=true
    const singleInit = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput())
    const retreatedSingle = retreatSessionViewOnDelete(singleInit.state, baseInput().chat, 'a2', 'single', '')
    expect(retreatedSingle.affected).toBe(true)
    expect(retreatedSingle.state.selection).toEqual({ mid: 'u2', atEnd: true })

    // 单条删除中间节点 u2（其子 a2 会重挂到 a1）：退回 a1 且 atEnd=false
    const atU2 = selectSessionViewNode(singleInit.state, baseInput().chat, 'u2', '')
    const retreatedReparent = retreatSessionViewOnDelete(atU2, baseInput().chat, 'u2', 'single', '')
    expect(retreatedReparent.affected).toBe(true)
    expect(retreatedReparent.state.selection).toEqual({ mid: 'a1', atEnd: false })

    // 删除子树包含当前深处焦点 a2：退回被删子树根 a1 的父节点 u1
    const retreatedSubtree = retreatSessionViewOnDelete(singleInit.state, baseInput().chat, 'a1', 'subtree', '')
    expect(retreatedSubtree.affected).toBe(true)
    expect(retreatedSubtree.state.selection).toEqual({ mid: 'u1', atEnd: true })
  })

  it('跨会话的 followIntent 绝不污染当前会话', () => {
    const init = reconcileSessionView(EMPTY_SESSION_VIEW_STATE, baseInput())
    const foreignIntent: RunFollowIntent = {
      runId: 'run-other-chat',
      targetKind: 'role',
      targetId: 'r1',
      sessionId: 'c-other',
      previousMessageIds: new Set(),
      anchorMid: '',
      inputMessageId: 'u1',
      lastMessageId: 'u1',
    }
    const res = reconcileSessionView(init.state, baseInput({ followIntent: foreignIntent }))
    expect(res.effectiveSelection).toEqual({ mid: 'a2', atEnd: true })
    expect(res.pendingOwnedRunId).toBe('')
    expect(res.state).toBe(init.state)
  })
})

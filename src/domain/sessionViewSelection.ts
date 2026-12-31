// 会话分支视图状态机：把四条位置规则收敛进唯一纯函数状态模型。
//
// 四条基本规则（唯一事实源，与 UI 渲染解耦）：
//   1. 点节点 / 切同级分支 / 新建分支草稿 → 落到目标节点并立即交还运行跟随；
//   2. 切会话 / 会话首次进入 → 落到目标会话最晚创建的一条（含空壳后异步到达消息）；
//   3. 我发起的运行被受理 → 仅在属于本次运行的新节点就绪时搬位一次，随后由 atEnd 自然跟随；
//   4. 删掉正在看的节点或子树 → 按删除后的剩余拓扑退回父节点（单线退回保持末尾，多枝退回停住）。
//
// 渲染期直接经 reconcileSessionView 派生，零 useEffect、零晚一帧闪烁、严格一步幂等。
import {
  EMPTY_SELECTION,
  followFrom,
  placeSelection,
  placeSelectionAfterRemoving,
  resolveSelection,
  selectionAtLatest,
  type ViewSelection,
} from './viewSelection'
import {
  handOffViewFollow,
  NO_VIEW_FOLLOW,
  planViewFollow,
  resolveRunFollowTarget,
  shouldShowOwnedRunCard,
  type RunFollowIntent,
  type ViewFollowState,
} from './viewFollow'

export type SessionViewState = {
  chatId: string
  selection: ViewSelection
  follow: ViewFollowState
  appliedBranchDraftKey: string
}

export const EMPTY_SESSION_VIEW_STATE: SessionViewState = {
  chatId: '',
  selection: EMPTY_SELECTION,
  follow: NO_VIEW_FOLLOW,
  appliedBranchDraftKey: '',
}

export type SessionViewReconcileInput = {
  chatId: string
  chat: any
  branchDraftKey: string
  branchDraftForkMid: string
  followIntent: RunFollowIntent | null
  activeSessionRunCards: readonly any[]
}

export type SessionViewReconcileResult = {
  state: SessionViewState
  effectiveSelection: ViewSelection
  pendingOwnedRunId: string
}

function text(value: unknown) {
  return String(value || '').trim()
}

function sameSelection(left: ViewSelection, right: ViewSelection): boolean {
  return left.mid === right.mid && left.atEnd === right.atEnd
}

function sameFollow(left: ViewFollowState, right: ViewFollowState): boolean {
  return left.placedRunId === right.placedRunId && left.handedOffRunId === right.handedOffRunId
}

function sameViewState(left: SessionViewState, right: SessionViewState): boolean {
  return (
    left.chatId === right.chatId &&
    left.appliedBranchDraftKey === right.appliedBranchDraftKey &&
    sameSelection(left.selection, right.selection) &&
    sameFollow(left.follow, right.follow)
  )
}

function matchingIntentForChat(intent: RunFollowIntent | null | undefined, chatId: string): RunFollowIntent | null {
  if (!intent || !text(intent.runId)) return null
  const intentSessionId = text(intent.sessionId)
  if (intentSessionId && chatId && intentSessionId !== chatId) return null
  return intent
}

// reconcileSessionView 是会话视图状态的唯一收敛函数。
// 严格一步幂等：对任意输入，reconcile(reconcile(s, i).state, i).state === reconcile(s, i).state。
export function reconcileSessionView(
  currentRaw: SessionViewState,
  input: SessionViewReconcileInput,
): SessionViewReconcileResult {
  const current = currentRaw && typeof currentRaw === 'object' ? currentRaw : EMPTY_SESSION_VIEW_STATE
  const chatId = text(input.chatId)
  const chat = input.chat
  const draftKey = text(input.branchDraftKey)
  const draftForkMid = text(input.branchDraftForkMid)

  let nextChatId = current.chatId
  let nextSelection = current.selection
  let nextFollow = current.follow
  let nextAppliedDraftKey = current.appliedBranchDraftKey

  // 规则 2：切会话或离开会话 → 清零旧会话状态并落到新会话最晚创建的消息。
  if (nextChatId !== chatId) {
    nextChatId = chatId
    nextSelection = chatId ? selectionAtLatest(chat) : EMPTY_SELECTION
    nextFollow = NO_VIEW_FOLLOW
    nextAppliedDraftKey = ''
  }

  // 规则 2 补全：空会话壳先进入、消息稍后异步到达时，首次落定到最晚消息，
  // 绝不长期停留在 EMPTY_SELECTION 导致后续被无关后台分支劫持。
  if (chatId && !text(nextSelection.mid)) {
    const pinned = selectionAtLatest(chat)
    if (pinned.mid) nextSelection = pinned
  }

  // 规则 1（新建分支草稿）：显式打开分支草稿时落到分叉点并交还运行跟随。
  const intent = matchingIntentForChat(input.followIntent, chatId)
  if (chatId && draftKey && draftKey !== nextAppliedDraftKey && draftForkMid) {
    const placedDraft = placeSelection(chat, draftForkMid)
    if (placedDraft.mid) {
      nextFollow = handOffViewFollow(nextFollow, intent?.runId || '')
      nextSelection = placedDraft
      nextAppliedDraftKey = draftKey
    }
  } else if (!draftKey && nextAppliedDraftKey) {
    nextAppliedDraftKey = ''
  }

  // 规则 3（我发起的运行被受理）：仅在属于本次运行的新节点就绪时搬位一次。
  if (chatId && intent) {
    const cards = Array.isArray(input.activeSessionRunCards) ? input.activeSessionRunCards : []
    const liveCard = cards.find((item: any) => text(item?.runId) === text(intent.runId)) || null
    const targetMid = resolveRunFollowTarget(chat, intent, liveCard)
    const plan = planViewFollow(nextFollow, { runId: intent.runId, focusMid: targetMid })
    if (plan.place) {
      nextFollow = plan.state
      nextSelection = followFrom(plan.place)
    }
  }

  const candidate: SessionViewState = {
    chatId: nextChatId,
    selection: nextSelection,
    follow: nextFollow,
    appliedBranchDraftKey: nextAppliedDraftKey,
  }
  const state = sameViewState(current, candidate) ? current : candidate
  const effectiveSelection = chatId ? resolveSelection(chat, state.selection) : EMPTY_SELECTION
  const pendingOwnedRunId =
    chatId && intent && shouldShowOwnedRunCard(state.follow, intent, chatId) ? text(intent.runId) : ''

  return { state, effectiveSelection, pendingOwnedRunId }
}

// 规则 1：在分支树点击任意节点（叶子继续跟随，中间节点停住）并交还运行跟随。
export function selectSessionViewNode(
  current: SessionViewState,
  chat: any,
  midRaw: unknown,
  activeFollowRunId: unknown,
): SessionViewState {
  const placed = placeSelection(chat, midRaw)
  if (!placed.mid) return current
  const nextFollow = handOffViewFollow(current.follow, activeFollowRunId)
  const candidate: SessionViewState = {
    ...current,
    selection: placed,
    follow: nextFollow,
  }
  return sameViewState(current, candidate) ? current : candidate
}

// 规则 1：点击助手消息行的「上一个 / 下一个分支」按钮，切到目标兄弟并沿其分支走到底。
export function selectSessionViewSibling(
  current: SessionViewState,
  chat: any,
  siblingMidRaw: unknown,
  activeFollowRunId: unknown,
): SessionViewState {
  const mid = text(siblingMidRaw)
  if (!mid || !placeSelection(chat, mid).mid) return current
  const nextFollow = handOffViewFollow(current.follow, activeFollowRunId)
  const candidate: SessionViewState = {
    ...current,
    selection: followFrom(mid),
    follow: nextFollow,
  }
  return sameViewState(current, candidate) ? current : candidate
}

// 规则 4：删除正在看的节点或子树时退回父节点（按删除后剩余拓扑决定 atEnd），并交还运行跟随。
export function retreatSessionViewOnDelete(
  current: SessionViewState,
  chat: any,
  removingMidRaw: unknown,
  scope: 'single' | 'subtree',
  activeFollowRunId: unknown,
): { state: SessionViewState; affected: boolean } {
  const effective = resolveSelection(chat, current.selection)
  const retreat = placeSelectionAfterRemoving(chat, removingMidRaw, scope, effective.mid)
  if (!retreat.affected) return { state: current, affected: false }
  const nextFollow = handOffViewFollow(current.follow, activeFollowRunId)
  const candidate: SessionViewState = {
    ...current,
    selection: retreat.selection,
    follow: nextFollow,
  }
  return { state: sameViewState(current, candidate) ? current : candidate, affected: true }
}

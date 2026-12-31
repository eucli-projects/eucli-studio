import { assistantRunGenerationId } from './assistantRunState'

// 运行受理后的视线落点：一次运行只搬一次，用户一旦自己动过视线就彻底交还。
//
// 这里守着「事实」与「动作」的分界：
//   受理是一次动作 → 允许写位置，写一次
//   产出推进是事实  → 绝不写位置，跟随由 viewSelection 的 atEnd 承担
//   用户导航是动作  → 优先级最高，本次运行的落点直接作废
//
// 少了这条分界，回复开始产出的那一帧会把用户刚点开的历史节点顶掉。

export type ViewFollowState = {
  // 已经搬过落点的那次运行。同一次运行不再搬第二次。
  placedRunId: string
  // 用户已显式接管视线的那次运行。它的落点不再搬。
  handedOffRunId: string
}

// RunFollowIntent 是「由我发起并已被内核受理的运行」的完整跟随凭证。
//
// 为什么不能只记一个 runId 字符串：
//   1. run_started 事件常早于消息准备到达且携带空 inputMessageId/lastMessageId；
//   2. 重新回复 / 从已有用户消息继续回复时，inputMessageId 是旧消息而非新节点，
//      必须结合 previousMessageIds 排除旧枝，等待本次运行真正长出的新节点；
//   3. 极速完成 / 极速失败时运行卡可能在界面渲染前已摘除，凭证自身携带
//      sessionId / anchorMid / lastMessageId 才能保证终态新节点依然落位。
export type RunFollowIntent = {
  runId: string
  targetKind: 'role' | 'workspace'
  targetId: string
  sessionId: string
  previousMessageIds: ReadonlySet<string>
  anchorMid: string
  inputMessageId: string
  lastMessageId: string
}

export const NO_VIEW_FOLLOW: ViewFollowState = { placedRunId: '', handedOffRunId: '' }

function text(value: unknown) {
  return String(value || '').trim()
}

function messageOrder(left: any, right: any) {
  const lc = Number(left?.createdAt || 0)
  const rc = Number(right?.createdAt || 0)
  if (lc !== rc) return lc - rc
  const lu = Number(left?.updatedAt || 0)
  const ru = Number(right?.updatedAt || 0)
  if (lu !== ru) return lu - ru
  return text(left?.id).localeCompare(text(right?.id))
}

function indexChatMessages(chat: any) {
  const byId = new Map<string, any>()
  const children = new Map<string, string[]>()
  const messages = Array.isArray(chat?.messages) ? chat.messages : []
  for (const message of messages) {
    const id = text(message?.id)
    if (!id || byId.has(id)) continue
    byId.set(id, message)
  }
  for (const [id, message] of byId.entries()) {
    const parentMid = text((message as any)?.parentMid)
    if (!parentMid || !byId.has(parentMid)) continue
    const list = children.get(parentMid) || []
    list.push(id)
    children.set(parentMid, list)
  }
  return { byId, children }
}

function isDescendantOrSelf(byId: ReadonlyMap<string, any>, midRaw: string, ancestorRaw: string): boolean {
  const mid = text(midRaw)
  const ancestor = text(ancestorRaw)
  if (!mid) return false
  if (!ancestor) return true
  let current = mid
  const seen = new Set<string>()
  let guard = 0
  while (current && !seen.has(current) && guard < 6000) {
    guard += 1
    if (current === ancestor) return true
    seen.add(current)
    current = text((byId.get(current) as any)?.parentMid)
  }
  return false
}

// handOffViewFollow 是「用户自己动了视线」的唯一入口。
//
// runId 为空时回落到已经搬过的那次运行：用户点的这一刻，正是它的落点需要作废。
export function handOffViewFollow(state: ViewFollowState, runIdRaw: unknown): ViewFollowState {
  const current = state && typeof state === 'object' ? state : NO_VIEW_FOLLOW
  const runId = text(runIdRaw) || text(current.placedRunId)
  if (!runId || runId === text(current.handedOffRunId)) return current
  return { placedRunId: text(current.placedRunId), handedOffRunId: runId }
}

// planViewFollow 回答一件事：这次运行的落点现在要不要搬，搬到哪。
//
// 返回 place 为空串表示不动。state 只在决定搬的那一刻前推，其余情况原样返回。
export function planViewFollow(
  state: ViewFollowState,
  input: { runId?: unknown; focusMid?: unknown },
): { place: string; state: ViewFollowState } {
  const current = state && typeof state === 'object' ? state : NO_VIEW_FOLLOW
  const runId = text(input?.runId)
  const focusMid = text(input?.focusMid)
  if (!runId || !focusMid) return { place: '', state: current }
  if (text(current.handedOffRunId) === runId) return { place: '', state: current }
  if (text(current.placedRunId) === runId) return { place: '', state: current }
  return { place: focusMid, state: { placedRunId: runId, handedOffRunId: text(current.handedOffRunId) } }
}

// shouldShowOwnedRunCard 决定是否把「我发起但新节点尚未落位」的运行卡挂在当前视窗尾部做等待占位。
//
// 一旦本次运行已经落位（placedRunId === runId），它自然由路径过滤 activeVisibleRunCards 呈现，
// 切到别的分支时绝不再串显；一旦用户显式接管视线（handedOffRunId === runId），占位立即撤除。
export function shouldShowOwnedRunCard(
  state: ViewFollowState,
  intent: RunFollowIntent | null | undefined,
  sessionIdRaw: unknown,
): boolean {
  if (!intent) return false
  const runId = text(intent.runId)
  const sessionId = text(sessionIdRaw)
  if (!runId) return false
  if (intent.sessionId && sessionId && text(intent.sessionId) !== sessionId) return false
  const current = state && typeof state === 'object' ? state : NO_VIEW_FOLLOW
  if (text(current.placedRunId) === runId) return false
  if (text(current.handedOffRunId) === runId) return false
  return true
}

// resolveRunFollowTarget 回答「我发起的这次运行，现在有没有已经就绪且确定属于本次运行的落点」。
//
// 核心约束：
//   - 绝不把运行前已存在的旧分支节点误当成本次运行的落点（防止烧掉一次性搬位机会）；
//   - 并发双分支运行时，绝不把另一运行在相邻分支产出的新消息误认为本次运行落点；
//   - 唯一允许落到旧节点的情形：从尚无任何子节点的悬空用户消息继续回复，它本身就是末尾叶子。
export function resolveRunFollowTarget(
  chat: any,
  intent: RunFollowIntent | null | undefined,
  liveCard?: { runId?: unknown; inputMessageId?: unknown; lastMessageId?: unknown } | null,
): string {
  if (!chat || !intent) return ''
  const runId = text(intent.runId)
  if (!runId) return ''
  const chatId = text(chat?.id)
  const intentSessionId = text(intent.sessionId)
  if (intentSessionId && chatId && intentSessionId !== chatId) return ''

  const { byId, children } = indexChatMessages(chat)
  if (!byId.size) return ''

  const prev = intent.previousMessageIds instanceof Set ? intent.previousMessageIds : new Set<string>()
  const isNew = (mid: string) => !!mid && byId.has(mid) && !prev.has(mid)

  const cardMatches = !!liveCard && text(liveCard.runId) === runId
  const inputMid = text(intent.inputMessageId) || (cardMatches ? text(liveCard?.inputMessageId) : '')
  const isNewInputRun = !!inputMid && !prev.has(inputMid)
  const strictAnchor = isNewInputRun ? inputMid : inputMid || text(intent.anchorMid)

  // 1. 新发消息 / 分叉发送的新用户输入节点本身已入会话：直接落到它，由 atEnd 顺着后续回复一路往下走。
  if (isNewInputRun && byId.has(inputMid)) return inputMid

  // 2. 本次运行卡或受理/终态凭证给出的明确产出节点（非旧节点，且归属本次运行子树）。
  const explicitOutputs = [
    cardMatches ? text(liveCard?.lastMessageId) : '',
    text(intent.lastMessageId),
  ].filter(Boolean)
  for (const outputMid of explicitOutputs) {
    if (!isNew(outputMid)) continue
    if (!isNewInputRun && strictAnchor && !isDescendantOrSelf(byId, outputMid, strictAnchor)) continue
    if (isNewInputRun && byId.has(inputMid) && !isDescendantOrSelf(byId, outputMid, inputMid)) continue
    return outputMid
  }

  // 3. 流式事件已标注 generationId === runId 的新助手消息（并发双运行下身份唯一无歧义）。
  let ownedCandidate: any = null
  for (const [id, message] of byId.entries()) {
    if (!isNew(id)) continue
    if (assistantRunGenerationId(message) !== runId) continue
    if (strictAnchor && byId.has(strictAnchor) && !isDescendantOrSelf(byId, id, strictAnchor)) continue
    if (!ownedCandidate || messageOrder(message, ownedCandidate) > 0) ownedCandidate = message
  }
  if (ownedCandidate) return text(ownedCandidate.id)

  // 4. 终态刷新 / 极速失败（无活动运行卡、无 generationId）时，按严格父子边界兜底找本次新节点：
  //    - 从已有消息继续（重新回复 / 回复用户消息）：只接受 strictAnchor 的直接新子节点，
  //      绝不误捡其它并行分支更深处长出的节点；
  //    - 全新空会话（prev 为空且无锚点）：取最早/最新新消息均可，这里取最新。
  if (!isNewInputRun && strictAnchor && byId.has(strictAnchor)) {
    let directChild: any = null
    for (const childId of children.get(strictAnchor) || []) {
      if (!isNew(childId)) continue
      const message = byId.get(childId)
      if (!directChild || messageOrder(message, directChild) > 0) directChild = message
    }
    if (directChild) return text(directChild.id)

    // 5. 悬空叶子用户消息继续回复（尚无任何子节点）：用户消息本身即可安全落位并等待首条子回复。
    if (inputMid && inputMid === strictAnchor && (children.get(inputMid) || []).length === 0) {
      return inputMid
    }
    return ''
  }

  if (!strictAnchor && prev.size === 0) {
    let latest: any = null
    for (const [id, message] of byId.entries()) {
      if (!isNew(id)) continue
      if (!latest || messageOrder(message, latest) > 0) latest = message
    }
    return latest ? text(latest.id) : ''
  }

  return ''
}

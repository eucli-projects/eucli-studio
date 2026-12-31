import * as React from 'react'
import { filterEbRoleRunCardsOnMessagePath } from '../../domain/activeRunCards'
import { ASSISTANT_RUNNING_CONTENT, isAssistantGenerating } from '../../domain/assistantRunState'
import { activeRunCardForAssistantMessage, isStaleAssistantPlaceholder, messageVisibleText, resolveActiveRunTailAnchorMs, shouldShowActiveRunTailPending } from '../../domain/chatMessageDisplay'
import { latestCacheRate, latestContextTokens } from '../../domain/message'
import { formatContextTokens } from '../../domain/messageMetaLine'
import { formatCacheRate } from '../../domain/cacheRate'

const EMPTY_ASYNC_TOOL_TASKS: any[] = []

function sameItemArray<T>(prev: T[], next: T[]): boolean {
  if (prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return false
  }
  return true
}

export function useChatMessageView(deps: {
  renderChat: any
  renderChatId: string
  chatAllMessagesRaw: any[]
  prevAiMidByAssistantId: Map<string, string>
  activeBranchIdUi: string
  viewFocusMid: string
  activeSessionRunCards: any[]
  activeSessionRunCardsKey: string
  activeChatRunCards: any[]
  // 仅当我发起的这次运行尚未落位且用户未切走时非空：用于在新节点落地前短暂显示等待占位圈。
  pendingOwnedRunId: string
  activeChat: any
}) {
  const {
    renderChat,
    renderChatId,
    chatAllMessagesRaw,
    prevAiMidByAssistantId,
    activeBranchIdUi,
    viewFocusMid,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    activeChatRunCards,
    pendingOwnedRunId,
    activeChat,
  } = deps

  const prevAllMessagesRef = React.useRef<any[]>([])
  const allMessages: any[] = React.useMemo(() => {
    const chat: any = renderChat
    const msgs = chatAllMessagesRaw
    if (!chat || !Array.isArray(msgs) || msgs.length === 0) {
      prevAllMessagesRef.current = EMPTY_ASYNC_TOOL_TASKS
      return EMPTY_ASYNC_TOOL_TASKS
    }

    // 显示的就是位置解析出来的那个节点：不再接受第二个来源。
    // 没有位置就没有可显示的内容，绝不拿“数组最后一条”或“整份消息”顶上。
    const headMid = String(viewFocusMid || '').trim()
    if (!headMid) {
      prevAllMessagesRef.current = EMPTY_ASYNC_TOOL_TASKS
      return EMPTY_ASYNC_TOOL_TASKS
    }

    const byId = new Map<string, any>()
    for (const m of msgs) {
      const id = String(m?.id || '').trim()
      if (!id || byId.has(id)) continue
      byId.set(id, m)
    }

    const out: any[] = []
    const seen = new Set<string>()
    let cur = headMid
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      const m = byId.get(cur) || null
      if (!m) break
      out.push(m)
      cur = String((m as any)?.parentMid || '').trim()
    }

    out.reverse()
    if (sameItemArray(prevAllMessagesRef.current, out)) return prevAllMessagesRef.current
    prevAllMessagesRef.current = out
    return out
  }, [renderChatId, activeBranchIdUi, viewFocusMid, chatAllMessagesRaw, chatAllMessagesRaw.length])
  const activeVisibleMessageIds = React.useMemo(() => new Set(allMessages.map((message: any) => String(message?.id || '').trim()).filter(Boolean)), [allMessages])
  const activeVisibleHeadMid = allMessages.length ? String(allMessages[allMessages.length - 1]?.id || '').trim() : ''
  const activeVisibleRunCards = React.useMemo(
    () => filterEbRoleRunCardsOnMessagePath(activeSessionRunCards, activeVisibleMessageIds, activeVisibleHeadMid),
    [activeSessionRunCardsKey, activeVisibleMessageIds, activeVisibleHeadMid],
  )
  // 等待占位圈只在「我刚发起的运行还没产出可落位节点、且我尚未主动切去别的分支」时挂载；
  // 一旦该运行落位到其分支或用户主动导航接管视线，就完全回归按当前可见路径筛选，绝不串显到空闲分支。
  const ownedRunCard = React.useMemo(() => {
    const runId = String(pendingOwnedRunId || '').trim()
    if (!runId) return null
    return activeSessionRunCards.find((card: any) => String(card?.runId || '').trim() === runId) || null
  }, [activeSessionRunCardsKey, pendingOwnedRunId])
  const runCardsForView = React.useMemo(() => {
    if (!ownedRunCard) return activeVisibleRunCards
    if (activeVisibleRunCards.some((card: any) => String(card?.runId || '').trim() === String(ownedRunCard.runId || '').trim())) return activeVisibleRunCards
    return [...activeVisibleRunCards, ownedRunCard]
  }, [activeSessionRunCardsKey, activeVisibleRunCards, ownedRunCard])
  const latestActiveVisibleRunCard = runCardsForView.length ? runCardsForView[runCardsForView.length - 1] : null
  const activeStopRunCard = activeChatRunCards.length ? activeChatRunCards[activeChatRunCards.length - 1] : null
  const activeStopRunId = String(activeStopRunCard?.runId || latestActiveVisibleRunCard?.runId || '').trim()
  const activeRunCardForMessage = (message: any) => {
    return activeRunCardForAssistantMessage(runCardsForView, message)
  }

  const prevSiblingsMapRef = React.useRef<Map<string, any[]>>(new Map())
  const assistantSiblingsByPrevAiMid = React.useMemo(() => {
    const prevMap = prevSiblingsMapRef.current
    const map = new Map<string, any[]>()
    for (const m of chatAllMessagesRaw) {
      if (!m || m.role !== 'assistant') continue
      const mid = String(m?.id || '').trim()
      if (!mid) continue
      const prevAiMid = String(prevAiMidByAssistantId.get(mid) || '').trim()
      if (!prevAiMid) continue
      const list = map.get(prevAiMid) || []
      list.push(m)
      map.set(prevAiMid, list)
    }
    let allBucketsSame = map.size === prevMap.size
    for (const [k, list] of map.entries()) {
      list.sort((a: any, b: any) => {
        const da = Number(a?.createdAt || 0)
        const db = Number(b?.createdAt || 0)
        if (da !== db) return da - db
        return String(a?.id || '').localeCompare(String(b?.id || ''))
      })
      // 保留未变化分支的数组引用：尾部追加新消息或流式推进时，历史助手行不得因为新数组而击穿 memo。
      const prevList = prevMap.get(k)
      if (prevList && sameItemArray(prevList, list)) {
        map.set(k, prevList)
      } else {
        allBucketsSame = false
        map.set(k, list)
      }
    }
    if (allBucketsSame) return prevMap
    prevSiblingsMapRef.current = map
    return map
  }, [chatAllMessagesRaw, chatAllMessagesRaw.length, prevAiMidByAssistantId])
  const msgIndexById = React.useMemo(() => {
    const m = new Map<string, number>()
    for (let i = 0; i < allMessages.length; i++) {
      const id = String(allMessages[i]?.id || '')
      if (!id) continue
      if (!m.has(id)) m.set(id, i)
    }
    return m
  }, [allMessages])
  const prevRenderMessagesRef = React.useRef<any[]>([])
  const renderMessages = React.useMemo(() => {
    const out: any[] = []
    for (const m of allMessages) {
      if (!m) continue
      const hasActiveRun = !!activeRunCardForMessage(m) && isAssistantGenerating(m)
      if (isStaleAssistantPlaceholder(m, hasActiveRun)) continue
      out.push(m)
    }
    if (sameItemArray(prevRenderMessagesRef.current, out)) return prevRenderMessagesRef.current
    prevRenderMessagesRef.current = out
    return out
  }, [allMessages, activeSessionRunCardsKey, runCardsForView])
  const showActiveRunTailPending = shouldShowActiveRunTailPending(latestActiveVisibleRunCard, renderMessages, activeRunCardForMessage)
  // 尾部占位的首字秒表锚点跟随本轮：工具结果落定即重新起算，不继承整轮运行的时长。
  const activeRunTailAnchorMs = React.useMemo(
    () => resolveActiveRunTailAnchorMs(renderMessages, latestActiveVisibleRunCard),
    [renderMessages, latestActiveVisibleRunCard],
  )
  const activeRunTailPendingMessage = React.useMemo(() => {
    if (!showActiveRunTailPending || !latestActiveVisibleRunCard) return null
    const runId = String(latestActiveVisibleRunCard?.runId || '').trim()
    if (!runId) return null
    const t = activeRunTailAnchorMs > 0 ? activeRunTailAnchorMs : Date.now()
    return {
      id: `__ui_active_run_tail_pending:${runId}`,
      role: 'assistant',
      content: ASSISTANT_RUNNING_CONTENT,
      pending: true,
      streaming: !!latestActiveVisibleRunCard?.stream,
      createdAt: isFinite(t) && t > 0 ? t : Date.now(),
      displayOnlyPendingRunTail: true,
      assistantRun: {
        generationId: runId,
        status: 'running',
        mode: 'new',
        stream: !!latestActiveVisibleRunCard?.stream,
        startedAt: isFinite(t) && t > 0 ? t : Date.now(),
        updatedAt: Number(latestActiveVisibleRunCard?.updatedAt || t || Date.now()),
      },
    }
  }, [showActiveRunTailPending, latestActiveVisibleRunCard, activeRunTailAnchorMs])
  // 输入框旁的上下文规模与缓存率都取当前分支最后一条带真值的消息：
  // 与消息行同一个字段，两处数字必然一致。
  const activeContextTokenUsageText = React.useMemo(() => formatContextTokens(latestContextTokens(renderMessages)), [renderMessages])
  const activeContextTokenUsageShortText = activeContextTokenUsageText
  const activeCacheRateText = React.useMemo(() => formatCacheRate(latestCacheRate(renderMessages)), [renderMessages])
  const activeAsyncToolTasks = React.useMemo(
    () => (Array.isArray((activeChat as any)?.asyncToolTasks) ? (activeChat as any).asyncToolTasks : EMPTY_ASYNC_TOOL_TASKS),
    [(activeChat as any)?.asyncToolTasks],
  )
  const activeAsyncToolTaskRunningCount = activeAsyncToolTasks.filter((task: any) => String(task?.status || '').trim() === 'running').length

  const lastMsg = renderMessages.length ? renderMessages[renderMessages.length - 1] : null
  const lastMsgId = String(lastMsg?.id || '')
  const lastMsgText = messageVisibleText(lastMsg)
  // 只扫描当前仍在生成的消息（通常 0~1 条）：当工具调用刚落进 parts 或进入待确认态时，
  // 通知 ChatMessageList 重算工作过程分组，而不破坏任何历史消息的数组/对象引用。
  let liveToolProcessSignature = ''
  for (let i = renderMessages.length - 1; i >= 0; i -= 1) {
    const m = renderMessages[i]
    if (!isAssistantGenerating(m)) continue
    const parts = Array.isArray(m?.parts) ? m.parts : []
    let tools = 0
    let pendingConfirmations = 0
    for (const part of parts) {
      if (String(part?.type || '').trim() !== 'tool') continue
      tools += 1
      const decision = part?.decision && typeof part.decision === 'object' ? part.decision : null
      if (
        String(part?.state || '').trim() === 'needs_confirmation' &&
        String(decision?.status || '').trim() === 'needs_confirmation'
      ) {
        pendingConfirmations += 1
      }
    }
    if (tools > 0) liveToolProcessSignature += `${String(m?.id || '')}:${tools}:${pendingConfirmations};`
  }

  return {
    allMessages,
    activeVisibleMessageIds,
    activeVisibleHeadMid,
    activeVisibleRunCards: runCardsForView,
    latestActiveVisibleRunCard,
    activeStopRunCard,
    activeStopRunId,
    activeRunCardForMessage,
    assistantSiblingsByPrevAiMid,
    msgIndexById,
    renderMessages,
    showActiveRunTailPending,
    activeRunTailPendingMessage,
    activeContextTokenUsageText,
    activeContextTokenUsageShortText,
    activeCacheRateText,
    activeAsyncToolTasks,
    activeAsyncToolTaskRunningCount,
    lastMsg,
    lastMsgId,
    lastMsgText,
    liveToolProcessSignature,
  }
}

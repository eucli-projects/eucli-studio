import * as React from 'react'
import { ebRoleRunCardShapeKey, readActiveEbRunCardsForTarget } from '../../domain/activeRunCards'
import { assistantSiblingGroupKey } from '../../domain/branching'

type TargetKind = 'role' | 'workspace'

function reuseSameMap<K, V>(prev: Map<K, V>, next: Map<K, V>): Map<K, V> {
  if (prev.size !== next.size) return next
  for (const [key, value] of next.entries()) {
    if (!prev.has(key) || prev.get(key) !== value) return next
  }
  return prev
}

export function useChatMessageIndex(deps: {
  s: any
  renderChat: any
  renderChatId: string
  activeChatId: string
  activeChat: any
  activeTargetKind: TargetKind
  activeChatTargetId: any
}) {
  const { s, renderChat, renderChatId, activeChatId, activeChat, activeTargetKind, activeChatTargetId } = deps

  const chatAllMessagesRaw: any[] = Array.isArray(renderChat?.messages) ? (renderChat.messages as any[]) : []
  const prevChatAllByIdRef = React.useRef<Map<string, any>>(new Map())
  const chatAllById = React.useMemo(() => {
    const m = new Map<string, any>()
    for (const it of chatAllMessagesRaw) {
      const id = String(it?.id || '').trim()
      if (!id || m.has(id)) continue
      m.set(id, it)
    }
    const stable = reuseSameMap(prevChatAllByIdRef.current, m)
    prevChatAllByIdRef.current = stable
    return stable
  }, [chatAllMessagesRaw, chatAllMessagesRaw.length])
  const prevChatAllIndexByIdRef = React.useRef<Map<string, number>>(new Map())
  const chatAllIndexById = React.useMemo(() => {
    const m = new Map<string, number>()
    for (let i = 0; i < chatAllMessagesRaw.length; i++) {
      const id = String(chatAllMessagesRaw[i]?.id || '').trim()
      if (!id || m.has(id)) continue
      m.set(id, i)
    }
    const stable = reuseSameMap(prevChatAllIndexByIdRef.current, m)
    prevChatAllIndexByIdRef.current = stable
    return stable
  }, [chatAllMessagesRaw, chatAllMessagesRaw.length])
  // 同级助手兄弟分组只按后台父子拓扑唯一口径计算（domain/branching.assistantSiblingGroupKey）：
  // 兼容首轮重生成（u1 -> a1/a1b）、多轮重生成/平行分叉（prevAi -> u -> a）与工具回合重生成（a1 -> a2/a2b）。
  // 禁止用数组顺序推断同级兄弟。
  const prevAiMidMapRef = React.useRef<Map<string, string>>(new Map())
  const prevAiMidByAssistantId = React.useMemo(() => {
    const out = new Map<string, string>()
    for (const message of chatAllMessagesRaw) {
      if (!message || message.role !== 'assistant') continue
      const mid = String(message?.id || '').trim()
      if (!mid || out.has(mid)) continue
      const groupKey = assistantSiblingGroupKey(chatAllById, mid)
      if (!groupKey) continue
      out.set(mid, groupKey)
    }
    const stable = reuseSameMap(prevAiMidMapRef.current, out)
    prevAiMidMapRef.current = stable
    return stable
  }, [chatAllMessagesRaw, chatAllMessagesRaw.length, chatAllById])
  const activeSessionRunCards = readActiveEbRunCardsForTarget(s, activeTargetKind, String(activeChatTargetId || ''), renderChatId)
  // 结构版本：只由卡片的结构字段决定（定义见 domain/activeRunCards 的 ebRoleRunCardShapeKey）。
  // 纯心跳推进不会改变它，因此流式输出不会让整张消息列表失效。
  const activeSessionRunCardsKey = activeSessionRunCards.map(ebRoleRunCardShapeKey).join('|')
  const activeChatRunCards = renderChatId === activeChatId ? activeSessionRunCards : readActiveEbRunCardsForTarget(s, activeTargetKind, String(activeChatTargetId || ''), activeChatId)
  const activeBranchIdUi = String((activeChat as any)?.branching?.activeBranchId || '')
  return {
    chatAllMessagesRaw,
    chatAllById,
    chatAllIndexById,
    prevAiMidByAssistantId,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    activeChatRunCards,
    activeBranchIdUi,
  }
}

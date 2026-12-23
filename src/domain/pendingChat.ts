import { now, uid } from '../core/utils'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from './workspaceRoleTarget'
import { writeActiveChatSelection } from './activeChatSelection'

export type PendingChatTargetKind = 'role' | 'workspace'

export type PendingChatEntry = {
  chat: any
  targetKind?: PendingChatTargetKind
  roleId?: string
  workspaceId?: string
}

function normalizeId(value: unknown): string {
  return String(value || '').trim()
}

function entryKind(entry: PendingChatEntry): PendingChatTargetKind {
  if (entry.targetKind === 'workspace' || normalizeId(entry.workspaceId)) return 'workspace'
  return 'role'
}

function ensurePendingRegistry(state: any): Record<string, PendingChatEntry> {
  if (!state || typeof state !== 'object') return {}
  if (!state.pendingChatsById || typeof state.pendingChatsById !== 'object') state.pendingChatsById = {}
  return state.pendingChatsById as Record<string, PendingChatEntry>
}

function syncLegacyPendingSlots(state: any, activeEntry: PendingChatEntry | null) {
  if (!state || typeof state !== 'object') return
  if (!activeEntry || !activeEntry.chat) {
    state.activePendingChatId = ''
    state.pendingChat = null
    state.pendingWorkspaceChat = null
    return
  }
  const chatId = normalizeId(activeEntry.chat?.id)
  state.activePendingChatId = chatId
  if (entryKind(activeEntry) === 'workspace') {
    state.pendingChat = null
    state.pendingWorkspaceChat = activeEntry
    return
  }
  state.pendingWorkspaceChat = null
  state.pendingChat = activeEntry
}

export function createPendingChatEntry(
  kind: PendingChatTargetKind,
  targetIdRaw: unknown,
  fallbackTitle: string,
  roleIdRaw?: unknown,
  explicitIdRaw?: unknown,
): PendingChatEntry | null {
  const targetId = normalizeId(targetIdRaw)
  const roleId = normalizeId(roleIdRaw)
  if (!targetId) return null
  const ts = now()
  const chatId = normalizeId(explicitIdRaw) || uid('draft-chat')
  const chat = {
    id: chatId,
    title: String(fallbackTitle || '').trim() || '新聊天',
    messages: [],
    createdAt: ts,
    updatedAt: ts,
    clientDraft: true,
  }
  if (kind === 'workspace') {
    if (!roleId) return null
    return { targetKind: 'workspace', workspaceId: targetId, roleId, chat }
  }
  return { targetKind: 'role', roleId: targetId, chat }
}

/** 登记一条未发送临时会话；默认同时设为当前激活态，支持多条临时会话并存于内存。 */
export function registerPendingChat(
  state: any,
  entry: PendingChatEntry | null,
  options?: { activate?: boolean },
): PendingChatEntry | null {
  if (!state || !entry || !entry.chat) return null
  const chatId = normalizeId(entry.chat.id)
  if (!chatId) return null
  const registry = ensurePendingRegistry(state)
  registry[chatId] = entry
  if (options?.activate !== false) syncLegacyPendingSlots(state, entry)
  return entry
}

export function findPendingChatById(state: any, pendingChatIdRaw: unknown): PendingChatEntry | null {
  const id = normalizeId(pendingChatIdRaw)
  if (!state || !id) return null
  const registry = state.pendingChatsById
  if (registry && typeof registry === 'object' && registry[id]) return registry[id] as PendingChatEntry
  if (state.pendingChat && normalizeId(state.pendingChat?.chat?.id) === id) return state.pendingChat
  if (state.pendingWorkspaceChat && normalizeId(state.pendingWorkspaceChat?.chat?.id) === id) {
    return state.pendingWorkspaceChat
  }
  return null
}

/** 切回指定 pendingChatId 的临时会话；若注册表尚未登记且提供了兜底信息，按原 id 重建。 */
export function activatePendingChatById(
  state: any,
  pendingChatIdRaw: unknown,
  fallback?: { targetKind: PendingChatTargetKind; targetId: string; roleId?: string; title?: string },
): PendingChatEntry | null {
  const id = normalizeId(pendingChatIdRaw)
  if (!state || !id) return null
  let entry = findPendingChatById(state, id)
  if (!entry && fallback) {
    const title = String(fallback.title || '').trim() || (fallback.targetKind === 'workspace' ? '工作区会话' : '新聊天')
    entry = createPendingChatEntry(fallback.targetKind, fallback.targetId, title, fallback.roleId, id)
    if (entry) ensurePendingRegistry(state)[id] = entry
  }
  if (!entry) return null
  syncLegacyPendingSlots(state, entry)
  return entry
}

/**
 * 退出当前激活的临时会话（切到其他会话 / 主页时调用）。
 * 凡是仍在工作桌面上的临时条目（retainIds 返回 true）都会继续保留在注册表里，
 * 之后点工作桌面条目即可无缝切回并恢复输入草稿。
 */
export function deactivateActivePendingChat(
  state: any,
  options?: { retainIds?: ReadonlySet<string> | ((id: string) => boolean) },
): void {
  if (!state || typeof state !== 'object') return
  const activeId =
    normalizeId(state.activePendingChatId) ||
    normalizeId(state.pendingChat?.chat?.id) ||
    normalizeId(state.pendingWorkspaceChat?.chat?.id)
  if (activeId && state.pendingChatsById && typeof state.pendingChatsById === 'object') {
    const retain = options?.retainIds
    const keep =
      typeof retain === 'function'
        ? retain(activeId)
        : retain instanceof Set
          ? retain.has(activeId)
          : false
    if (!keep) delete state.pendingChatsById[activeId]
  }
  syncLegacyPendingSlots(state, null)
}

/** 彻底丢弃一条临时会话（如从工作桌面点叉移除）；若它正是当前激活态一并清空。 */
export function discardPendingChatById(state: any, pendingChatIdRaw: unknown): boolean {
  const id = normalizeId(pendingChatIdRaw)
  if (!state || !id) return false
  let removed = false
  if (state.pendingChatsById && typeof state.pendingChatsById === 'object' && state.pendingChatsById[id]) {
    delete state.pendingChatsById[id]
    removed = true
  }
  const activeId =
    normalizeId(state.activePendingChatId) ||
    normalizeId(state.pendingChat?.chat?.id) ||
    normalizeId(state.pendingWorkspaceChat?.chat?.id)
  if (activeId === id) {
    syncLegacyPendingSlots(state, null)
    removed = true
  }
  return removed
}

function entryMatchesTarget(entry: PendingChatEntry | null | undefined, kind: PendingChatTargetKind, targetId: string) {
  if (!entry || typeof entry !== 'object') return false
  if (entryKind(entry) !== kind) return false
  if (kind === 'workspace') {
    const parsed = parseWorkspaceRoleTargetId(targetId)
    if (parsed.workspaceId && parsed.roleId) {
      return workspaceRoleTargetId(entry.workspaceId, entry.roleId) === targetId
    }
    return normalizeId(entry.workspaceId) === targetId
  }
  return normalizeId(entry.roleId) === targetId
}

export function pendingChatForTarget(state: any, kind: PendingChatTargetKind, targetIdRaw: unknown) {
  const targetId = normalizeId(targetIdRaw)
  if (!state || !targetId) return null
  const pending = kind === 'workspace' ? state.pendingWorkspaceChat : state.pendingChat
  if (!entryMatchesTarget(pending, kind, targetId)) return null
  return pending.chat && typeof pending.chat === 'object' ? pending.chat : null
}

export function clearPendingChatForTarget(state: any, kind: PendingChatTargetKind, targetIdRaw: unknown) {
  const targetId = normalizeId(targetIdRaw)
  if (!state || !targetId) return
  if (kind === 'workspace') {
    if (entryMatchesTarget(state.pendingWorkspaceChat, 'workspace', targetId)) {
      const id = normalizeId(state.pendingWorkspaceChat?.chat?.id)
      if (id && state.pendingChatsById) delete state.pendingChatsById[id]
      if (normalizeId(state.activePendingChatId) === id) state.activePendingChatId = ''
      state.pendingWorkspaceChat = null
    }
    return
  }
  if (entryMatchesTarget(state.pendingChat, 'role', targetId)) {
    const id = normalizeId(state.pendingChat?.chat?.id)
    if (id && state.pendingChatsById) delete state.pendingChatsById[id]
    if (normalizeId(state.activePendingChatId) === id) state.activePendingChatId = ''
    state.pendingChat = null
  }
}

export function activateResolvedPendingChat(
  state: any,
  kind: PendingChatTargetKind,
  targetIdRaw: unknown,
  chatIdRaw: unknown,
  expectedPendingChatIdRaw?: unknown,
) {
  const targetId = normalizeId(targetIdRaw)
  const chatId = normalizeId(chatIdRaw)
  const expectedPendingChatId = normalizeId(expectedPendingChatIdRaw)
  if (!state?.data || !targetId || !chatId) return false

  // 优先按 expectedPendingChatId 从多草稿注册表里精确核对（即使发送途中切去看了别的会话也能准确收口）。
  const activePending = pendingChatForTarget(state, kind, targetId)
  const registeredEntry = expectedPendingChatId ? findPendingChatById(state, expectedPendingChatId) : null
  const pendingChat =
    expectedPendingChatId
      ? activePending && normalizeId(activePending.id) === expectedPendingChatId
        ? activePending
        : registeredEntry && entryMatchesTarget(registeredEntry, kind, targetId)
          ? registeredEntry.chat
          : null
      : activePending
  if (!pendingChat) return false

  const resolvedId = normalizeId(pendingChat.id)
  if (resolvedId) discardPendingChatById(state, resolvedId)
  else clearPendingChatForTarget(state, kind, targetId)

  if (kind === 'workspace') {
    if (!state.data.chatsByWorkspace || typeof state.data.chatsByWorkspace !== 'object') state.data.chatsByWorkspace = {}
    if (!state.data.chatsByWorkspace[targetId] || typeof state.data.chatsByWorkspace[targetId] !== 'object') {
      state.data.chatsByWorkspace[targetId] = { activeChatId: '', chatMetas: [], chats: [] }
    }
    writeActiveChatSelection(state.data.chatsByWorkspace[targetId], chatId)
    return true
  }

  if (!state.data.chatsByRole || typeof state.data.chatsByRole !== 'object') state.data.chatsByRole = {}
  if (!state.data.chatsByRole[targetId] || typeof state.data.chatsByRole[targetId] !== 'object') {
    state.data.chatsByRole[targetId] = { activeChatId: '', chatMetas: [], chats: [] }
  }
  writeActiveChatSelection(state.data.chatsByRole[targetId], chatId)
  return true
}

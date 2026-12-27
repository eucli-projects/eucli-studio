import { now } from '../core/utils'
import { chatMetaFromChat } from '../domain/chatMeta'
import { writeChatListProjection } from '../domain/chatListProjection'
import { activeEbRunCardsForTarget } from '../domain/activeRunCards'
import { moveListItemById, type ListMovePosition } from '../domain/listOrdering'
import {
  createPendingChatEntry,
  deactivateActivePendingChat,
  pendingChatForTarget,
  registerPendingChat,
} from '../domain/pendingChat'
import { findDeskDraftByPending } from '../domain/deskDrafts'
import { activateComposerDraftForCurrentSession, saveActiveComposerDraftMirror } from '../domain/sessionComposerDrafts'
import { workspaceRolesInScope } from '../domain/workspaceRoleScope'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from '../domain/workspaceRoleTarget'
import { applyLoadedSessionVersion, staleSessionPayload } from '../domain/sessionVersion'
import {
  firstChatIdInBox,
  readActiveChatSelection,
  reconcileActiveChatSelection,
  writeActiveChatSelection,
} from '../domain/activeChatSelection'
import type { AiChatShowToast } from '../gateway/capabilities'
import type { SessionWriteGuard } from '../storage/sessionWriteGuard'
import { refreshScopes } from '../domain/uiRefreshScope'
import type { EntityAuthorityReader } from './entityAuthority'
import { saveEntityOrder } from './entityOrderBridge'
import {
  deleteWorkspaceSession,
  listWorkspaceSessionSummaries,
  listWorkspacesDetailed,
  loadWorkspaceSession,
  updateWorkspaceSessionTitle,
  workspaceSessionSummaryToMeta,
  workspaceSessionVersions,
  type UiWorkspace,
} from './workspaceBridge'
import {
  createWorkspaceEditorOperations,
  ensureWorkspaceRoots,
} from './workspaceEditorOperations'

function text(value: unknown) {
  return String(value || '').trim()
}

// 一次权威列表刷新同时带回会话版本表：
// 列表成员（新增 / 删除）与版本（正文新旧）来自同一份后台事实，不能分两次读取。
export type WorkspaceChatListRefresh = {
  box: any
  versions: Record<string, number>
}

function firstRoleId(state: any) {
  const roles = Array.isArray(state?.data?.roles) ? state.data.roles : []
  return text(roles[0]?.id)
}

function currentWorkspaceRoleId(state: any, activeRole: () => any) {
  return text(activeRole()?.id || state?.draft?.activeRoleId || state?.data?.ui?.activeRoleId)
}

function isActiveWorkspaceRole(state: any, activeRole: () => any, workspaceId: string, roleId: string): boolean {
  if (!state?.data) return false
  if (String(state.draft?.activeTargetKind || state.data.ui?.activeTargetKind || '').trim() !== 'workspace') return false
  const currentWorkspaceId = text(state.draft?.activeWorkspaceId || state.data.ui?.activeWorkspaceId)
  return currentWorkspaceId === workspaceId && currentWorkspaceRoleId(state, activeRole) === roleId
}

function ensureWorkspaceBox(state: any, activeRole: () => any, workspaceIdRaw: unknown, roleIdRaw?: unknown) {
  const data = ensureWorkspaceRoots(state)
  if (!data) return null
  const workspaceId = text(workspaceIdRaw)
  const roleId = text(roleIdRaw) || currentWorkspaceRoleId(state, activeRole)
  const targetId = workspaceRoleTargetId(workspaceId, roleId)
  if (!workspaceId || !roleId || !targetId) return null
  if (!(data as any).chatsByWorkspace[targetId] || typeof (data as any).chatsByWorkspace[targetId] !== 'object') {
    ;(data as any).chatsByWorkspace[targetId] = { activeChatId: '', chatMetas: [], chats: [] }
  }
  const box = (data as any).chatsByWorkspace[targetId]
  writeChatListProjection(box, { kind: 'ensure' })
  box.workspaceId = workspaceId
  box.roleId = roleId
  box.targetId = targetId
  writeActiveChatSelection(box, readActiveChatSelection(box))
  return box
}

function boxHasChatRef(box: any, chatIdRaw: unknown) {
  const chatId = text(chatIdRaw)
  if (!chatId) return false
  if (Array.isArray(box?.chatMetas) && box.chatMetas.some((item: any) => text(item?.id) === chatId)) return true
  return Array.isArray(box?.chats) && box.chats.some((item: any) => text(item?.id) === chatId)
}

function normalizeWorkspaceList(workspacesRaw: UiWorkspace[]) {
  return (Array.isArray(workspacesRaw) ? workspacesRaw : [])
    .filter((workspace) => workspace && typeof workspace === 'object' && text(workspace.id))
}

export function createWorkspaceManager(deps: {
  getState: () => any
  netRequest?: (req: any) => Promise<any>
  // 写结果未知时读取后端权威工作区：404 / *.not_found 映射为 null，
  // 其他读取失败继续抛出，由对账层标记为结果未确认。
  readWorkspaceEntity?: EntityAuthorityReader
  emit: () => void
  emitScope: (scope: string) => void
  closeModal: () => void
  saveMeta: () => Promise<void>
  scrollToBottomSoon: () => void
  showToast?: AiChatShowToast
  activeTargetKind: () => string
  activeRole: () => any
  activeWorkspace: () => any
  clearPendingWorkspaceChat: () => void
  removeLoadedChat?: (kind: 'role' | 'workspace', targetId: string, chatId: string) => void
  // 删除工作区 / 工作区会话时推进代数：在途列表与会话体不得回填。
  sessionWrites?: SessionWriteGuard
  onChatDeleted?: (kind: 'workspace', targetId: string, chatId: string) => void
  onWorkspaceDeleted?: (workspaceId: string) => void
  cleanupFavoriteRefsForChat?: (targetKind: string, targetId: string, roleId: string, chatId: string) => void
  cleanupFavoriteRefsForTarget?: (targetKind: string, targetId: string) => void
  // 工作区图标：取图与缩图能力由装配方注入，管理与保存逻辑在编辑操作子模块，
  // 与角色头像共用同一条取图通道。
  pickImageFiles?: (maxCount?: number) => Promise<any[]>
  shrinkImageDataUrl: (dataUrl: string, maxSide: number) => Promise<string>
}) {
  const {
    getState,
    netRequest,
    readWorkspaceEntity,
    emitScope,
    closeModal,
    saveMeta,
    scrollToBottomSoon,
    showToast,
    activeTargetKind,
    activeRole,
    activeWorkspace,
    removeLoadedChat,
    sessionWrites,
    onChatDeleted,
    onWorkspaceDeleted,
    cleanupFavoriteRefsForChat,
    cleanupFavoriteRefsForTarget,
    pickImageFiles,
    shrinkImageDataUrl,
  } = deps

  let workspaceMoveSeq = 0
  let workspaceListSeq = 0
  const workspaceChatListSeq = new Map<string, number>()

  function beginLatest(map: Map<string, number>, key: string): number {
    const next = (map.get(key) || 0) + 1
    map.set(key, next)
    return next
  }

  function isLatest(map: Map<string, number>, key: string, seq: number): boolean {
    return map.get(key) === seq
  }

  function supersedeWorkspaceChatList(workspaceId: string, roleId: string) {
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    beginLatest(workspaceChatListSeq, targetId)
  }

  function requireNetRequest() {
    if (typeof netRequest !== 'function') throw new Error('工作区请求通道不可用')
    return netRequest
  }

  function notifyScopes(scopes: readonly string[]) {
    for (const scope of scopes) {
      if (scope) emitScope(scope)
    }
  }

  function notifyWorkspaceChatSelected(targetId: string, chatId: string) {
    if (!targetId || !chatId) return
    notifyScopes([
      refreshScopes.navigation(),
      refreshScopes.composer(),
      refreshScopes.chatList('workspace', targetId),
    ])
  }

  function notifyWorkspaceChatLoaded(targetId: string, chatId: string) {
    if (!targetId || !chatId) return
    notifyScopes([
      refreshScopes.session('workspace', targetId, chatId),
      refreshScopes.chatList('workspace', targetId),
    ])
  }

  function notifyWorkspaceTarget(targetId: string) {
    if (!targetId) return
    notifyScopes([refreshScopes.chatList('workspace', targetId)])
    const box = (getState().data as any)?.chatsByWorkspace?.[targetId]
    const chatId = text(box?.activeChatId)
    if (chatId) notifyScopes([refreshScopes.session('workspace', targetId, chatId)])
  }

  function notifyWorkspaceActivated(workspaceId: string, options?: { notifyTarget?: boolean }) {
    const state = getState()
    const roleId = currentWorkspaceRoleId(state, activeRole)
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    notifyScopes([
      refreshScopes.navigation(),
      refreshScopes.composer(),
    ])
    if (options?.notifyTarget !== false) notifyWorkspaceTarget(targetId)
  }

  function notifyWorkspaceCombination(workspaceId: string) {
    const targetId = workspaceRoleTargetId(workspaceId, currentWorkspaceRoleId(getState(), activeRole))
    notifyWorkspaceTarget(targetId)
  }

  function notifyWorkspaceChatCreated(workspaceId: string) {
    const targetId = workspaceRoleTargetId(workspaceId, currentWorkspaceRoleId(getState(), activeRole))
    notifyScopes([
      refreshScopes.navigation(),
      refreshScopes.composer(),
      ...(targetId ? [refreshScopes.chatList('workspace', targetId)] : []),
    ])
  }

  function syncWorkspaceListToState(workspacesRaw: UiWorkspace[], preferredWorkspaceId?: string) {
    const state = getState()
    const data = ensureWorkspaceRoots(state)
    if (!data) return []
    const workspaces = normalizeWorkspaceList(workspacesRaw)
    ;(data as any).workspaces = workspaces

    const knownIds = new Set(workspaces.map((workspace) => text(workspace.id)).filter(Boolean))
    const chatsByWorkspace = (data as any).chatsByWorkspace
    const activeWorkspaceRoleId = currentWorkspaceRoleId(state, activeRole)
    for (const workspace of workspaces) ensureWorkspaceBox(state, activeRole, workspace.id, activeWorkspaceRoleId)
    for (const workspaceId of Object.keys(chatsByWorkspace || {})) {
      const parsed = parseWorkspaceRoleTargetId(workspaceId)
      const rootWorkspaceId = parsed.workspaceId || text(workspaceId)
      if (!knownIds.has(rootWorkspaceId)) delete chatsByWorkspace[workspaceId]
    }

    let nextActiveWorkspaceId = text(preferredWorkspaceId) || text((state.draft as any)?.activeWorkspaceId || (data.ui as any)?.activeWorkspaceId)
    if (nextActiveWorkspaceId && !knownIds.has(nextActiveWorkspaceId)) nextActiveWorkspaceId = ''
    if (!nextActiveWorkspaceId) nextActiveWorkspaceId = text(workspaces[0]?.id)
    ;(state.draft as any).activeWorkspaceId = nextActiveWorkspaceId
    ;(data.ui as any).activeWorkspaceId = nextActiveWorkspaceId

    if (activeTargetKind() === 'workspace' && !nextActiveWorkspaceId) {
      ;(state.draft as any).activeTargetKind = 'role'
    }
    if (!text(state.draft?.activeRoleId || data.ui?.activeRoleId)) {
      state.draft.activeRoleId = firstRoleId(state)
      data.ui.activeRoleId = text(state.draft.activeRoleId)
    }
    return workspaces
  }

  function upsertWorkspaceChat(workspaceIdRaw: unknown, chatRaw: any) {
    const state = getState()
    if (!state?.data || !chatRaw || typeof chatRaw !== 'object') return null
    const workspaceId = text(workspaceIdRaw)
    const roleId = text(chatRaw?.roleId)
    const chatId = text(chatRaw?.id)
    if (!workspaceId || !roleId || !chatId) return null
    const box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
    if (!box) return null
    const existing = (Array.isArray(box.chats) ? box.chats : []).find((item: any) => text(item?.id) === chatId) || null
    if (staleSessionPayload(chatRaw, existing)) return existing
    const nextChat = writeChatListProjection(box, { kind: 'upsert', chat: chatRaw, fallbackTitle: '工作区会话' })?.chat || null
    if (!nextChat) return null
    const applied = applyLoadedSessionVersion(nextChat, chatRaw, existing)
    if (!readActiveChatSelection(box)) writeActiveChatSelection(box, chatId)
    return applied
  }

  async function refreshActiveWorkspaceChats(
    workspaceIdRaw?: unknown,
    roleIdRaw?: unknown,
  ): Promise<WorkspaceChatListRefresh | null> {
    const state = getState()
    if (!state?.data) return null
    const workspaceId = text(workspaceIdRaw) || text(activeWorkspace()?.id || (state.draft as any)?.activeWorkspaceId || (state.data.ui as any)?.activeWorkspaceId)
    if (!workspaceId) return null
    const request = requireNetRequest()
    const roleId = text(roleIdRaw) || currentWorkspaceRoleId(state, activeRole)
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    const seq = beginLatest(workspaceChatListSeq, targetId)
    const targetToken = sessionWrites?.capture('workspace', targetId, '') || null
    const summaries = await listWorkspaceSessionSummaries(request, workspaceId, roleId)
    if (!isLatest(workspaceChatListSeq, targetId, seq)) return null
    if (sessionWrites && !sessionWrites.isCurrent(targetToken)) return null
    const box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
    if (!box) return null
    const metas = summaries.map(workspaceSessionSummaryToMeta).filter(Boolean)
    const metaIds = new Set(metas.map((meta: any) => text(meta?.id)).filter(Boolean))
    const chats = (Array.isArray(box.chats) ? box.chats : []).filter((chat: any) => metaIds.has(text(chat?.id)))
    writeChatListProjection(box, { kind: 'replace', chats, chatMetas: metas })
    reconcileActiveChatSelection(box)
    return { box, versions: workspaceSessionVersions(summaries) }
  }

  async function refreshWorkspaces(preferredWorkspaceId?: string) {
    const state = getState()
    if (!state?.data) return []
    const request = requireNetRequest()
    const seq = ++workspaceListSeq
    const workspaces = await listWorkspacesDetailed(request)
    if (seq !== workspaceListSeq) return []
    const next = syncWorkspaceListToState(workspaces, preferredWorkspaceId)
    const activeWorkspaceId = text((state.draft as any)?.activeWorkspaceId)
    if (activeWorkspaceId) await refreshActiveWorkspaceChats(activeWorkspaceId).catch(() => null)
    return next
  }

  async function ensureWorkspaceChatLoaded(workspaceIdRaw: unknown, roleIdRaw: unknown, chatIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return null
    const workspaceId = text(workspaceIdRaw)
    const roleId = text(roleIdRaw)
    const chatId = text(chatIdRaw)
    if (!workspaceId || !roleId || !chatId) return null
    const box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
    if (!box) return null
    const existing = (Array.isArray(box.chats) ? box.chats : []).find((chat: any) => text(chat?.id) === chatId && !chat?.runtimePartial) || null
    if (existing) return existing
    const request = requireNetRequest()
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    const writeToken = sessionWrites?.capture('workspace', targetId, chatId) || null
    const chat = await loadWorkspaceSession(request, workspaceId, roleId, chatId)
    if (!chat) return null
    if (sessionWrites && !sessionWrites.isCurrent(writeToken)) return null
    upsertWorkspaceChat(workspaceId, chat)
    return chat
  }

  async function ensureActiveWorkspaceChatLoaded() {
    const state = getState()
    if (!state?.data || activeTargetKind() !== 'workspace') return null
    const workspaceId = text(activeWorkspace()?.id || (state.draft as any)?.activeWorkspaceId || (state.data.ui as any)?.activeWorkspaceId)
    if (!workspaceId) return null
    const roleId = currentWorkspaceRoleId(state, activeRole)
    const pendingChat = pendingChatForTarget(state, 'workspace', workspaceRoleTargetId(workspaceId, roleId))
    if (pendingChat) return pendingChat
    const box = ensureWorkspaceBox(state, activeRole, workspaceId)
    if (!box) return null
    if (!Array.isArray(box.chatMetas) || !box.chatMetas.length) await refreshActiveWorkspaceChats(workspaceId).catch(() => null)
    const ids = [readActiveChatSelection(box), ...(Array.isArray(box.chatMetas) ? box.chatMetas.map((meta: any) => text(meta?.id)) : [])]
      .filter((id, index, list) => !!id && list.indexOf(id) === index)
    for (const chatId of ids) {
      if (!boxHasChatRef(box, chatId)) continue
      writeActiveChatSelection(box, chatId)
      const chat = await ensureWorkspaceChatLoaded(workspaceId, roleId, chatId)
      if (chat) return chat
    }
    writeActiveChatSelection(box, '')
    return null
  }

  function loadWorkspaceRoleCombination(workspaceIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return
    const workspaceId = text(workspaceIdRaw)
    if (!workspaceId) return
    ensureWorkspaceBox(state, activeRole, workspaceId)
    void refreshActiveWorkspaceChats(workspaceId).catch(() => null).finally(() => {
      void ensureActiveWorkspaceChatLoaded().catch(() => null).finally(() => notifyWorkspaceCombination(workspaceId))
    })
  }

  function activateWorkspaceTarget(state: any, workspaceIdRaw: unknown, roleIdRaw?: unknown) {
    const workspaceId = text(workspaceIdRaw)
    state.draft.activeRoleId = text(roleIdRaw) || text(state.draft.activeRoleId) || firstRoleId(state)
    if (!workspaceId) return
    ;(state.draft as any).activeTargetKind = 'workspace'
    ;(state.draft as any).activeWorkspaceId = workspaceId
  }

  function setActiveWorkspace(workspaceIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return
    const workspaceId = text(workspaceIdRaw)
    if (!workspaceId) return
    saveActiveComposerDraftMirror(state)
    deactivateActivePendingChat(state, { retainIds: (id) => !!findDeskDraftByPending(id) })
    state.branchDraft = null
    activateWorkspaceTarget(state, workspaceId)
    activateComposerDraftForCurrentSession(state)
    loadWorkspaceRoleCombination(workspaceId)
    void saveMeta().catch(() => { /* best-effort metadata flush */ })
    notifyWorkspaceActivated(workspaceId, { notifyTarget: false })
  }

  function setWorkspaceRole(roleIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return
    const roleId = text(roleIdRaw)
    if (!roleId) return
    saveActiveComposerDraftMirror(state)
    deactivateActivePendingChat(state, { retainIds: (id) => !!findDeskDraftByPending(id) })
    state.branchDraft = null
    const workspaceId = text(activeWorkspace()?.id || (state.draft as any)?.activeWorkspaceId || (state.data.ui as any)?.activeWorkspaceId)
    activateWorkspaceTarget(state, workspaceId, roleId)
    activateComposerDraftForCurrentSession(state)
    if (workspaceId) loadWorkspaceRoleCombination(workspaceId)
    void saveMeta().catch(() => { /* best-effort metadata flush */ })
    notifyWorkspaceActivated(workspaceId, { notifyTarget: false })
  }

  async function moveWorkspace(workspaceIdRaw: unknown, targetWorkspaceIdRaw: unknown, positionRaw: unknown) {
    const state = getState()
    if (!state?.data) return
    const workspaces = Array.isArray((state.data as any).workspaces) ? ((state.data as any).workspaces as any[]) : []
    const workspaceId = text(workspaceIdRaw)
    const targetWorkspaceId = text(targetWorkspaceIdRaw)
    if (!workspaceId || !targetWorkspaceId || workspaceId === targetWorkspaceId) return
    const position: ListMovePosition = text(positionRaw) === 'after' ? 'after' : 'before'
    const next = moveListItemById(workspaces, (workspace) => text(workspace?.id), workspaceId, targetWorkspaceId, position)
    if (next === workspaces) return

    const seq = ++workspaceMoveSeq
    ;(state.data as any).workspaces = next
    notifyScopes([refreshScopes.entities('workspaces')])
    try {
      await saveEntityOrder(requireNetRequest(), 'workspaces', next.map((workspace) => text(workspace?.id)))
    } catch (e: any) {
      if (seq !== workspaceMoveSeq) return
      ;(state.data as any).workspaces = workspaces
      notifyScopes([refreshScopes.entities('workspaces')])
      showToast?.(String(e?.message || e || '工作区排序保存失败'), { kind: 'error' })
    }
  }

  const editorOps = createWorkspaceEditorOperations({
    getState,
    requireNetRequest,
    readWorkspaceEntity,
    notifyScopes,
    notifyWorkspaceActivated,
    activateWorkspaceTarget,
    refreshWorkspaces,
    bumpWorkspaceListSeq: () => {
      workspaceListSeq += 1
    },
    closeModal,
    saveMeta,
    showToast,
    onWorkspaceDeleted,
    cleanupFavoriteRefsForTarget,
    pickImageFiles,
    shrinkImageDataUrl,
  })

  function createChatForWorkspaceRole(workspaceIdRaw: unknown, roleIdRaw: unknown) {
    const state = getState()
    const workspaceId = text(workspaceIdRaw)
    const roleId = text(roleIdRaw)
    const workspace = (Array.isArray((state?.data as any)?.workspaces) ? (state.data as any).workspaces : []).find(
      (item: any) => text(item?.id) === workspaceId,
    ) || null
    if (!workspace) return showToast?.('请先选择工作区', { kind: 'error' })
    const allRoles = Array.isArray(state?.data?.roles) ? state.data.roles : []
    const role = allRoles.find((item: any) => text(item?.id) === roleId) || null
    if (!role) {
      const hasRegisteredRoles = workspaceRolesInScope(workspace, allRoles).length > 0
      return showToast?.(
        hasRegisteredRoles ? '请先选择角色' : '当前工作区还没有注册角色，请先注册角色',
        { kind: 'error' },
      )
    }
    const pending = createPendingChatEntry('workspace', workspaceId, '工作区会话', roleId)
    if (!pending) return
    saveActiveComposerDraftMirror(state)
    activateWorkspaceTarget(state, workspaceId, roleId)
    registerPendingChat(state, pending, { activate: true })
    state.branchDraft = null
    state.sideTab = 'chats'
    activateComposerDraftForCurrentSession(state)
    notifyWorkspaceChatCreated(workspaceId)
    scrollToBottomSoon()
    return {
      pendingChatId: String(pending.chat.id || ''),
      targetKind: 'workspace' as const,
      targetId: workspaceId,
      roleId,
      title: String(pending.chat.title || ''),
    }
  }

  function createChatForActiveWorkspace() {
    const workspace = activeWorkspace()
    const role = activeRole()
    if (!workspace) return showToast?.('请先选择工作区', { kind: 'error' })
    if (!role) {
      const hasRegisteredRoles = workspaceRolesInScope(workspace, getState()?.data?.roles).length > 0
      return showToast?.(hasRegisteredRoles ? '请先选择角色' : '当前工作区还没有注册角色，请先注册角色', { kind: 'error' })
    }
    return createChatForWorkspaceRole(text((workspace as any).id), text((role as any).id))
  }

  async function pickChatForActiveWorkspace(chatIdRaw: unknown) {
    const state = getState()
    const workspace = activeWorkspace()
    const role = activeRole()
    if (!workspace || !state?.data) return
    const workspaceId = text((workspace as any).id)
    const roleId = text(role?.id || '')
    const chatId = text(chatIdRaw)
    if (!workspaceId || !chatId) return
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    saveActiveComposerDraftMirror(state)
    deactivateActivePendingChat(state, { retainIds: (id) => !!findDeskDraftByPending(id) })
    let box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
    if (!box) return
    if (!boxHasChatRef(box, chatId)) {
      await refreshActiveWorkspaceChats(workspaceId).catch(() => null)
      box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
      if (!box || !boxHasChatRef(box, chatId)) return
    }
    writeActiveChatSelection(box, chatId)
    notifyWorkspaceChatSelected(targetId, chatId)
    const requestToken = sessionWrites?.capture('workspace', targetId, chatId) || null
    const chat = await ensureWorkspaceChatLoaded(workspaceId, roleId, chatId).catch(() => null)
    if (sessionWrites && !sessionWrites.isCurrent(requestToken)) return
    if (!isActiveWorkspaceRole(state, activeRole, workspaceId, roleId)) return
    if (text(chat?.roleId)) state.draft.activeRoleId = text(chat?.roleId)
    activateComposerDraftForCurrentSession(state)
    void saveMeta().catch(() => { /* best-effort metadata flush */ })
    notifyWorkspaceChatLoaded(targetId, chatId)
    scrollToBottomSoon()
  }

  async function renameWorkspaceChatTitle(workspaceIdRaw: unknown, roleIdRaw: unknown, chatIdRaw: unknown, title: unknown) {
    const state = getState()
    if (!state?.data) return false
    const workspaceId = text(workspaceIdRaw)
    const roleId = text(roleIdRaw)
    const chatId = text(chatIdRaw)
    if (!workspaceId || !roleId || !chatId) return false
    let nextTitle = text(title).replace(/\s+/g, ' ').trim()
    if (nextTitle.length > 80) nextTitle = nextTitle.slice(0, 80).trim()
    nextTitle = nextTitle || '工作区会话'
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    const writeToken = sessionWrites?.capture('workspace', targetId, chatId) || null
    try {
      await updateWorkspaceSessionTitle(requireNetRequest(), { workspaceId, roleId, sessionId: chatId, title: nextTitle })
      if (sessionWrites && !sessionWrites.isCurrent(writeToken)) return false
      const box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
      if (!box) return false
      const chat = (Array.isArray(box.chats) ? box.chats : []).find((item: any) => text(item?.id) === chatId) || null
      if (chat) {
        chat.title = nextTitle
        chat.updatedAt = now()
        writeChatListProjection(box, { kind: 'upsertMeta', meta: chatMetaFromChat(chat, '工作区会话'), fallbackTitle: '工作区会话' })
      } else {
        const old = (Array.isArray(box.chatMetas) ? box.chatMetas : []).find((item: any) => text(item?.id) === chatId) || null
        writeChatListProjection(box, {
          kind: 'upsertMeta',
          fallbackTitle: '工作区会话',
          meta: { id: chatId, title: nextTitle, createdAt: Number(old?.createdAt || now()), updatedAt: now(), lastMessagePreview: String(old?.lastMessagePreview || ''), messageCount: Number(old?.messageCount || 0), hasPending: !!old?.hasPending },
        })
      }
      notifyScopes([refreshScopes.chatList('workspace', targetId)])
      return true
    } catch (e: any) {
      showToast?.(String(e?.message || e || '工作区会话标题保存失败'), { kind: 'error' })
      notifyScopes([refreshScopes.chatList('workspace', targetId)])
      return false
    }
  }

  async function deleteChatForWorkspace(workspaceIdRaw: unknown, roleIdRaw: unknown, chatIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return false
    const workspaceId = text(workspaceIdRaw)
    const roleId = text(roleIdRaw)
    const chatId = text(chatIdRaw)
    if (!workspaceId || !roleId || !chatId) return false
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    if (activeEbRunCardsForTarget(state, 'workspace', targetId, chatId).length > 0) {
      showToast?.('该工作区会话有真实运行中的任务，不能删除', { kind: 'error' })
      return false
    }
    onChatDeleted?.('workspace', targetId, chatId)
    supersedeWorkspaceChatList(workspaceId, roleId)
    const box = ensureWorkspaceBox(state, activeRole, workspaceId, roleId)
    if (!box) return false
    writeChatListProjection(box, { kind: 'remove', chatId, fallbackTitle: '工作区会话' })
    if (readActiveChatSelection(box) === chatId) writeActiveChatSelection(box, firstChatIdInBox(box))
    removeLoadedChat?.('workspace', targetId, chatId)
    try {
      await deleteWorkspaceSession(requireNetRequest(), workspaceId, roleId, chatId)
      cleanupFavoriteRefsForChat?.('workspace', workspaceId, roleId, chatId)
      void saveMeta().catch(() => { /* best-effort metadata flush */ })
      notifyScopes([refreshScopes.navigation(), refreshScopes.chatList('workspace', targetId)])
      return true
    } catch (e: any) {
      showToast?.(String(e?.message || e || '删除工作区会话失败'), { kind: 'error' })
      notifyScopes([refreshScopes.navigation(), refreshScopes.chatList('workspace', targetId)])
      return false
    }
  }

  return {
    refreshWorkspaces,
    refreshActiveWorkspaceChats,
    ensureWorkspaceChatLoaded,
    ensureActiveWorkspaceChatLoaded,
    upsertWorkspaceChat,
    setActiveWorkspace,
    setWorkspaceRole,
    moveWorkspace,
    ...editorOps,
    createChatForWorkspaceRole,
    createChatForActiveWorkspace,
    pickChatForActiveWorkspace,
    renameWorkspaceChatTitle,
    deleteChatForWorkspace,
  }
}

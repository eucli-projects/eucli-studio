import { GLOBAL_REFRESH_SCOPE, refreshScopes } from '../../domain/uiRefreshScope'
import {
  activateComposerDraftForCurrentSession,
  clearComposerDraftByKey,
  composerDraftAddressFor,
  composerDraftKey,
  saveActiveComposerDraftMirror,
} from '../../domain/sessionComposerDrafts'
import {
  activatePendingChatById,
  deactivateActivePendingChat,
  discardPendingChatById,
  findPendingChatById,
  type PendingChatTargetKind,
} from '../../domain/pendingChat'
import { findDeskDraftByPending } from '../../domain/deskDrafts'
import { workspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import { createDraftActions } from './draftActions'

export function createChatNavigationActions(deps: {
  state: any
  emitScope: (scope: string) => void
  saveMeta: () => Promise<any>
  ensureActiveChatLoaded: () => Promise<any>
  ensureChatsBoxBare: (roleId: string) => any
  setActiveWorkspace: (workspaceId: any) => any
  setWorkspaceRole: (roleId: any) => any
  createChatForActiveTarget: () => any
  createChatForRole?: (roleId: any) => any
  createChatForWorkspaceRole?: (workspaceId: any, roleId: any) => any
  pickChatForActiveTarget: (chatId: any) => any
  pickDraftImages: () => any
  addDraftImagesFromFiles: (files: File[]) => any
}) {
  const {
    state,
    emitScope,
    saveMeta,
    ensureActiveChatLoaded,
    ensureChatsBoxBare,
    setActiveWorkspace,
    setWorkspaceRole,
    createChatForActiveTarget,
    createChatForRole,
    createChatForWorkspaceRole,
    pickChatForActiveTarget,
    pickDraftImages,
    addDraftImagesFromFiles,
  } = deps
  const draftActions = createDraftActions({ state, emitScope })

  function notifyScopes(scopes: readonly string[]) {
    const addresses = scopes.filter((scope) => scope && scope !== GLOBAL_REFRESH_SCOPE)
    for (const address of addresses) emitScope(address)
  }

  function notifyLoadedChat(targetId: string, box: any) {
    const chatId = String(box?.activeChatId || '').trim()
    if (!targetId || !chatId) return
    const activeKind = String(state.draft?.activeTargetKind || state.data?.ui?.activeTargetKind || 'role')
    const activeTargetId = String(state.draft?.activeRoleId || '')
    if (activeKind !== 'role' || activeTargetId !== targetId) return
    notifyScopes([
      refreshScopes.navigation(),
      refreshScopes.session('role', targetId, chatId),
    ])
  }

  function openPendingChat(
    pendingChatIdRaw: any,
    fallback?: { targetKind: PendingChatTargetKind; targetId: string; roleId?: string; title?: string },
  ) {
    const pendingChatId = String(pendingChatIdRaw || '').trim()
    if (!pendingChatId) return false
    saveActiveComposerDraftMirror(state)
    const entry = activatePendingChatById(state, pendingChatId, fallback)
    if (!entry) return false
    state.branchDraft = null
    if (entry.targetKind === 'workspace' || String(entry.workspaceId || '').trim()) {
      const workspaceId = String(entry.workspaceId || fallback?.targetId || '').trim()
      const roleId = String(entry.roleId || fallback?.roleId || '').trim()
      ;(state.draft as any).activeTargetKind = 'workspace'
      ;(state.draft as any).activeWorkspaceId = workspaceId
      state.draft.activeRoleId = roleId
    } else {
      const roleId = String(entry.roleId || fallback?.targetId || '').trim()
      ;(state.draft as any).activeTargetKind = 'role'
      state.draft.activeRoleId = roleId
      ensureChatsBoxBare(roleId)
    }
    activateComposerDraftForCurrentSession(state)
    notifyScopes([refreshScopes.navigation(), refreshScopes.composer()])
    return true
  }

  function discardPendingChat(pendingChatIdRaw: any) {
    const pendingChatId = String(pendingChatIdRaw || '').trim()
    if (!pendingChatId) return false
    const existing = findPendingChatById(state, pendingChatId)
    const wasActive =
      String(state.activePendingChatId || '').trim() === pendingChatId ||
      String(state.pendingChat?.chat?.id || '').trim() === pendingChatId ||
      String(state.pendingWorkspaceChat?.chat?.id || '').trim() === pendingChatId
    if (existing) {
      const isWorkspace = existing.targetKind === 'workspace' || !!String(existing.workspaceId || '').trim()
      const targetId = isWorkspace
        ? workspaceRoleTargetId(existing.workspaceId, existing.roleId)
        : String(existing.roleId || '').trim()
      const key = composerDraftKey(
        composerDraftAddressFor(isWorkspace ? 'workspace' : 'role', targetId, 'pending', pendingChatId),
      )
      if (key) clearComposerDraftByKey(state, key)
    }
    const removed = discardPendingChatById(state, pendingChatId)
    if (wasActive) {
      state.branchDraft = null
      activateComposerDraftForCurrentSession(state)
      notifyScopes([refreshScopes.navigation(), refreshScopes.composer()])
    }
    return removed
  }

  return {
    setActiveRole: (roleId: any) => {
      const targetId = String(roleId || '')
      saveActiveComposerDraftMirror(state)
      deactivateActivePendingChat(state, { retainIds: (id) => !!findDeskDraftByPending(id) })
      state.branchDraft = null
      ;(state.draft as any).activeTargetKind = 'role'
      state.draft.activeRoleId = targetId
      const box = ensureChatsBoxBare(targetId)
      activateComposerDraftForCurrentSession(state)
      notifyScopes([
        refreshScopes.navigation(),
        refreshScopes.composer(),
      ])
      ensureActiveChatLoaded().catch(() => {}).finally(() => notifyLoadedChat(targetId, box))
      saveMeta().catch(() => {})
    },
    setActiveWorkspace: (workspaceId: any) => {
      setActiveWorkspace(workspaceId)
    },
    setWorkspaceRole: (roleId: any) => {
      setWorkspaceRole(roleId)
    },
    setActiveChat: (chatId: any) => {
      const cid = String(chatId || '').trim()
      if (cid && findPendingChatById(state, cid)) {
        openPendingChat(cid)
        return
      }
      saveActiveComposerDraftMirror(state)
      state.branchDraft = null
      Promise.resolve(pickChatForActiveTarget(cid)).catch(() => {})
    },
    createChat: () => {
      return createChatForActiveTarget()
    },
    createChatForRole: (roleId: any) => {
      return createChatForRole?.(roleId)
    },
    createChatForWorkspaceRole: (workspaceId: any, roleId: any) => {
      return createChatForWorkspaceRole?.(workspaceId, roleId)
    },
    openPendingChat,
    discardPendingChat,
    ...draftActions,
    pickDraftImages: () => pickDraftImages(),
    addDraftImagesFromFiles: async (files: any) => {
      await addDraftImagesFromFiles(Array.isArray(files) ? files : [])
    },
  }
}

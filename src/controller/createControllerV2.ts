// eucli-studio V2 controller: DI assembled from extracted modules.
import { createUnifiedAssistantRenderEngine } from '../render/unified/engine'
import { createRenderPrewarmService } from './renderPrewarm'
import type { AiChatCapabilities } from '../gateway/capabilities'
import type { AiChatController } from './types'

// ---- domain ----
import {
  DEFAULT_MERMAID_FIX_SYSTEM_PROMPT,
  DEFAULT_CHAT_TITLE_NAMING_SYSTEM_PROMPT,
  DEFAULT_STICKER_NAMING_SYSTEM_PROMPT,
} from '../domain/constants'
import { createDraftActions } from './actions/draftActions'
import {
  activateComposerDraftForCurrentSession,
  readActiveComposerDraft,
} from '../domain/sessionComposerDrafts'
import { readRunInterjectionQueue } from '../domain/runInterjectionQueue'
import { pendingChatForTarget } from '../domain/pendingChat'
import { writeActiveChatSelection } from '../domain/activeChatSelection'
import { writeChatListProjection } from '../domain/chatListProjection'
import { deskAllRefs } from '../domain/desks'
import { ACTIVE_DESK_UI_KEY, activeDeskSpace, normalizeSessionDesks } from '../domain/deskSpaces'
import { missingSessionRefScopes } from '../domain/sessionRefScope'
import { activeBranchHeadMidOrLast } from '../domain/branching'
import { currentSwitchSpan } from '../domain/switchSpan'
import { refreshScopes } from '../domain/uiRefreshScope'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from '../domain/workspaceRoleTarget'

// ---- storage ----
import { createStickerStorage } from '../storage/stickerStorage'
import { createFactoryClientData, createSplitStorage } from '../storage/splitStorage'
import { applyChatIndexSnapshot, createLazyChatStore } from '../storage/lazyChatStore'
import { createSessionWriteGuard } from '../storage/sessionWriteGuard'
import { normalizeStoredChat } from '../storage/normalizeStoredChat'
import { createProjectionPipeline } from './projectionPipeline'
import { loadSessionEditSnapshot } from './sessionEditSnapshot'
import type { SessionIndexScope } from '../storage/splitProjectionCache'

// ---- state ----
import { createStateAccessors } from '../state/stateAccessors'

// ---- ui ----
import { createUiCore } from '../ui/uiCore'
import { createImageUtils } from '../ui/imageUtils'
import { createUiPolling } from '../ui/uiPolling'
import { createEventHandlers } from '../ui/eventHandlers'
import { createMermaidUi } from '../ui/mermaidUi'

// ---- services ----
import { createAiServices } from '../services/aiServices'

// ---- controller modules ----
import { createFavoritesOperations } from './favoritesOperations'
import { createDeskOperations } from './deskOperations'
import { createDeskActions } from './actions/deskActions'
import { createEntityEditors } from './entityEditors'
import { createEntityAuthorityReader } from './entityAuthority'
import { createProviderAuthorityReader } from './providerAuthority'
import { createChatOperations } from './chatOperations'
import type { ChatOperationsDeps } from './chatOperationsShared'
import { createPersistence } from './persistence'
import { createWorkspaceManager } from './workspaceManager'
import { updateRoleSessionTitle } from './ebRoleSession'
import { createEbRunEventConsumer } from './ebRunEvents'
import { createRunProbe } from './runProbe'
import { createChatLoadFailureTracker } from './chatLoadFailure'
import { loadWorkspaceSession } from './workspaceBridge'
import { createChatSessionTarget, chatSettingsTargetKey, type ChatSettingsTarget } from './chatSessionTarget'
import { createChatSettingsSaveQueue, type ChatSettingsAction } from './chatSettingsSaveQueue'
import { createInitialControllerState } from './controllerState'
import { createChatSessionSettingsBridge } from './chatSessionSettingsBridge'
import { createControllerBootstrap } from './controllerBootstrap'
import { fmtTime, createModalHelpers } from './controllerHelpers'
import { createControllerSettingsControllers } from './controllerSettingsControllers'
import { assembleControllerActions } from './controllerActionsAssembly'

export function createAiChatControllerV2(deps: { capabilities: AiChatCapabilities }): {
  controller: AiChatController
  init: (options?: { businessAvailable?: boolean }) => Promise<void>
} {
  const capabilities = deps.capabilities
  const api = capabilities
  const storage = capabilities.storage

  // ============================================================
  // 1. STATE & UI CORE
  // ============================================================
  const state = createInitialControllerState()
  let disposed = false
  const sessionWrites = createSessionWriteGuard()

  const uiCore = createUiCore()
  const { emit: emitRaw, emitScope, subscribe, subscribeScope, getVer, getScopeVer } = uiCore

  function emit() {
    activateComposerDraftForCurrentSession(state)
    emitRaw()
  }

  const emitSettings = () => emitScope(refreshScopes.settings())
  const emitEntity = (domain: string) => () => emitScope(refreshScopes.entities(domain))

  // ============================================================
  // 2. ASSISTANT RENDERER & INLINE HELPERS
  // ============================================================
  const assistantRenderer = createUnifiedAssistantRenderEngine(capabilities)
  const { ensureRenderer, renderAssistantInto: renderAssistantIntoRaw, sanitizeSvg } = assistantRenderer

  const renderPrewarm = createRenderPrewarmService({
    sanitizeHtml: assistantRenderer.sanitizeHtml,
    getPolicy: currentRenderSafetyPolicy,
    getStickerSettings: currentStickerSettings,
  })

  function getControllerState() {
    return state
  }

  function scrollToBottomSoon() {
    // UI 负责滚动逻辑
  }

  function currentRenderSafetyPolicy() {
    const v = String((state.data?.settings as any)?.renderSafetyPolicy || '').trim()
    return v === 'unsafe' ? 'unsafe' : v === 'baseline' ? 'baseline' : 'original'
  }

  const { closeModal } = createModalHelpers({ state, emitScope })

  function getStickerRelPath(category: any, name: any) {
    const cat = typeof category === 'string' ? category.trim() : ''
    const nm = typeof name === 'string' ? name.trim() : ''
    if (!cat || !nm) return ''
    const st = state.data?.settings?.stickers
    const box = st && typeof st === 'object' ? st.map?.[cat] : null
    const it = box && typeof box === 'object' ? box[nm] : null
    return it && typeof it === 'object' ? String(it.relPath || '').trim() : ''
  }

  function currentStickerSettings() {
    return {
      enabled: !!state.data?.settings?.stickers?.enabled,
      getStickerPath: getStickerRelPath,
    }
  }

  function renderAssistantInto(el: unknown, text: unknown, options?: any) {
    const stickers = currentStickerSettings()
    const renderSafetyPolicy = currentRenderSafetyPolicy()
    renderAssistantIntoRaw(el, text, {
      ...(options || {}),
      stickersEnabled: stickers.enabled,
      getStickerPath: stickers.getStickerPath,
      renderSafetyPolicy,
    })
  }

  // ============================================================
  // 3. STORAGE & PROJECTION PIPELINE
  // ============================================================
  const stickerStore = createStickerStorage({
    filesImages: api.files?.images as any,
    storage,
    netRequest: capabilities.net?.request || ((() => Promise.resolve({})) as any),
    getState: () => state.data,
  })

  let projectionPipelineRef: ReturnType<typeof createProjectionPipeline> | null = null

  const splitStore = createSplitStorage({
    storage,
    syncRoleAvatarFile: stickerStore.syncRoleAvatarFile,
    getState: () => state,
    setState: (data: any) => {
      state.data = data
      emitScope(refreshScopes.appData())
    },
    onError: (msg: string) => { api.ui?.showToast?.(msg, { kind: 'error' }) },
    onSessionIndexInvalidated: (kind, targetId) => projectionPipelineRef?.invalidateSessionIndex(kind, targetId),
    onCatalogInvalidated: () => projectionPipelineRef?.invalidateCatalog(),
    setActiveChatCommand: (kind, targetId, chatId) => {
      if (!projectionPipelineRef) return Promise.resolve(false)
      return projectionPipelineRef.activeSelection.select({ kind, targetId }, chatId)
    },
  })
  const {
    loadSplitMeta,
    loadClientPreferencesShell,
    getSplitMetaCache,
    ensureSplitStoreReady,
    setActiveRoleChatSelection,
    removeRoleChatEntry,
    saveMetaOnly,
    saveFavoritesOnly,
    saveDesksOnly,
    saveRoleEntity,
    removeRoleEntity,
    saveProviderEntity,
    removeProviderEntity,
  } = splitStore

  const projectionPipeline = createProjectionPipeline({
    storage,
    sessionSwitch: capabilities.sessionSwitch,
    loadSplitMeta,
    getSplitMetaCache,
    applyLocalSelection: (scope, chatId) => {
      const box = state.data?.chatsByRole?.[scope.targetId]
      writeActiveChatSelection(box, chatId)
    },
    resolveBranchHead: (scope, chatId) => {
      const box = state.data?.chatsByRole?.[scope.targetId]
      const chats = Array.isArray(box?.chats) ? box.chats : []
      const chat = chats.find((item: any) => String(item?.id || '') === chatId) || null
      if (!chat) return ''
      return activeBranchHeadMidOrLast(chat)
    },
    resolveSwitchId: () => currentSwitchSpan()?.switchId || '',
    onError: (message) => api.ui?.showToast?.(message, { kind: 'error' }),
  })
  projectionPipelineRef = projectionPipeline

  const lazyChatStore = createLazyChatStore({
    storage,
    getState: () => state,
    loadSplitMeta,
    getSplitMetaCache,
    loadChatIndex: (scope) => projectionPipeline.loadChatIndex(scope),
    chatBodies: {
      load: (scope, chatId) => projectionPipeline.chatBodies.load(scope, chatId),
      invalidate: (scope, chatId) => projectionPipeline.invalidateChatBody(scope, chatId),
    },
    sessionWrites,
  })
  const {
    loadShell,
    loadChat: loadStoredChat,
    ensureChatLoaded: ensureStoredChatLoaded,
    ensureActiveChatLoaded: ensureStoredActiveChatLoaded,
    upsertLoadedChat,
    removeLoadedChat,
  } = lazyChatStore

  async function reloadRoleSession(roleIdRaw: any, sessionIdRaw: any) {
    const roleId = String(roleIdRaw || '').trim()
    const sessionId = String(sessionIdRaw || '').trim()
    if (!roleId || !sessionId) return null
    const token = sessionWrites.capture('role', roleId, sessionId)
    const fresh = await projectionPipeline.reloadChatBody({ kind: 'role', targetId: roleId }, sessionId)
    const chat = fresh && typeof fresh === 'object' ? fresh : await loadStoredChat('role', roleId, sessionId)
    if (!chat) return null
    if (!sessionWrites.isCurrent(token)) return null
    const loaded = upsertLoadedChat('role', roleId, chat)
    ebRunEvents.flushSession(roleId, sessionId)
    return loaded
  }

  async function reloadWorkspaceSession(workspaceIdRaw: any, roleIdRaw: any, sessionIdRaw: any) {
    const workspaceId = String(workspaceIdRaw || '').trim()
    const roleId = String(roleIdRaw || '').trim()
    const sessionId = String(sessionIdRaw || '').trim()
    if (!workspaceId || !roleId || !sessionId) return null
    const request = capabilities.net?.request
    if (typeof request !== 'function') return null
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    const token = sessionWrites.capture('workspace', targetId, sessionId)
    const chat = await loadWorkspaceSession(request, workspaceId, roleId, sessionId)
    if (!chat) return null
    if (!sessionWrites.isCurrent(token)) return null
    const loaded = workspaceManager.upsertWorkspaceChat(workspaceId, chat)
    ebRunEvents.flushSession('workspace', targetId, sessionId)
    return loaded
  }

  async function loadEditSnapshot(kind: 'role', targetId: string, chatId: string) {
    return loadSessionEditSnapshot(
      { sessionSwitch: capabilities.sessionSwitch },
      { kind, targetId },
      chatId,
      { switchId: projectionPipeline.currentSwitchId() },
    )
  }

  // ============================================================
  // 4. STATE ACCESSORS, PERSISTENCE & WORKSPACE MANAGER
  // ============================================================
  const uiRefImgCache = new Map<string, string>()
  const uiRefImgPending = new Set<string>()

  const stateAccessors = createStateAccessors({ getState: () => state })
  const {
    getProvider,
    getRoleById,
    activeTargetKind,
    activeRole,
    activeWorkspace,
    activeChatFromData,
    activeChat,
    clearPendingChat,
    clearPendingWorkspaceChat,
    ensureChatsBoxBare,
  } = stateAccessors

  const chatSessionTarget = createChatSessionTarget({
    getState: () => state,
    activeTargetKind,
    activeChat,
    activeRole,
    activeWorkspace,
    pendingChatForTarget,
    workspaceRoleTargetId,
  })
  const { captureChatSettingsTarget, currentChatForSettingsTarget } = chatSessionTarget

  function isActiveChatSettingsTarget(target: ChatSettingsTarget) {
    const current = captureChatSettingsTarget()
    return !!current && chatSettingsTargetKey(current) === chatSettingsTargetKey(target)
  }

  const chatSettingsSaveQueue = createChatSettingsSaveQueue({
    getSavingByTarget: () => state.chatSettings.savingByTarget as Record<string, unknown>,
    resetSavingByTarget: () => { state.chatSettings.savingByTarget = {} },
    captureCurrentTarget: captureChatSettingsTarget,
    isActiveTarget: isActiveChatSettingsTarget,
    isDisposed: () => disposed,
    onStateChanged: (target) => emitScope(refreshScopes.session(target.kind, target.targetId, target.sessionId)),
    onError: (message: string) => { api.ui?.showToast?.(message, { kind: 'error' }) },
  })

  const persistence = createPersistence({ getState: () => state, saveMetaOnly })
  const { savePreferences } = persistence

  async function resetClientPreferences() {
    if (!state.data) return
    const factory = createFactoryClientData(state.data)
    state.data.ui = factory.ui
    state.data.settings = factory.settings
    state.draft.activeRoleId = ''
    ;(state.draft as any).activeWorkspaceId = ''
    state.draft.activeTargetKind = 'role'
    ;(state.draft as any).colorThemeDraft = null
    await savePreferences({ explicitReset: true })
    emitScope(refreshScopes.appData())
  }

  const entityNetRequest = capabilities.net?.request || ((() => Promise.resolve({})) as any)
  const readProviderEntity = createProviderAuthorityReader(entityNetRequest)
  const readRoleEntity = createEntityAuthorityReader({
    netRequest: entityNetRequest,
    resourcePath: '/api/roles',
    entityLabel: '角色',
  })
  const readWorkspaceEntity = createEntityAuthorityReader({
    netRequest: entityNetRequest,
    resourcePath: '/api/workspaces',
    entityLabel: '工作区',
    listFallback: { path: '/api/workspaces' },
  })

  const imageUtils = createImageUtils({
    filesImagesRead: (api.files?.images?.read as any) || ((() => Promise.resolve('')) as any),
    uiRefImgCache,
    uiRefImgPending,
  })
  const { readFileAsDataUrl, hydrateRefImages } = imageUtils
  const pickImageFiles = api.files?.pickImages as ((maxCount?: number) => Promise<any[]>) | undefined

  const workspaceManager = createWorkspaceManager({
    getState: () => state,
    netRequest: entityNetRequest,
    readWorkspaceEntity,
    emit,
    emitScope,
    closeModal,
    saveMeta: savePreferences,
    scrollToBottomSoon,
    pickImageFiles,
    shrinkImageDataUrl: imageUtils.shrinkImageDataUrl,
    showToast: api.ui?.showToast,
    activeTargetKind,
    activeRole,
    activeWorkspace,
    clearPendingWorkspaceChat,
    removeLoadedChat: (kind: 'role' | 'workspace', targetId: string, chatId: string) => {
      if (kind === 'workspace') {
        const box = (state.data as any)?.chatsByWorkspace?.[String(targetId || '')]
        if (!box) return
        writeChatListProjection(box, { kind: 'remove', chatId, fallbackTitle: '工作区会话' })
        return
      }
      removeLoadedChat(kind as any, targetId, chatId)
    },
    sessionWrites,
    onChatDeleted: (kind, targetId, chatId) => {
      sessionWrites.invalidateSession(kind, targetId, chatId)
      void deskOps.cleanupDeskRefsByChatId(chatId)
    },
    onWorkspaceDeleted: (workspaceId) => {
      sessionWrites.invalidateWorkspace(workspaceId)
      void deskOps.cleanupDeskRefsForTarget('workspace', workspaceId)
    },
    cleanupFavoriteRefsForChat: (targetKind: string, targetId: string, roleId: string, chatId: string) =>
      favOps.cleanupFavoriteRefsForChat(targetKind, targetId, roleId, chatId),
    cleanupFavoriteRefsForTarget: (targetKind: string, targetId: string) =>
      favOps.cleanupFavoriteRefsForTarget(targetKind, targetId),
  })

  async function ensureChatLoaded(kind: 'role' | 'workspace', targetId: string, chatId: string) {
    if (kind === 'workspace') {
      const target = parseWorkspaceRoleTargetId(targetId)
      if (!target.workspaceId || !target.roleId) return null
      return chatLoadFailure.track(kind, targetId, chatId, () =>
        workspaceManager.ensureWorkspaceChatLoaded(target.workspaceId, target.roleId, chatId),
      )
    }
    return chatLoadFailure.track(kind, targetId, chatId, () => ensureStoredChatLoaded(kind, targetId, chatId))
  }

  async function hydrateSessionIndexScopes(scopes: SessionIndexScope[]) {
    const loaded = await projectionPipeline.loadChatIndexes(scopes)
    for (const { scope, snapshot } of loaded) {
      applyChatIndexSnapshot(state.data, { kind: scope.kind, targetId: scope.targetId }, snapshot)
      emitScope(refreshScopes.chatList(scope.kind, scope.targetId))
    }
    return loaded.length > 0
  }

  async function hydrateStartupChatIndexes() {
    const data = state.data
    if (!data) return false
    const sessionDesks = normalizeSessionDesks(data.desks)
    const activeDesk = activeDeskSpace(sessionDesks, data.ui?.[ACTIVE_DESK_UI_KEY])
    const scopes = missingSessionRefScopes(data, deskAllRefs(activeDesk))
    if (!scopes.length) return false
    return hydrateSessionIndexScopes(scopes)
  }

  async function loadOlderMessages() {
    const kind = activeTargetKind()
    if (kind !== 'role') return false
    const target = activeRole()
    const targetId = String((target as any)?.id || '').trim()
    const chat = activeChatFromData()
    const chatId = String((chat as any)?.id || '').trim()
    if (!targetId || !chatId) return false
    const scope = { kind, targetId } as const
    const before = Array.isArray((chat as any)?.messages) ? (chat as any).messages.length : 0
    const token = sessionWrites.capture(kind, targetId, chatId)
    const merged = await projectionPipeline.loadOlderMessages(scope, chatId)
    if (!sessionWrites.isCurrent(token)) return false
    const after = Array.isArray(merged?.messages) ? merged.messages.length : before
    if (after <= before) return false
    const normalized = normalizeStoredChat(merged, kind)
    if (normalized) upsertLoadedChat(kind, targetId, normalized)
    emitScope(refreshScopes.session(kind, targetId, chatId))
    return true
  }

  async function loadSessionGraph() {
    const kind = activeTargetKind()
    if (kind !== 'role') return null
    const target = activeRole()
    const targetId = String((target as any)?.id || '').trim()
    const chat = activeChatFromData()
    const chatId = String((chat as any)?.id || '').trim()
    if (!targetId || !chatId) return null
    const sessionSwitch = capabilities.sessionSwitch
    if (!sessionSwitch?.hasFeature('session.graph')) return null
    try {
      const switchId = currentSwitchSpan()?.switchId || ''
      return await sessionSwitch.sessionGraph({ kind, targetId }, chatId, switchId ? { switchId } : undefined)
    } catch (_) {
      return null
    }
  }

  function activeChatSelectionId() {
    const kind = activeTargetKind()
    if (kind === 'workspace') {
      const workspaceId = String((activeWorkspace() as any)?.id || '').trim()
      const roleId = String((activeRole() as any)?.id || '').trim()
      const targetId = workspaceRoleTargetId(workspaceId, roleId)
      return String((state.data as any)?.chatsByWorkspace?.[targetId]?.activeChatId || '').trim()
    }
    const target = activeRole()
    const targetId = String((target as any)?.id || '').trim()
    const box = state.data?.chatsByRole?.[targetId]
    return String(box?.activeChatId || '').trim()
  }

  async function ensureActiveChatLoaded() {
    const kind = activeTargetKind()
    const chatId = activeChatSelectionId()
    if (kind === 'workspace') {
      const workspace = activeWorkspace()
      const workspaceId = String((workspace as any)?.id || '').trim()
      const roleId = String((activeRole() as any)?.id || '').trim()
      return chatLoadFailure.track('workspace', workspaceRoleTargetId(workspaceId, roleId), chatId, () =>
        workspaceManager.ensureActiveWorkspaceChatLoaded(),
      )
    }
    const target = activeRole()
    const targetId = String((target as any)?.id || '').trim()
    return chatLoadFailure.track('role', targetId, chatId, () => ensureStoredActiveChatLoaded())
  }

  // ============================================================
  // 5. DOMAIN / SETTINGS SUB-CONTROLLERS & BOOTSTRAP
  // ============================================================
  const settingsControllers = createControllerSettingsControllers({
    state,
    capabilities,
    emitScope,
    emitEntity,
    getProvider,
    saveProviderEntity,
  })

  async function runChatSettingsSave(
    target: ChatSettingsTarget,
    action: ChatSettingsAction,
    value: unknown,
    work: (isCurrent: () => boolean) => Promise<void>,
    failText: string,
  ): Promise<'saved' | false> {
    return chatSettingsSaveQueue.runSave(target, action, value, work, failText)
  }

  async function waitForChatSettingsSave() {
    await chatSettingsSaveQueue.waitCurrentTargetSave()
  }

  const chatSessionSettingsBridge = createChatSessionSettingsBridge({
    getState: () => state,
    getNetRequest: () => capabilities.net?.request,
    emitScope,
    showToast: api.ui?.showToast,
    runChatSettingsSave,
    captureChatSettingsTarget,
    currentChatForSettingsTarget,
    isActiveChatSettingsTarget,
    upsertWorkspaceChat: workspaceManager.upsertWorkspaceChat,
    upsertLoadedChat,
    sessionWrites,
  })

  const chatLoadFailure = createChatLoadFailureTracker({ getState: () => state, emitScope })

  const runProbe = createRunProbe({
    netRequest: capabilities.net?.request || ((() => Promise.resolve({})) as any),
    subscribeDirectEvents: (capabilities.host as any)?.directEvents?.subscribe,
    onReconnected: (capabilities.host as any)?.directEvents?.onReconnected,
  })

  const controllerBootstrap = createControllerBootstrap({
    state,
    emitScope,
    showToast: api.ui?.showToast,
    getNetRequest: () => capabilities.net?.request,
    isDisposed: () => disposed,
    runProbe,
    ensureSplitStoreReady,
    loadShell,
    refreshWorkspaces: workspaceManager.refreshWorkspaces,
    ensureActiveWorkspaceChatLoaded: workspaceManager.ensureActiveWorkspaceChatLoaded,
    ensureStoredActiveChatLoaded,
    hydrateStartupChatIndexes,
    refreshHookPromptLibrary: settingsControllers.hookPromptLibraryController.refreshHookPromptLibrary,
    refreshPlaceholderLibrary: settingsControllers.placeholderLibraryController.refreshPlaceholderLibrary,
    reloadRoleSession,
    reloadWorkspaceSession,
  })
  const { load, restoreActiveEbRoleRuns } = controllerBootstrap

  // ============================================================
  // 6. FAVORITES, DESKS, MERMAID, AI SERVICES & ENTITY EDITORS
  // ============================================================
  const favOps = createFavoritesOperations({
    getState: () => state,
    save: saveFavoritesOnly,
    emitScope,
    showToast: api.ui?.showToast,
    activeTargetKind,
    activeRole,
  })

  let chatNavigationActionsRef: { discardPendingChat?: (id: string) => void } = {}
  const deskOps = createDeskOperations({
    getState: () => state,
    save: saveDesksOnly,
    savePreferences,
    emitScope,
    showToast: api.ui?.showToast,
    onDiscardPendingChats: (pendingChatIds) => {
      for (const id of pendingChatIds) chatNavigationActionsRef.discardPendingChat?.(id)
    },
  })
  const deskActions = createDeskActions({ deskOps })

  function getMessageById(messageId: any) {
    const mid = String(messageId || '').trim()
    if (!mid) return null
    const chat = activeChat() || activeChatFromData()
    const msgs = Array.isArray(chat?.messages) ? chat.messages : []
    return msgs.find((m: any) => String(m?.id || '') === mid) || null
  }

  function getComposerDraft() {
    return readActiveComposerDraft(state)
  }

  // getRunInterjections 读取指定运行当前尚未消费的插话队列投影（只读）。
  function getRunInterjections(runId: string) {
    return readRunInterjectionQueue(state, runId)
  }
  function locateMessageInActiveChat(messageId: any) {
    const mid = String(messageId || '').trim()
    if (!mid) return null
    const kind = activeTargetKind()
    const targetEntity = kind === 'workspace' ? activeWorkspace() : activeRole()
    const targetId = String((targetEntity as any)?.id || '').trim()
    if (!targetId) return null
    const pendingChat =
      kind === 'workspace'
        ? (state as any).pendingWorkspaceChat && String((state as any).pendingWorkspaceChat.workspaceId || '') === targetId
          ? (state as any).pendingWorkspaceChat.chat
          : null
        : state.pendingChat && String(state.pendingChat.roleId || '') === targetId
          ? state.pendingChat.chat
          : null
    const chat = pendingChat || activeChatFromData()
    if (!chat) return null
    const msgs = Array.isArray(chat.messages) ? chat.messages : []
    const targetMessage = msgs.find((m: any) => String(m?.id || '') === mid) || null
    if (!targetMessage) return null
    return { kind, targetId, chat, pendingChat, target: targetMessage }
  }

  const mermaidUi = createMermaidUi({ getState: () => state, assistantRenderer, emitScope })
  const aiServices = createAiServices({
    netRequest: capabilities.net?.request || ((() => Promise.resolve({})) as any),
  })

  const entityEditors = createEntityEditors({
    getState: () => state,
    saveRoleEntity,
    removeRoleEntity,
    saveProviderEntity,
    removeProviderEntity,
    readProviderEntity,
    readRoleEntity,
    onOpenProvidersEditor: () => {
      void settingsControllers.providerPluginController.refreshProviderPlugins(false).catch(() => { /* best-effort plugin refresh */ })
    },
    onOpenPluginProvider: (providerId: string, pluginId: string) => {
      if (pluginId) void settingsControllers.providerPluginController.loadProviderPluginDetailCached(pluginId).catch(() => { /* best-effort detail preload */ })
      if (providerId) void settingsControllers.providerPluginController.refreshProviderPluginAuthStatus(providerId).catch(() => { /* best-effort auth status refresh */ })
    },
    onLoadProviderPluginDetail: (pluginId: string) => {
      if (pluginId) void settingsControllers.providerPluginController.loadProviderPluginDetailCached(pluginId).catch(() => { /* best-effort detail preload */ })
    },
    save: savePreferences,
    emitScope,
    closeModal,
    showToast: api.ui?.showToast,
    pickImageFiles,
    shrinkImageDataUrl: imageUtils.shrinkImageDataUrl,
    filesImages: api.files?.images as any,
    ensureChatLoaded: (rid: string, cid: string) => ensureChatLoaded('role', rid, cid),
    renameRoleChatInStore: async (rid: string, cid: string, title: string) => {
      await updateRoleSessionTitle(capabilities.net?.request || ((() => Promise.resolve({})) as any), { roleId: rid, sessionId: cid, title })
      await reloadRoleSession(rid, cid)
    },
    removeChatInStore: (_kind: 'role', targetId: string, chatId: string) => removeRoleChatEntry(targetId, chatId),
    setRoleActiveChatSelection: (roleId: string, chatId: string) => setActiveRoleChatSelection(roleId, chatId),
    removeLoadedChat,
    sessionWrites,
    onChatDeleted: (kind, targetId, chatId) => {
      sessionWrites.invalidateSession(kind, targetId, chatId)
      projectionPipeline.invalidateSessionIndex(kind, targetId)
      projectionPipeline.invalidateChatSession({ kind, targetId }, chatId)
      void deskOps.cleanupDeskRefsByChatId(chatId)
    },
    onTargetDeleted: (kind, targetId) => {
      sessionWrites.invalidateTarget(kind, targetId)
      projectionPipeline.invalidateSessionIndex(kind, targetId)
      projectionPipeline.invalidateScopeSessions({ kind, targetId })
      void deskOps.cleanupDeskRefsForTarget(kind, targetId)
    },
    cleanupFavoriteRefsForTarget: favOps.cleanupFavoriteRefsForTarget,
    cleanupFavoriteRefsForChat: favOps.cleanupFavoriteRefsForChat,
  })

  function createChatForActiveTarget() {
    if (activeTargetKind() === 'workspace') return workspaceManager.createChatForActiveWorkspace()
    return entityEditors.createChatForActiveTarget()
  }

  function pickChatForActiveTarget(chatId: any) {
    if (activeTargetKind() === 'workspace') return workspaceManager.pickChatForActiveWorkspace(chatId)
    return entityEditors.pickChatForActiveTarget(chatId)
  }

  // ============================================================
  // 7. CHAT OPERATIONS, POLLING & EVENT HANDLERS
  // ============================================================
  const chatOperationsDeps: ChatOperationsDeps & { emitScope: (scope: string) => void } = {
    getState: () => state,
    pickImageFiles,
    netRequest: capabilities.net?.request || ((() => Promise.resolve({})) as any),
    showToast: api.ui?.showToast,
    ensureActiveChatLoaded,
    ensureChatLoaded: (kind: 'role', targetId: string, chatId: string) => ensureChatLoaded(kind, targetId, chatId),
    ensureWorkspaceChatLoaded: (workspaceId: string, roleId: string, chatId: string) =>
      workspaceManager.ensureWorkspaceChatLoaded(workspaceId, roleId, chatId),
    reloadRoleSession,
    reloadWorkspaceSession,
    invalidateChatBody: (scope, chatId) => projectionPipeline.invalidateChatBody(scope, chatId),
    persistActiveChatSelection: (_kind, targetId, chatId) => setActiveRoleChatSelection(targetId, chatId),
    waitForChatSettingsSave,
    loadEditSnapshot,
    persistSessionView: async (kind, targetId, chatId, head, branchId) => {
      const sessionSwitch = capabilities.sessionSwitch
      if (!sessionSwitch?.hasFeature('session.view.patch')) return
      await sessionSwitch.setSessionView({ kind, targetId }, chatId, head, { branchId })
      projectionPipeline.invalidateSessionWindow({ kind, targetId }, chatId)
      projectionPipeline.invalidateChatBody({ kind, targetId }, chatId)
    },
    emitScope,
    scrollToBottomSoon,
    readImageFileAsDataUrl: readFileAsDataUrl,
    runProbe,
    sessionWrites,
    promoteDeskDraft: (pendingChatId: string, chatId: string) => {
      void deskOps.promoteDeskDraft(pendingChatId, chatId)
    },
  }
  const chatOps = createChatOperations(chatOperationsDeps)

  const ebRunEvents = createEbRunEventConsumer({
    getState: () => state,
    emitScope,
    subscribeDirectEvents: (capabilities.host as any)?.directEvents?.subscribe,
  })

  const uiPolling = createUiPolling({
    getState: () => state,
    emitScope,
    subscribeDirectEvents: (capabilities.host as any)?.directEvents?.subscribe,
    onReconnected: (capabilities.host as any)?.directEvents?.onReconnected,
    activeTargetKind,
    activeChatFromData,
    refreshChatIndex: (scope) => projectionPipeline.refreshChatIndex(scope),
    isChatIndexSnapshotCurrent: (scope, snapshot) => projectionPipeline.isChatIndexSnapshotCurrent(scope, snapshot),
    reloadChatBody: (scope, chatId, options) => projectionPipeline.reloadChatBody(scope, chatId, options),
    upsertLoadedChat: (kind, targetId, chat) => upsertLoadedChat(kind, targetId, chat),
    syncWorkspaceChatById: async (workspaceId, roleId, chatId) => {
      const loaded = await reloadWorkspaceSession(workspaceId, roleId, chatId)
      return !!loaded
    },
    refreshWorkspaceChats: async (workspaceId, roleId) => {
      const facts = await workspaceManager.refreshActiveWorkspaceChats(workspaceId, roleId)
      return facts ? { chatVersions: facts.versions } : null
    },
    getEpoch: () => projectionPipeline.versions().epoch,
    sessionWrites,
  })
  const { startUiPollers, stopUiPollers } = uiPolling

  const draftActionsPlaceholder = createDraftActions({ state, emitScope })
  const actionsPlaceholder: Record<string, any> = {
    save: () => savePreferences(),
    scrollToBottomSoon,
    closeModal,
    applyMermaidScaleDom: mermaidUi.applyMermaidScaleDom,
    openMermaidViewer: mermaidUi.openMermaidViewer,
    cancelMermaidDrag: mermaidUi.cancelMermaidDrag,
    onMouseMoveMermaid: mermaidUi.onMouseMoveMermaid,
    onMouseUpMermaid: mermaidUi.onMouseUpMermaid,
    activeRole,
    activeChat,
    activeTargetKind,
    getProvider,
    getRoleById,
    ensureChatsBox: ensureChatsBoxBare,
    clearPendingChat,
    ...draftActionsPlaceholder,
    openProvidersEditor: () => entityEditors.openProvidersEditor(),
    createRole: () => entityEditors.createRole(),
    createChatForActiveTarget: () => createChatForActiveTarget(),
    openRoleEditor: (id: string) => entityEditors.openRoleEditor(id),
    pickChatForActiveTarget: (id: string) => pickChatForActiveTarget(id),
    sendChat: () => chatOps.sendChat(),
    pickDraftImages: () => chatOps.pickDraftImages(),
    addDraftImagesFromFiles: (files: any) => chatOps.addDraftImagesFromFiles(Array.isArray(files) ? files : []),
    stop: () => chatOps.stopSending().catch(() => { /* best-effort cancel */ }),
    clearChatModelOverride: () => {},
    setChatModelOverride: () => {},
    refreshModels: (pid: string, force: boolean) => settingsControllers.modelRefresh.refreshModels(pid, force),
    setSideTab: (_tab: string) => {},
    setActiveRole: (_rid: string) => {},
    setActiveWorkspace: (_wid: string) => {},
    setActiveChat: (_cid: string) => {},
    hydrateRefImages,
  }

  const eventHandlers = createEventHandlers({
    getState: () => state,
    actions: actionsPlaceholder,
    showToast: api.ui?.showToast,
    clipboard: api.clipboard,
  })

  // ============================================================
  // 8. ACTIONS ASSEMBLY
  // ============================================================
  const { actions, chatNavigationActions } = assembleControllerActions({
    state,
    capabilities,
    emit,
    emitScope,
    emitSettings,
    emitEntity,
    savePreferences,
    resetClientPreferences,
    closeModal,
    scrollToBottomSoon,
    currentRenderSafetyPolicy,
    sanitizeSvg,
    pickImageFiles,
    stickerStore,
    settingsControllers,
    favOps,
    deskActions,
    workspaceManager,
    entityEditors,
    chatOps,
    stateAccessors,
    chatSessionTarget,
    isActiveChatSettingsTarget,
    applyChatSettingsAction: chatSessionSettingsBridge.applyChatSettingsAction,
    chatSettingsSaveQueue,
    selectHookPromptForActiveChat: chatSessionSettingsBridge.selectHookPromptForActiveChat,
    aiServices,
    reloadRoleSession,
    reloadWorkspaceSession,
    ensureActiveChatLoaded,
    hydrateSessionIndexScopes,
    loadOlderMessages,
    loadSessionGraph,
    locateMessageInActiveChat,
    hydrateRefImages,
    mermaidUi,
    evCancelMermaidDrag: eventHandlers.cancelMermaidDrag,
    createChatForActiveTarget,
    pickChatForActiveTarget,
    prewarmRenderCache: (request: { sessionKey?: unknown; messages?: unknown }) => renderPrewarm.prewarm(request),
  })
  chatNavigationActionsRef = chatNavigationActions

  // ============================================================
  // 9. LIFECYCLE (INIT / DISPOSE) & CONTROLLER EXPORT
  // ============================================================
  async function init(options?: { businessAvailable?: boolean }) {
    disposed = false
    await ensureRenderer().catch(() => { /* renderer initializes lazily on demand */ })
    if (options?.businessAvailable === false) {
      state.data = await loadClientPreferencesShell()
      state.draft.activeRoleId = String(state.data?.ui?.activeRoleId || '')
      ;(state.draft as any).activeWorkspaceId = String((state.data as any)?.ui?.activeWorkspaceId || '')
      const targetKind = String((state.data as any)?.ui?.activeTargetKind || 'role').trim()
      state.draft.activeTargetKind = targetKind === 'workspace' ? 'workspace' : 'role'
      state.loading = false
      activateComposerDraftForCurrentSession(state)
      emitScope(refreshScopes.appData())
      return
    }
    await load()
    void settingsControllers.modelGroupsController.refreshModelGroups(false).catch(() => { /* background preload */ })
    void settingsControllers.providerCapabilitiesController.loadProviderCapabilities(false).catch(() => { /* background preload */ })
    void settingsControllers.providerPluginController.refreshProviderPlugins(false).catch(() => { /* background preload */ })
    ebRunEvents.start()
    await restoreActiveEbRoleRuns()
    startUiPollers()
    emitScope(refreshScopes.appData())
  }

  function dispose() {
    disposed = true
    chatSettingsSaveQueue.abort()
    ebRunEvents.stop()
    runProbe.stop()
    stopUiPollers()
    settingsControllers.dispose()
    renderPrewarm.dispose()
    uiCore.dispose()
  }

  const controller: AiChatController = {
    capabilities,
    defaults: {
      mermaidFixSystemPrompt: DEFAULT_MERMAID_FIX_SYSTEM_PROMPT,
      chatTitleNamingSystemPrompt: DEFAULT_CHAT_TITLE_NAMING_SYSTEM_PROMPT,
      stickerNamingSystemPrompt: DEFAULT_STICKER_NAMING_SYSTEM_PROMPT,
    },
    getState: getControllerState,
    getSnapshot: () => getVer(),
    subscribe,
    getScopeVer,
    subscribeScope,
    emitScope,
    getMessageById,
    getComposerDraft,
    getRunInterjections,
    fmtTime,
    activeRole,
    activeChat,
    getProvider,
    renderAssistantInto,
    actions,
    dispose,
  }

  return { controller, init }
}

// Action surface assembly for createAiChatControllerV2.
import type { AiChatCapabilities } from '../gateway/capabilities'
import type { AiChatAssistService } from '../protocol/aiChatProtocol'
import type { SessionIndexScope } from '../storage/splitProjectionCache'
import { saveEntityOrder } from './entityOrderBridge'
import { createAppearanceActions } from './actions/appearanceActions'
import { createPerfLogActions } from './actions/perfLogActions'
import { createRequestRecordViewActions } from './actions/requestRecordViewActions'
import { createAiServiceActions } from './actions/aiServiceActions'
import { createStickerActions } from './actions/stickerActions'
import { createWallpaperActions } from './actions/wallpaperActions'
import { createFavoriteActions } from './actions/favoriteActions'
import { createEntityActions } from './actions/entityActions'
import { createToolActions } from './actions/toolActions'
import { createModelActions } from './actions/modelActions'
import { createAccessActions } from './actions/accessActions'
import { createRelayActions } from './actions/relayActions'
import { createLibraryActions } from './actions/libraryActions'
import { createChatNavigationActions } from './actions/chatNavigationActions'
import { createChatInteractionActions } from './actions/chatInteractionActions'
import { createViewerActions } from './actions/viewerActions'
import type { ControllerSettingsControllers } from './controllerSettingsControllers'

export function assembleControllerActions(deps: {
  state: any
  capabilities: AiChatCapabilities
  emit: () => void
  emitScope: (scope: string) => void
  emitSettings: () => void
  emitEntity: (domain: string) => () => void
  savePreferences: (options?: { explicitReset?: boolean }) => Promise<void>
  resetClientPreferences: () => Promise<void>
  closeModal: () => void
  scrollToBottomSoon: () => void
  currentRenderSafetyPolicy: () => 'original' | 'baseline' | 'unsafe'
  sanitizeSvg: (raw: string, policy?: any) => string
  pickImageFiles?: (maxCount?: number) => Promise<any[]>
  stickerStore: any
  settingsControllers: ControllerSettingsControllers
  favOps: any
  deskActions: Record<string, any>
  workspaceManager: any
  entityEditors: any
  chatOps: any
  stateAccessors: any
  chatSessionTarget: any
  isActiveChatSettingsTarget: (target: any) => boolean
  applyChatSettingsAction: any
  chatSettingsSaveQueue: any
  selectHookPromptForActiveChat: any
  aiServices: any
  reloadRoleSession: (roleId: any, sessionId: any) => Promise<any>
  reloadWorkspaceSession: (workspaceId: any, roleId: any, sessionId: any) => Promise<any>
  ensureActiveChatLoaded: () => Promise<any>
  hydrateSessionIndexScopes: (scopes: SessionIndexScope[]) => Promise<boolean>
  loadOlderMessages: () => Promise<boolean>
  loadSessionGraph: () => Promise<any>
  locateMessageInActiveChat: (messageId: any) => any
  hydrateRefImages: (root: any) => void
  mermaidUi: any
  evCancelMermaidDrag: () => void
  createChatForActiveTarget: () => any
  pickChatForActiveTarget: (chatId: any) => any
  prewarmRenderCache: (request: { sessionKey?: unknown; messages?: unknown }) => void
}) {
  const {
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
    applyChatSettingsAction,
    chatSettingsSaveQueue,
    selectHookPromptForActiveChat,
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
    evCancelMermaidDrag,
    createChatForActiveTarget,
    pickChatForActiveTarget,
    prewarmRenderCache,
  } = deps

  const api = capabilities
  const {
    hookPromptLibraryController,
    placeholderLibraryController,
    systemPluginController,
    providerPluginController,
    modelRefresh,
    modelGroupsController,
    toolCatalog,
    installSourceClient,
    toolWorkDirectory,
    modelRequestConfigController,
    conversationImageConfigController,
    toolAutoAsyncConfigController,
    toolParallelLimitConfigController,
    requestRecordsController,
    accessSettingsController,
    relaySettingsController,
    promptLibraryActions,
    taskTreeActions,
  } = settingsControllers

  const appearanceActions = createAppearanceActions({
    state,
    emit: emitSettings,
    emitScope,
    saveMeta: savePreferences,
    showToast: api.ui?.showToast,
    currentRenderSafetyPolicy,
  })
  const perfLogActions = createPerfLogActions({
    state,
    emitScope,
    saveMeta: savePreferences,
    showToast: api.ui?.showToast,
  })
  const requestRecordViewActions = createRequestRecordViewActions({
    state,
    emitScope,
    saveMeta: savePreferences,
  })
  const aiServiceActionSet = createAiServiceActions({
    state,
    emit: emitSettings,
    emitScope,
    saveAssistConfig: (service: AiChatAssistService, config: Record<string, any>) => {
      const setter = api.assistConfig?.set
      if (!setter) return Promise.reject(new Error('当前宿主不支持 AI 微服务配置写入'))
      return setter(service, config)
    },
  })
  const stickerActions = createStickerActions({
    state,
    emit: emitSettings,
    showToast: api.ui?.showToast,
    pickImageFiles,
    addStickerInternal: stickerStore.addStickerInternal,
    createStickerCategoryInternal: stickerStore.createStickerCategoryInternal,
    deleteStickerCategoryInternal: stickerStore.deleteStickerCategoryInternal,
    deleteStickerInternal: stickerStore.deleteStickerInternal,
    renameStickerInternal: stickerStore.renameStickerInternal,
    reorderStickerCategoriesInternal: stickerStore.reorderStickerCategoriesInternal,
    reorderStickersInternal: stickerStore.reorderStickersInternal,
    loadStickersFromSource: stickerStore.loadStickersFromSource,
    setStickersEnabled: stickerStore.setStickersEnabled,
  })
  const wallpaperActions = createWallpaperActions({
    state,
    emit: emitSettings,
    emitScope,
    saveMeta: savePreferences,
    showToast: api.ui?.showToast,
    pickImageFiles,
    writeImageBase64: api.files?.images?.writeBase64 as any,
    deleteImage: api.files?.images?.delete as any,
  })
  const favoriteActions = createFavoriteActions({ favOps })

  async function reorderRoles(roleIds: string[]) {
    const request = capabilities.net?.request
    if (typeof request !== 'function') throw new Error('业务请求通道不可用')
    await saveEntityOrder(request, 'roles', roleIds)
  }
  async function reorderProviders(providerIds: string[]) {
    const request = capabilities.net?.request
    if (typeof request !== 'function') throw new Error('业务请求通道不可用')
    await saveEntityOrder(request, 'providers', providerIds)
  }

  const entityActions = createEntityActions({
    state,
    emitScope,
    saveMeta: savePreferences,
    showToast: api.ui?.showToast,
    getProvider: stateAccessors.getProvider,
    closeModal,
    reorderRoles,
    reorderProviders,
    moveWorkspace: workspaceManager.moveWorkspace,
    openProvidersEditor: entityEditors.openProvidersEditor,
    openProviderInlineEditor: entityEditors.openProviderInlineEditor,
    saveProviderInlineEditor: entityEditors.saveProviderInlineEditor,
    createProvider: entityEditors.createProvider,
    deleteProvider: entityEditors.deleteProvider,
    openRoleEditor: entityEditors.openRoleEditor,
    openRoleEditorInPlace: entityEditors.openRoleEditorInPlace,
    createRole: entityEditors.createRole,
    createRoleInPlace: entityEditors.openNewRoleEditorInPlace,
    saveRoleEditor: entityEditors.saveRoleEditor,
    deleteRole: entityEditors.deleteRole,
    openWorkspaceEditor: workspaceManager.openWorkspaceEditor,
    openWorkspaceEditorInPlace: workspaceManager.openWorkspaceEditorInPlace,
    openNewWorkspaceEditor: workspaceManager.openNewWorkspaceEditor,
    createWorkspaceInPlace: workspaceManager.openNewWorkspaceEditorInPlace,
    saveWorkspaceEditor: workspaceManager.saveWorkspaceEditor,
    deleteWorkspaceEditor: workspaceManager.deleteWorkspaceEditor,
    addWorkspaceDirectory: workspaceManager.addWorkspaceDirectory,
    removeWorkspaceDirectory: workspaceManager.removeWorkspaceDirectory,
    setWorkspaceDirectoryField: workspaceManager.setWorkspaceDirectoryField,
    setWorkspaceRoleRegistered: workspaceManager.setWorkspaceRoleRegistered,
    setWorkspaceIconSvg: workspaceManager.setWorkspaceIconSvg,
    pickWorkspaceIconImage: workspaceManager.pickWorkspaceIconImage,
    clearWorkspaceIcon: workspaceManager.clearWorkspaceIcon,
    refreshWorkspacePromptPreview: workspaceManager.refreshWorkspacePromptPreview,
    pickRoleAvatarImage: entityEditors.pickRoleAvatarImage,
    clearRoleAvatarImage: entityEditors.clearRoleAvatarImage,
    renameChatTitle: entityEditors.renameChatTitle,
    renameWorkspaceChatTitle: workspaceManager.renameWorkspaceChatTitle,
    deleteChatForRole: entityEditors.deleteChatForRole,
    deleteChatForWorkspace: workspaceManager.deleteChatForWorkspace,
  })

  const toolActions = createToolActions({
    state,
    emit: emitEntity('tools'),
    showToast: api.ui?.showToast,
    refreshTools: toolCatalog.refreshTools,
    moveTool: toolCatalog.moveTool,
    openToolConfig: toolCatalog.openToolConfig,
    closeToolConfig: toolCatalog.closeToolConfig,
    showToolWorkDirectoryView: toolCatalog.showToolWorkDirectoryView,
    setToolConfigValue: toolCatalog.setToolConfigValue,
    removeToolConfigValue: toolCatalog.removeToolConfigValue,
    setToolPromptDescriptionDraft: toolCatalog.setToolPromptDescriptionDraft,
    resetToolPromptDescriptionDraftToDefault: toolCatalog.resetToolPromptDescriptionDraftToDefault,
    setToolCapabilityGrant: toolCatalog.setToolCapabilityGrant,
    selectConfigFile: toolCatalog.selectConfigFile,
    setConfigFileDraft: toolCatalog.setConfigFileDraft,
    addConfigFile: toolCatalog.addConfigFile,
    removeConfigFile: toolCatalog.removeConfigFile,
    saveSelectedToolConfig: toolCatalog.saveSelectedToolConfig,
    installTool: toolCatalog.installTool,
    updateTool: toolCatalog.updateTool,
    importToolPackage: toolCatalog.importToolPackage,
    importToolFolder: toolCatalog.importToolFolder,
    cancelToolInstall: toolCatalog.cancelToolInstall,
    syncToolInstallStates: toolCatalog.syncToolInstallStates,
    setToolInstallTerminalListener: toolCatalog.setInstallTerminalListener,
    getInstallSource: installSourceClient.get,
    setInstallSource: installSourceClient.set,
    getSources: installSourceClient.listSources,
    addSource: installSourceClient.addSource,
    updateSource: installSourceClient.updateSource,
    removeSource: installSourceClient.removeSource,
  })

  const modelActions = createModelActions({
    refreshModelRequestConfig: modelRequestConfigController.refreshModelRequestConfig,
    setModelRequestConfigDraft: modelRequestConfigController.setModelRequestConfigDraft,
    resetModelRequestConfigDraftToDefaults: modelRequestConfigController.resetModelRequestConfigDraftToDefaults,
    saveModelRequestConfig: modelRequestConfigController.saveModelRequestConfig,
    refreshConversationImageConfig: conversationImageConfigController.refreshConversationImageConfig,
    setConversationImageConfigDraft: conversationImageConfigController.setConversationImageConfigDraft,
    resetConversationImageConfigDraftToDefaults: conversationImageConfigController.resetConversationImageConfigDraftToDefaults,
    saveConversationImageConfig: conversationImageConfigController.saveConversationImageConfig,
    refreshToolAutoAsyncConfig: toolAutoAsyncConfigController.refreshToolAutoAsyncConfig,
    setToolAutoAsyncConfigDraft: toolAutoAsyncConfigController.setToolAutoAsyncConfigDraft,
    resetToolAutoAsyncConfigDraftToDefaults: toolAutoAsyncConfigController.resetToolAutoAsyncConfigDraftToDefaults,
    saveToolAutoAsyncConfig: toolAutoAsyncConfigController.saveToolAutoAsyncConfig,
    refreshToolParallelLimitConfig: toolParallelLimitConfigController.refreshToolParallelLimitConfig,
    setToolParallelLimitConfigDraft: toolParallelLimitConfigController.setToolParallelLimitConfigDraft,
    resetToolParallelLimitConfigDraftToDefaults: toolParallelLimitConfigController.resetToolParallelLimitConfigDraftToDefaults,
    saveToolParallelLimitConfig: toolParallelLimitConfigController.saveToolParallelLimitConfig,
    refreshModelGroups: modelGroupsController.refreshModelGroups,
    saveModelGroups: modelGroupsController.saveModelGroups,
    moveModelGroup: modelGroupsController.moveModelGroup,
    createModelGroup: modelGroupsController.createModelGroup,
    deleteModelGroup: modelGroupsController.deleteModelGroup,
    setModelGroupField: modelGroupsController.setModelGroupField,
    createModelGroupModel: modelGroupsController.createModelGroupModel,
    deleteModelGroupModel: modelGroupsController.deleteModelGroupModel,
    setModelGroupModelField: modelGroupsController.setModelGroupModelField,
    createModelGroupMember: modelGroupsController.createModelGroupMember,
    deleteModelGroupMember: modelGroupsController.deleteModelGroupMember,
    setModelGroupMemberField: modelGroupsController.setModelGroupMemberField,
    refreshModels: modelRefresh.refreshModels,
  })

  const accessActions = createAccessActions({ accessSettingsController })
  const relayActions = createRelayActions({ relaySettingsController })
  const libraryActions = createLibraryActions({
    refreshHookPromptLibrary: hookPromptLibraryController.refreshHookPromptLibrary,
    persistHookPromptLibrary: hookPromptLibraryController.persistHookPromptLibrary,
    reorderHookPromptPresetOrder: hookPromptLibraryController.reorderHookPromptPresetOrder,
    refreshPlaceholderLibrary: placeholderLibraryController.refreshPlaceholderLibrary,
    persistPlaceholderLibrary: placeholderLibraryController.persistPlaceholderLibrary,
    reorderPlaceholders: placeholderLibraryController.reorderPlaceholders,
    refreshPlaceholderPreview: placeholderLibraryController.refreshPlaceholderPreview,
    refreshPlaceholderDependencyTree: placeholderLibraryController.refreshPlaceholderDependencyTree,
    loadRolePlaceholderDependencyTree: placeholderLibraryController.loadRolePlaceholderDependencyTree,
    refreshSystemPlugins: systemPluginController.refreshSystemPlugins,
    moveSystemPlugin: systemPluginController.moveSystemPlugin,
    openSystemPlugin: systemPluginController.openSystemPlugin,
    saveSystemPluginConfig: systemPluginController.saveSystemPluginConfig,
    refreshAvailableSystemPluginPlaceholderInterfaces:
      systemPluginController.refreshAvailableSystemPluginPlaceholderInterfaces,
    createPlaceholderFromSystemPlugin: systemPluginController.createPlaceholderFromSystemPlugin,
    setSystemPluginEnabled: systemPluginController.setSystemPluginEnabled,
    cancelSystemPluginInstall: systemPluginController.cancelSystemPluginInstall,
    syncSystemPluginInstallStates: systemPluginController.syncSystemPluginInstallStates,
    setSystemPluginInstallTerminalListener: systemPluginController.setInstallTerminalListener,
    installSystemPluginAction: systemPluginController.installSystemPluginAction,
    updateSystemPluginAction: systemPluginController.updateSystemPluginAction,
    importSystemPluginPackage: systemPluginController.importSystemPluginPackage,
    importSystemPluginFolder: systemPluginController.importSystemPluginFolder,
    refreshProviderPlugins: providerPluginController.refreshProviderPlugins,
    moveProviderPlugin: providerPluginController.moveProviderPlugin,
    openProviderPlugin: providerPluginController.openProviderPlugin,
    loadProviderPluginDetailCached: providerPluginController.loadProviderPluginDetailCached,
    setProviderPluginEnabled: providerPluginController.setProviderPluginEnabled,
    installProviderPluginAction: providerPluginController.installProviderPluginAction,
    updateProviderPluginAction: providerPluginController.updateProviderPluginAction,
    importProviderPluginPackage: providerPluginController.importProviderPluginPackage,
    importProviderPluginFolder: providerPluginController.importProviderPluginFolder,
    cancelProviderPluginInstall: providerPluginController.cancelProviderPluginInstall,
    syncProviderPluginInstallStates: providerPluginController.syncProviderPluginInstallStates,
    setProviderPluginInstallTerminalListener: providerPluginController.setInstallTerminalListener,
    refreshProviderPluginAuthStatus: providerPluginController.refreshProviderPluginAuthStatus,
    startProviderPluginAuth: providerPluginController.startProviderPluginAuth,
    pollProviderPluginAuth: providerPluginController.pollProviderPluginAuth,
    cancelProviderPluginAuth: providerPluginController.cancelProviderPluginAuth,
    selectProviderPluginAuthAccount: providerPluginController.selectProviderPluginAuthAccount,
    logoutProviderPluginAuth: providerPluginController.logoutProviderPluginAuth,
    selectHookPromptForActiveChat,
  })

  const chatNavigationActions = createChatNavigationActions({
    state,
    emitScope,
    saveMeta: savePreferences,
    ensureActiveChatLoaded,
    ensureChatsBoxBare: stateAccessors.ensureChatsBoxBare,
    setActiveWorkspace: workspaceManager.setActiveWorkspace,
    setWorkspaceRole: workspaceManager.setWorkspaceRole,
    createChatForActiveTarget,
    createChatForRole: entityEditors.createChatForRole,
    createChatForWorkspaceRole: workspaceManager.createChatForWorkspaceRole,
    pickChatForActiveTarget,
    pickDraftImages: chatOps.pickDraftImages,
    addDraftImagesFromFiles: chatOps.addDraftImagesFromFiles,
  })

  const chatInteractionActions = createChatInteractionActions({
    state,
    emitScope,
    showToast: api.ui?.showToast,
    sendChat: chatOps.sendChat,
    stopSending: chatOps.stopSending,
    removeRunInterjection: chatOps.removeRunInterjection,
    clearRunInterjections: chatOps.clearRunInterjections,
    regenerateAssistantMessage: chatOps.regenerateAssistantMessage,
    replyFromUserMessage: chatOps.replyFromUserMessage,
    createParallelBranchFromAssistantMessage: chatOps.createParallelBranchFromAssistantMessage,
    switchBranchByAssistantSibling: chatOps.switchBranchByAssistantSibling,
    setActiveBranch: chatOps.setActiveBranch,
    submitToolConfirmationDecision: chatOps.submitToolConfirmationDecision,
    deleteMessage: chatOps.deleteMessage,
    deleteMessageSubtree: chatOps.deleteMessageSubtree,
    editMessage: chatOps.editMessage,
    editMessageBlock: chatOps.editMessageBlock,
    deleteMessageBlock: chatOps.deleteMessageBlock,
    cleanMessageReasoning: chatOps.cleanMessageReasoning,
    cleanSessionReasoning: chatOps.cleanSessionReasoning,
    captureChatSettingsTarget: chatSessionTarget.captureChatSettingsTarget,
    currentChatForSettingsTarget: chatSessionTarget.currentChatForSettingsTarget,
    isActiveChatSettingsTarget,
    applyChatSettingsAction,
    isChatModelActionPending: (target: any) => chatSettingsSaveQueue.isTargetActionPending(target, 'model'),
    aiGenerateChatTitle: aiServices.aiGenerateChatTitle,
    aiGenerateStickerName: aiServices.aiGenerateStickerName,
    reloadRoleSession,
    reloadWorkspaceSession,
    ensureWorkspaceChatLoaded: workspaceManager.ensureWorkspaceChatLoaded,
    loadStickersFromSource: stickerStore.loadStickersFromSource,
  })

  const viewerActions = createViewerActions({
    state,
    emitScope,
    showToast: api.ui?.showToast,
    activeChatFromData: stateAccessors.activeChatFromData,
    sanitizeSvg,
    currentRenderSafetyPolicy,
    locateMessageInActiveChat,
    aiFixMermaidInMessage: aiServices.aiFixMermaidInMessage,
    reloadRoleSession,
    reloadWorkspaceSession,
  })

  const actions: Record<string, any> = {
    emit,
    hydrateSessionIndexScopes: (scopes: SessionIndexScope[]) => hydrateSessionIndexScopes(scopes),
    refreshWorkspaceSessionList: (workspaceId: string, roleId: string) =>
      workspaceManager.refreshActiveWorkspaceChats(workspaceId, roleId),
    ...appearanceActions,
    ...perfLogActions,
    ...deskActions,
    ...chatNavigationActions,
    ...aiServiceActionSet,
    ...stickerActions,
    ...wallpaperActions,
    ...favoriteActions,
    ...entityActions,
    ...toolActions,
    ...toolWorkDirectory,
    ...requestRecordsController,
    ...requestRecordViewActions,
    ...modelActions,
    ...accessActions,
    ...relayActions,
    ...libraryActions,
    ...promptLibraryActions,
    ...taskTreeActions,
    ...chatInteractionActions,
    ...viewerActions,
    // UI event bridge
    hydrateRefImages,
    applyMermaidScaleDom: mermaidUi.applyMermaidScaleDom,
    renderMermaidModalDom: mermaidUi.renderMermaidModalDom,
    cancelMermaidDrag: evCancelMermaidDrag,
    onMouseMoveMermaid: mermaidUi.onMouseMoveMermaid,
    onMouseUpMermaid: mermaidUi.onMouseUpMermaid,
    // Internal helpers exposed as actions for eventHandlers
    save: savePreferences,
    resetClientPreferences,
    loadOlderMessages,
    loadSessionGraph,
    scrollToBottomSoon,
    activeRole: stateAccessors.activeRole,
    activeChat: stateAccessors.activeChat,
    activeWorkspace: stateAccessors.activeWorkspace,
    getProvider: stateAccessors.getProvider,
    getRoleById: stateAccessors.getRoleById,
    getWorkspaceById: stateAccessors.getWorkspaceById,
    ensureChatsBox: stateAccessors.ensureChatsBox,
    ensureWorkspaceChatsBox: stateAccessors.ensureWorkspaceChatsBoxBare,
    clearPendingChat: stateAccessors.clearPendingChat,
    clearPendingWorkspaceChat: stateAccessors.clearPendingWorkspaceChat,
    openProvidersEditor: entityEditors.openProvidersEditor,
    openNewRoleEditor: entityEditors.openNewRoleEditor,
    openNewWorkspaceEditorRaw: () => workspaceManager.openNewWorkspaceEditor(),
    openRoleEditorRaw: (rid: string) => entityEditors.openRoleEditor(rid),
    openWorkspaceEditorRaw: (wid: string) => workspaceManager.openWorkspaceEditor(wid),
    createChatForActiveTargetRaw: () => createChatForActiveTarget(),
    pickChatForActiveTargetRaw: (cid: string) => pickChatForActiveTarget(cid),
    prewarmRenderCache,
  }

  return { actions, chatNavigationActions }
}

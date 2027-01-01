import * as React from 'react'
import { useEvent } from '../hooks/useEvent'
import { useSidebarResize } from '../hooks/useSidebarResize'
import type { FavoriteFolderLevelEntry, FavoriteFolderLevelFolder } from '../../domain/favoriteFolderLevel'
import { runningSessionChatRef, type RunningSessionEntry } from '../../domain/runningSessions'
import type { DeskEntry } from '../../domain/desks'
import { ACTIVE_DESK_UI_KEY, activeDeskSpace, normalizeSessionDesks } from '../../domain/deskSpaces'
import { addDeskDraft, getDeskDraftsForDesk, removeDeskDraft, type DeskDraft } from '../../domain/deskDrafts'
import { nextDeskRootAppendOrder } from '../../domain/deskUnified'
import { getRememberedEntityRoute, rememberEntityRoute } from '../../domain/entityBrowserMemory'
import { homeRouteRootTab, resolveHomeRoute, type HomeRootTab, type HomeRoute } from '../../domain/homeNavigation'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import type { SidebarPanelId } from '../../domain/sidebarLayout'
import { getSidebarSlotTab, setSidebarSlotTab } from '../../domain/sidebarNavigationMemory'
import { sameStringSet, type useWorkspaceDisplaySettings } from './useWorkspaceDisplaySettings'

const EMPTY_RUNNING_SESSIONS: readonly RunningSessionEntry[] = []

type DisplaySettings = ReturnType<typeof useWorkspaceDisplaySettings>

export function useWorkspaceNavigationProps(params: {
  controller: any
  data: any
  display: DisplaySettings
  domainVersion: string
  page: 'chat' | 'settings'
  setPage: React.Dispatch<React.SetStateAction<'chat' | 'settings'>>
  effectiveCenterView: 'chat' | 'home'
  isHomeView: boolean
  setCenterView: React.Dispatch<React.SetStateAction<'auto' | 'chat' | 'home'>>
  entityBrowserOpen: boolean
  setEntityBrowserOpen: React.Dispatch<React.SetStateAction<boolean>>
  entityBrowserRoute: HomeRoute
  setEntityBrowserRoute: React.Dispatch<React.SetStateAction<HomeRoute>>
  onEntityBrowserRouteChange: (next: HomeRoute) => void
  transparentChatBg: boolean
  canCreateChat: boolean
  chatTree: any
  chatNav: any
  sessionPickers: any
  switchSession: (chatId: any, options?: { force?: boolean }) => void
  chatSwitch: any
  activeChatId: string
  activeRoleId: string
  setFavoritesOpen: React.Dispatch<React.SetStateAction<boolean>>
  setRunningSessionsOpen: React.Dispatch<React.SetStateAction<boolean>>
  jumpToRunningSession: (entry: RunningSessionEntry) => void
  runningSessions: RunningSessionEntry[]
  chatSessionRunNotices: any
  clearChatSessionRunNotice: (kind: any, targetId: string, chatId: string) => void
  chatSessionRunIndicatorKind: any
  favHooks: any
  favoriteFolderNav: any
  favoriteLevel: any
}) {
  const {
    controller,
    data,
    display,
    domainVersion,
    page,
    setPage,
    effectiveCenterView,
    isHomeView,
    setCenterView,
    entityBrowserOpen,
    setEntityBrowserOpen,
    entityBrowserRoute,
    setEntityBrowserRoute,
    onEntityBrowserRouteChange,
    transparentChatBg,
    canCreateChat,
    chatTree,
    chatNav,
    sessionPickers,
    switchSession,
    chatSwitch,
    activeChatId,
    activeRoleId,
    setFavoritesOpen,
    setRunningSessionsOpen,
    jumpToRunningSession,
    runningSessions,
    chatSessionRunNotices,
    clearChatSessionRunNotice,
    chatSessionRunIndicatorKind,
    favHooks,
    favoriteFolderNav,
    favoriteLevel,
  } = params

  const { roles, workspaces, providers, topbarOpacity, topbarBlur, formatModelRefText, deskHoverShowsRoleIcon, favoriteHoverShowsRoleIcon, sidebarLayout, leftSidebarPanels, rightSidebarPanels } = display
  const { treeOpen, setTreeOpen } = chatTree
  const { openPluginSettings, onChatContextMenu } = sessionPickers

  const sidebarResizeLeft = useSidebarResize({ side: 'left', onCommit: (w) => controller.actions.setSidebarWidth?.('left', w) })
  const sidebarResizeRight = useSidebarResize({ side: 'right', onCommit: (w) => controller.actions.setSidebarWidth?.('right', w) })
  const [sidebarTabVersion, setSidebarTabVersion] = React.useState(0)
  const leftSidebarTab = getSidebarSlotTab('left', leftSidebarPanels) || 'desk'
  const rightSidebarTab = getSidebarSlotTab('right', rightSidebarPanels) || 'desk'
  const onChangeLeftSidebarTab = useEvent((tab: SidebarPanelId) => {
    setSidebarSlotTab('left', tab)
    setSidebarTabVersion((value) => value + 1)
  })
  const onChangeRightSidebarTab = useEvent((tab: SidebarPanelId) => {
    setSidebarSlotTab('right', tab)
    setSidebarTabVersion((value) => value + 1)
  })

  const openRunningSession = useEvent((entry: RunningSessionEntry) => {
    jumpToRunningSession(entry)
    setRunningSessionsOpen(false)
    setPage('chat')
    setCenterView('chat')
  })

  const prevRunningDeskChatIdsRef = React.useRef<Set<string>>(new Set())
  const runningDeskChatIds = React.useMemo(() => {
    const next = new Set(runningSessions.map((it) => String(it.sessionId || '')).filter(Boolean))
    if (sameStringSet(prevRunningDeskChatIdsRef.current, next)) return prevRunningDeskChatIdsRef.current
    prevRunningDeskChatIdsRef.current = next
    return next
  }, [runningSessions])

  const prevWaitingConfirmationKeysRef = React.useRef<Set<string>>(new Set())
  const waitingConfirmationSessionKeys = React.useMemo(() => {
    const next = new Set(runningSessions.filter((it) => it.statusKey === 'waiting_confirmation').map((it) => it.key))
    if (sameStringSet(prevWaitingConfirmationKeysRef.current, next)) return prevWaitingConfirmationKeysRef.current
    prevWaitingConfirmationKeysRef.current = next
    return next
  }, [runningSessions])

  const hydrateEntityRoute = useEvent((route: HomeRoute) => {
    if (route.kind === 'role-sessions') {
      void controller?.actions?.hydrateSessionIndexScopes?.([{ kind: 'role', targetId: route.roleId }])
      return
    }
    if (route.kind === 'workspace-role-sessions') {
      const targetId = workspaceRoleTargetId(route.workspaceId, route.roleId)
      if (!targetId) return
      void (async () => {
        const loaded = await controller?.actions?.hydrateSessionIndexScopes?.([
          { kind: 'workspace', targetId },
        ])
        if (!loaded) {
          await controller?.actions?.refreshWorkspaceSessionList?.(route.workspaceId, route.roleId)
        }
      })().catch(() => {})
    }
  })

  const openEntityBrowserForTab = useEvent((tab: HomeRootTab) => {
    if (page !== 'chat') setPage('chat')
    const resolved = resolveHomeRoute(getRememberedEntityRoute(tab), roles, workspaces)
    rememberEntityRoute(resolved)
    setEntityBrowserRoute(resolved)
    hydrateEntityRoute(resolved)
    setEntityBrowserOpen(true)
  })

  const onOpenHome = useEvent(() => {
    setEntityBrowserOpen(false)
    if (page !== 'chat') setPage('chat')
    if (effectiveCenterView !== 'home') setCenterView('home')
    const scopes = roles
      .slice(0, 6)
      .map((role: any) => String(role?.id || '').trim())
      .filter(Boolean)
      .map((targetId: string) => ({ kind: 'role' as const, targetId }))
    if (scopes.length) {
      void controller?.actions?.hydrateSessionIndexScopes?.(scopes)
    }
  })
  const onOpenRoles = useEvent(() => openEntityBrowserForTab('roles'))
  const onOpenWorkspaces = useEvent(() => openEntityBrowserForTab('workspaces'))
  const onOpenRoleInModal = useEvent((roleId: string) => {
    const rid = String(roleId || '').trim()
    if (!rid) return
    if (page !== 'chat') setPage('chat')
    const target = resolveHomeRoute({ kind: 'role-sessions', roleId: rid }, roles, workspaces)
    rememberEntityRoute(target)
    setEntityBrowserRoute(target)
    hydrateEntityRoute(target)
    setEntityBrowserOpen(true)
  })
  const onOpenWorkspaceInModal = useEvent((workspaceId: string) => {
    const wid = String(workspaceId || '').trim()
    if (!wid) return
    if (page !== 'chat') setPage('chat')
    const target = resolveHomeRoute({ kind: 'workspace-roles', workspaceId: wid }, roles, workspaces)
    rememberEntityRoute(target)
    setEntityBrowserRoute(target)
    setEntityBrowserOpen(true)
  })
  const onCloseEntityBrowser = useEvent(() => setEntityBrowserOpen(false))
  const onOpenFavorites = useEvent(() => setFavoritesOpen(true))
  const onCloseFavorites = useEvent(() => setFavoritesOpen(false))
  const onOpenRunningSessions = useEvent(() => setRunningSessionsOpen(true))
  const onCloseRunningSessions = useEvent(() => setRunningSessionsOpen(false))

  const appendCreatedPendingToDesk = useEvent((created: any) => {
    if (!created?.pendingChatId) return
    const stateData = controller.getState()?.data as any
    const sessionDesks = normalizeSessionDesks(stateData?.desks)
    const activeDesk = activeDeskSpace(sessionDesks, stateData?.ui?.[ACTIVE_DESK_UI_KEY])
    addDeskDraft({
      pendingChatId: created.pendingChatId,
      deskId: activeDesk.id,
      targetKind: created.targetKind,
      targetId: created.targetId,
      roleId: created.roleId,
      title: created.title,
      order: nextDeskRootAppendOrder(activeDesk, getDeskDraftsForDesk(activeDesk.id)),
    })
    chatSwitch.clearRequested()
    setEntityBrowserOpen(false)
    setPage('chat')
    setCenterView('chat')
  })

  const onCreateChat = useEvent(async () => {
    const created = await controller.actions.createChat?.()
    appendCreatedPendingToDesk(created)
  })
  const onQuickCreateRoleSession = useEvent(async (roleId: string) => {
    const created = await controller.actions.createChatForRole?.(roleId)
    appendCreatedPendingToDesk(created)
  })
  const onQuickStartPrompt = useEvent(async (roleId: string, promptText: string) => {
    const text = String(promptText || '').trim()
    if (!text) return
    const created = await controller.actions.createChatForRole?.(roleId)
    if (!created) return
    appendCreatedPendingToDesk(created)
    controller.actions.setComposerInputExternal?.(text)
    controller.actions.send?.()
  })
  const onQuickCreateWorkspaceRoleSession = useEvent(async (workspaceId: string, roleId: string) => {
    const created = await controller.actions.createChatForWorkspaceRole?.(workspaceId, roleId)
    appendCreatedPendingToDesk(created)
  })
  const onToggleTree = useEvent(() => setTreeOpen((v: boolean) => !v))
  const onOpenProviders = useEvent(() => controller.actions.openProviders?.())

  const entityBrowserTab = homeRouteRootTab(entityBrowserRoute)

  const navControlsProps = React.useMemo(
    () => ({
      isHome: isHomeView,
      entityBrowserOpen,
      entityBrowserTab,
      canCreateChat,
      treeOpen,
      chatNav,
      onOpenHome,
      onOpenRoles,
      onOpenWorkspaces,
      onOpenFavorites,
      onOpenRunningSessions,
      onCreateChat,
      onToggleTree,
      onOpenProviders,
      onOpenSettings: openPluginSettings,
      onSwitchChat: switchSession,
    }),
    [
      isHomeView,
      entityBrowserOpen,
      entityBrowserTab,
      canCreateChat,
      treeOpen,
      chatNav,
      onOpenHome,
      onOpenRoles,
      onOpenWorkspaces,
      onOpenFavorites,
      onOpenRunningSessions,
      onCreateChat,
      onToggleTree,
      onOpenProviders,
      openPluginSettings,
      switchSession,
    ],
  )

  const addChatToDeskOnly = React.useCallback(
    (targetKind: 'role' | 'workspace', targetId: string, chatId: string) => {
      if (targetKind === 'workspace') {
        const target = parseWorkspaceRoleTargetId(targetId)
        if (!target.workspaceId || !target.roleId) return
        controller.actions.addChatToDesk?.('workspace', target.workspaceId, target.roleId, chatId)
        return
      }
      controller.actions.addChatToDesk?.('role', targetId, '', chatId)
    },
    [controller],
  )

  const openRoleSessionFromHome = useEvent((roleId: string, chatId: string) => {
    clearChatSessionRunNotice('role', roleId, chatId)
    controller.actions.setActiveRole?.(roleId)
    chatSwitch.requestSwitch(chatId, { force: true })
    void controller.actions.addChatToDesk?.('role', roleId, '', chatId, undefined, { silent: true, silentIfExists: true })
    setEntityBrowserOpen(false)
    setPage('chat')
    setCenterView('chat')
  })

  const openWorkspaceSessionFromHome = useEvent((workspaceId: string, roleId: string, chatId: string) => {
    const targetKey = workspaceRoleTargetId(workspaceId, roleId)
    clearChatSessionRunNotice('workspace', targetKey, chatId)
    controller.actions.setActiveWorkspace?.(workspaceId)
    controller.actions.setWorkspaceRole?.(roleId)
    chatSwitch.requestSwitch(chatId, { force: true })
    void controller.actions.addChatToDesk?.('workspace', workspaceId, roleId, chatId, undefined, { silent: true, silentIfExists: true })
    setEntityBrowserOpen(false)
    setPage('chat')
    setCenterView('chat')
  })

  const openSettingsFromBrowser = useEvent((tab: 'roles' | 'workspaces') => {
    setEntityBrowserOpen(false)
    openPluginSettings(tab)
  })

  const addFavoriteRefToDesk = React.useCallback(
    (entry: FavoriteFolderLevelEntry) => {
      if (!entry.targetId || !entry.chatId) return
      if (entry.targetKind === 'workspace' && !entry.roleId) return
      controller.actions.addChatToDesk?.(entry.targetKind, entry.targetId, entry.roleId, entry.chatId)
    },
    [controller],
  )

  const onRunningSessionContextMenu = React.useCallback(
    (event: React.MouseEvent, entry: RunningSessionEntry) => {
      onChatContextMenu(event, entry.targetKind, entry.targetId, entry.sessionId, entry.title)
    },
    [onChatContextMenu],
  )

  const addRunningSessionToDesk = React.useCallback(
    (entry: RunningSessionEntry) => {
      const ref = runningSessionChatRef(entry)
      if (!ref) return
      controller.actions.addChatToDesk?.(ref.targetKind, ref.targetId, ref.roleId, ref.chatId)
    },
    [controller],
  )

  const openDeskEntry = useEvent((entry: DeskEntry) => {
    const targetKey = entry.targetKind === 'workspace' ? workspaceRoleTargetId(entry.targetId, entry.roleId) : entry.targetId
    clearChatSessionRunNotice(entry.targetKind, targetKey, entry.chatId)
    if (entry.targetKind === 'workspace') {
      controller.actions.setActiveWorkspace?.(entry.targetId)
      controller.actions.setWorkspaceRole?.(entry.roleId)
    } else controller.actions.setActiveRole?.(entry.targetId)
    chatSwitch.requestSwitch(entry.chatId, { force: true })
    setPage('chat')
    setCenterView('chat')
  })

  const openDeskDraft = useEvent((draft: DeskDraft) => {
    const opened = controller.actions.openPendingChat?.(draft.pendingChatId, {
      targetKind: draft.targetKind,
      targetId: draft.targetId,
      roleId: draft.roleId,
      title: draft.title,
    })
    if (!opened) return
    chatSwitch.clearRequested()
    setEntityBrowserOpen(false)
    setPage('chat')
    setCenterView('chat')
  })

  const removeDeskDraftEntry = useEvent((draft: DeskDraft) => {
    removeDeskDraft(draft.pendingChatId)
    const wasCurrent = String(activeChatId || '') === draft.pendingChatId
    controller.actions.discardPendingChat?.(draft.pendingChatId)
    if (wasCurrent) chatSwitch.clearRequested()
  })

  const removeDeskEntry = React.useCallback(
    (entry: DeskEntry) => {
      controller.actions.removeChatFromDesk?.(entry.targetKind, entry.targetId, entry.roleId, entry.chatId)
    },
    [controller],
  )

  const dismissDeskEntryNotice = React.useCallback(
    (entry: DeskEntry) => {
      const targetKey = entry.targetKind === 'workspace' ? workspaceRoleTargetId(entry.targetId, entry.roleId) : entry.targetId
      clearChatSessionRunNotice(entry.targetKind, targetKey, entry.chatId)
    },
    [clearChatSessionRunNotice],
  )

  const onDeskEntryContextMenu = React.useCallback(
    (event: React.MouseEvent, entry: DeskEntry) => {
      if (entry.status === 'pending') return
      const targetId = entry.targetKind === 'workspace' ? workspaceRoleTargetId(entry.targetId, entry.roleId) : entry.targetId
      onChatContextMenu(event, entry.targetKind, targetId, entry.chatId, entry.title, { fromDesk: true })
    },
    [onChatContextMenu],
  )

  const favoriteFoldersPanel = React.useMemo(
    () => ({
      favoriteFolders: favHooks.favoriteFolders,
      renderFavoriteFolderTree: favHooks.renderFavoriteFolderTree,
      collapseAllFavoriteFolders: favHooks.collapseAllFavoriteFolders,
      openCreateFavoriteFolder: favHooks.openCreateFavoriteFolder,
      favoriteSearchOpen: favHooks.favoriteSearchOpen,
      setFavoriteSearchOpen: favHooks.setFavoriteSearchOpen,
      favoriteSearchText: favHooks.favoriteSearchText,
      setFavoriteSearchText: favHooks.setFavoriteSearchText,
      favoriteSearchInputRef: favHooks.favoriteSearchInputRef,
    }),
    [
      favHooks.favoriteFolders,
      favHooks.renderFavoriteFolderTree,
      favHooks.collapseAllFavoriteFolders,
      favHooks.openCreateFavoriteFolder,
      favHooks.favoriteSearchOpen,
      favHooks.setFavoriteSearchOpen,
      favHooks.favoriteSearchText,
      favHooks.setFavoriteSearchText,
      favHooks.favoriteSearchInputRef,
    ],
  )

  const onCreateFavoriteFolderHere = useEvent(() => favHooks.openCreateFavoriteFolder(favoriteFolderNav.currentFolderId))
  const onOpenFavoriteRef = useEvent((entry: FavoriteFolderLevelEntry) => {
    favHooks.openFavoritedChat(entry.targetKind, entry.targetId, entry.roleId, entry.chatId)
    setPage('chat')
    setCenterView('chat')
  })
  const onOpenFavoriteRefMenu = useEvent((event: React.MouseEvent, entry: FavoriteFolderLevelEntry) => {
    favHooks.onFavoriteChatContextMenu(
      event,
      favoriteFolderNav.currentFolderId,
      entry.targetKind,
      entry.targetId,
      entry.roleId,
      entry.chatId,
      entry.title,
    )
  })
  const onOpenFavoriteFolderMenu = useEvent((event: React.MouseEvent, folder: FavoriteFolderLevelFolder) => {
    favHooks.openFavoriteFolderMenu(event, folder.id, favoriteFolderNav.currentFolderId)
  })
  const onReorderFavoriteFolders = useEvent((orderedFolderIds: string[]) => {
    controller.actions.reorderFavoriteFolders?.(favoriteFolderNav.currentFolderId, orderedFolderIds)
  })
  const onReorderFavoriteRefs = useEvent((orderedRefKeys: string[]) => {
    controller.actions.reorderFavoriteChatRefs?.(favoriteFolderNav.currentFolderId, orderedRefKeys)
  })
  const onMoveFavoriteRef = useEvent((refKey: string, targetFolderId: string) => {
    controller.actions.moveFavoriteChatRef?.(refKey, targetFolderId)
  })
  const onRemoveFavoriteRef = useEvent((refKey: string) => {
    controller.actions.removeFavoriteChatRef?.(favoriteFolderNav.currentFolderId, refKey)
  })

  const sidebarBFavorites = React.useMemo(
    () => ({
      level: favoriteLevel,
      canGoBack: favoriteFolderNav.canGoBack,
      onBack: favoriteFolderNav.back,
      onNavigate: favoriteFolderNav.navigate,
      onCreateFolder: onCreateFavoriteFolderHere,
      onOpenRef: onOpenFavoriteRef,
      onRefContextMenu: onOpenFavoriteRefMenu,
      onFolderContextMenu: onOpenFavoriteFolderMenu,
      onAddToDesk: addFavoriteRefToDesk,
      onReorderFolders: onReorderFavoriteFolders,
      onReorderRefs: onReorderFavoriteRefs,
      onMoveRef: onMoveFavoriteRef,
      onRemoveRef: onRemoveFavoriteRef,
      hoverShowsRoleIcon: favoriteHoverShowsRoleIcon,
    }),
    [
      favoriteLevel,
      favoriteFolderNav.canGoBack,
      favoriteFolderNav.back,
      favoriteFolderNav.navigate,
      onCreateFavoriteFolderHere,
      onOpenFavoriteRef,
      onOpenFavoriteRefMenu,
      onOpenFavoriteFolderMenu,
      addFavoriteRefToDesk,
      onReorderFavoriteFolders,
      onReorderFavoriteRefs,
      onMoveFavoriteRef,
      onRemoveFavoriteRef,
      favoriteHoverShowsRoleIcon,
    ],
  )

  const sidebarSlotCommonProps = React.useMemo(
    () => ({
      topbarOpacity,
      topbarBlur,
      favoritesBrowser: sidebarBFavorites,
      controller,
      data,
      activeChatId: chatSwitch.selectedChatId,
      runningChatIds: runningDeskChatIds,
      chatSessionRunNotices,
      waitingConfirmationKeys: waitingConfirmationSessionKeys,
      hoverShowsRoleIcon: deskHoverShowsRoleIcon,
      onOpenDeskEntry: openDeskEntry,
      onRemoveDeskEntry: removeDeskEntry,
      onOpenDeskDraft: openDeskDraft,
      onRemoveDeskDraft: removeDeskDraftEntry,
      onDismissDeskNotice: dismissDeskEntryNotice,
      onDeskEntryContextMenu,
    }),
    [
      topbarOpacity,
      topbarBlur,
      sidebarBFavorites,
      controller,
      data,
      chatSwitch.selectedChatId,
      runningDeskChatIds,
      chatSessionRunNotices,
      waitingConfirmationSessionKeys,
      deskHoverShowsRoleIcon,
      openDeskEntry,
      removeDeskEntry,
      openDeskDraft,
      removeDeskDraftEntry,
      dismissDeskEntryNotice,
      onDeskEntryContextMenu,
    ],
  )

  const leftSidebarProps = React.useMemo(
    () => ({
      ...sidebarSlotCommonProps,
      side: 'left' as const,
      panels: leftSidebarPanels,
      tab: leftSidebarTab,
      onTabChange: onChangeLeftSidebarTab,
      navigationVersion: sidebarTabVersion,
      width: sidebarLayout.left.width,
      tabsVariant: sidebarLayout.left.tabsVariant,
      sidebarRef: sidebarResizeLeft.sidebarRef,
      resizing: sidebarResizeLeft.resizing,
      onSplitterPointerDown: sidebarResizeLeft.onSplitterPointerDown,
    }),
    [
      sidebarSlotCommonProps,
      leftSidebarPanels,
      leftSidebarTab,
      onChangeLeftSidebarTab,
      sidebarTabVersion,
      sidebarLayout.left.width,
      sidebarLayout.left.tabsVariant,
      sidebarResizeLeft.sidebarRef,
      sidebarResizeLeft.resizing,
      sidebarResizeLeft.onSplitterPointerDown,
    ],
  )

  const rightSidebarProps = React.useMemo(
    () => ({
      ...sidebarSlotCommonProps,
      side: 'right' as const,
      panels: rightSidebarPanels,
      tab: rightSidebarTab,
      onTabChange: onChangeRightSidebarTab,
      navigationVersion: sidebarTabVersion,
      width: sidebarLayout.right.width,
      tabsVariant: sidebarLayout.right.tabsVariant,
      sidebarRef: sidebarResizeRight.sidebarRef,
      resizing: sidebarResizeRight.resizing,
      onSplitterPointerDown: sidebarResizeRight.onSplitterPointerDown,
    }),
    [
      sidebarSlotCommonProps,
      rightSidebarPanels,
      rightSidebarTab,
      onChangeRightSidebarTab,
      sidebarTabVersion,
      sidebarLayout.right.width,
      sidebarLayout.right.tabsVariant,
      sidebarResizeRight.sidebarRef,
      sidebarResizeRight.resizing,
      sidebarResizeRight.onSplitterPointerDown,
    ],
  )

  const entityBrowserDialogProps = React.useMemo(
    () => ({
      open: entityBrowserOpen,
      onClose: onCloseEntityBrowser,
      transparentChatBg,
      controller,
      data,
      roles,
      workspaces,
      activeChatId: entityBrowserOpen ? chatSwitch.selectedChatId : '',
      route: entityBrowserRoute,
      onRouteChange: onEntityBrowserRouteChange,
      formatModelRefText,
      fmtTime: controller.fmtTime,
      chatSessionRunIndicatorKind,
      onOpenRoleSession: openRoleSessionFromHome,
      onOpenWorkspaceSession: openWorkspaceSessionFromHome,
      onAddSessionToDeskOnly: addChatToDeskOnly,
      onOpenDeskDraft: openDeskDraft,
      onQuickCreateRoleSession,
      onQuickCreateWorkspaceRoleSession,
      onOpenSettings: openSettingsFromBrowser,
      onChatContextMenu,
    }),
    [
      entityBrowserOpen,
      onCloseEntityBrowser,
      transparentChatBg,
      controller,
      data,
      roles,
      workspaces,
      entityBrowserOpen ? chatSwitch.selectedChatId : '',
      entityBrowserRoute,
      onEntityBrowserRouteChange,
      formatModelRefText,
      chatSessionRunIndicatorKind,
      openRoleSessionFromHome,
      openWorkspaceSessionFromHome,
      addChatToDeskOnly,
      openDeskDraft,
      onQuickCreateRoleSession,
      onQuickCreateWorkspaceRoleSession,
      openSettingsFromBrowser,
      onChatContextMenu,
      domainVersion,
    ],
  )

  const runningSessionsForHome = isHomeView ? runningSessions : EMPTY_RUNNING_SESSIONS
  const homeSurfaceProps = React.useMemo(
    () => ({
      visible: isHomeView,
      transparentChatBg,
      controller,
      data,
      roles,
      workspaces,
      providers,
      runningSessions: runningSessionsForHome,
      activeRoleId: isHomeView ? activeRoleId : '',
      formatModelRefText,
      fmtTime: controller.fmtTime,
      onQuickStartPrompt,
      onQuickCreateRoleSession,
      onOpenRoleSession: openRoleSessionFromHome,
      onOpenWorkspaceSession: openWorkspaceSessionFromHome,
      onOpenRoleInModal,
      onOpenWorkspaceInModal,
      onOpenRolesModal: onOpenRoles,
      onOpenWorkspacesModal: onOpenWorkspaces,
      onOpenRunningSessions,
      onOpenFavorites,
      onOpenProviders,
      onOpenSettings: openPluginSettings,
    }),
    [
      isHomeView,
      transparentChatBg,
      controller,
      data,
      roles,
      workspaces,
      providers,
      runningSessionsForHome,
      isHomeView ? activeRoleId : '',
      formatModelRefText,
      onQuickStartPrompt,
      onQuickCreateRoleSession,
      openRoleSessionFromHome,
      openWorkspaceSessionFromHome,
      onOpenRoleInModal,
      onOpenWorkspaceInModal,
      onOpenRoles,
      onOpenWorkspaces,
      onOpenRunningSessions,
      onOpenFavorites,
      onOpenProviders,
      openPluginSettings,
      domainVersion,
    ],
  )

  return {
    navControlsProps,
    leftSidebarProps,
    rightSidebarProps,
    homeSurfaceProps,
    entityBrowserDialogProps,
    favoriteFoldersPanel,
    onCloseFavorites,
    onCloseRunningSessions,
    openRunningSession,
    onRunningSessionContextMenu,
    addRunningSessionToDesk,
    sidebarResizeLeft,
    sidebarResizeRight,
  }
}

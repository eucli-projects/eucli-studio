import * as React from 'react'
import { Box } from '@mui/material'
import { useScopedUiVersion, useScopedUiVersions } from './hooks/useScopedUiVersion'
import { useRenderProbe } from '../diagnostics/renderProbe'
import { useSessionSwitch } from './hooks/useSessionSwitch'
import { useEvent } from './hooks/useEvent'
import { useFavoriteFolders } from './hooks/useFavoriteFolders'
import { useFavoriteFolderNavigation } from './hooks/useFavoriteFolderNavigation'
import { useMessageActions } from './hooks/useMessageActions'
import { useChatTree } from './hooks/useChatTree'
import { useChatSending } from './hooks/useChatSending'
import { useSessionViewSelection } from './hooks/useSessionViewSelection'
import { useComposerImagePicker } from './hooks/useComposerImagePicker'
import { useComposerTools } from './hooks/useComposerTools'
import { useChatSessionPickers } from './hooks/useChatSessionPickers'
import { useSessionRunObservations } from './hooks/useSessionRunObservations'
import { useRunningSessionNavigation } from './hooks/useRunningSessionNavigation'
import { useChatMessageIndex } from './hooks/useChatMessageIndex'
import { useChatMessageView } from './hooks/useChatMessageView'
import { useSessionKeepAlive } from './hooks/useSessionKeepAlive'
import { messageRefreshScope, refreshScopes } from '../domain/uiRefreshScope'
import { APP_ROOT_REFRESH_SCOPES } from '../domain/appRefreshScopes'
import { ProvidersDialog } from './dialogs/ProvidersDialog'
import { RoleDialog } from './dialogs/RoleDialog'
import { WorkspaceDialog } from './dialogs/WorkspaceDialog'
import { ConfirmDialog } from './dialogs/ConfirmDialog'
import { ToolWorkDirectoryPromptDialog } from './dialogs/ToolWorkDirectoryPromptDialog'
import { MermaidDialog } from './dialogs/MermaidDialog'
import { ImageDialog } from './dialogs/ImageDialog'
import { StandaloneWindowControls, type WindowControlActions } from './components/StandaloneWindowControls'
import { SidebarResizeLine } from './components/SidebarResizeLine'
import type { AiChatDataDirectory } from './settings/DataSettingsPanel'
import type { AiChatEucliBoxConnection } from './settings/EbSettingsPanel'
import { PluginSettingsPage, type SettingsTabSelection } from './settings/PluginSettingsPage'
import type { PerfLogService } from '../runtime/perf/perfLogService'
import { activeChatTargetKey } from '../domain/chatNavigation'
import { collectRunningSessions, runningSessionKey } from '../domain/runningSessions'
import { workspaceRolesInScope } from '../domain/workspaceRoleScope'
import { selectChatLoadFailure } from '../controller/chatLoadFailure'
import { normalizeChatFontFamily, normalizeChatFontSize, normalizeChatLetterSpacing, normalizeChatLineHeight } from '../domain/chatFont'
import { normalizeChatBgBlur, normalizeChatBgOpacity } from '../domain/appearanceSettings'
import type { ReleaseCandidatesViews, StudioBootstrap } from '../domain/release'
import { getColorThemeColors, resolveColorThemePreview } from '../domain/colorTheme'
import { isTransparentChatBg, normalizeWallpaperSettings, wallpaperVeilAlpha } from '../domain/wallpaper'
import { useWallpaperImage } from './wallpaper/useWallpaperImage'
import { getRememberedEntityRoute, rememberEntityRoute } from '../domain/entityBrowserMemory'
import { homeRouteRootTab, type HomeRoute } from '../domain/homeNavigation'
import {
  hotkeyFromKeyEvent,
  matchHotkeyAction,
  resolveHotkeyBindings,
  type HotkeyActionId,
} from '../domain/hotkeys'
import { sessionRefScopes } from '../domain/sessionRefScope'
import { useSessionScrollNav } from './hooks/useSessionScrollNav'
import { resolveSessionScrollTop, type SessionScrollIntent } from './scroll/sessionScrollNav'
import { createSessionScrollAnimator } from './scroll/sessionScrollAnimation'
import { useStickFollow, type StickFollow } from './scroll/useStickFollow'
import { createStudioMuiTheme } from './colorThemeStyles'
import { ShellFrame } from './surfaces/ShellFrame'
import { TopBarSurface } from './surfaces/TopBarSurface'
import { SidebarSurface } from './surfaces/SidebarSurface'
import { HomeSurface } from './surfaces/HomeSurface'
import { SessionViewport } from './surfaces/SessionViewport'
import { SettingsSurface } from './surfaces/SettingsSurface'
import { OverlaySurface } from './surfaces/OverlaySurface'
import {
  isNearBottom,
  openImageViewerFromClick,
  readColdShellSnapshot,
  resolveActiveBranchDraft,
  resolveOpeningChatMeta,
  useTreeHighlightEdgeKeys,
  useWorkspaceChatNav,
  useWorkspaceDisplaySettings,
} from './workspace/useWorkspaceDisplaySettings'
import { useWorkspaceNavigationProps } from './workspace/useWorkspaceNavigationProps'
import { useWorkspaceOverlayProps } from './workspace/useWorkspaceOverlayProps'
import { useWorkspaceComposerProps, useWorkspaceViewportElements } from './workspace/useWorkspaceViewportElements'

type SettingsTab = SettingsTabSelection

export type AiChatWindowControls = {
  standalone: boolean
  actions: WindowControlActions
}

type ChatWorkspaceShellProps = {
  controller: any
  appDataVersion: number
  settingsVersion: number
  domainVersion: string
  page: 'chat' | 'settings'
  setPage: React.Dispatch<React.SetStateAction<'chat' | 'settings'>>
  setSettingsTab: React.Dispatch<React.SetStateAction<SettingsTab>>
  standaloneWindowControls: React.ReactNode
  onTopbarPointerDown: (e: React.PointerEvent) => void
  transparentChatBg: boolean
  bgAlpha: number
  chatFontSize: number
  chatFontFamily: string
  chatLetterSpacing: number
  chatLineHeight: number
  settingsSurface: React.ReactNode
}

// 冷壳层根：只订阅低频全局事实（appData / settings / 壳层实体域），
// 绝不订阅 session / chatList / runCards / navigation 等高频流式与导航地址。
export function AiChatApp(props: {
  controller: any
  bootstrap?: StudioBootstrap
  perfLog?: PerfLogService
  dataDirectory?: AiChatDataDirectory
  eucliBoxConnection?: AiChatEucliBoxConnection
  windowControls?: AiChatWindowControls
  releaseViews: ReleaseCandidatesViews
  onReleaseRefresh: (kind?: string) => Promise<void> | void
}) {
  useRenderProbe('appRoot')
  const { controller, bootstrap, perfLog, dataDirectory, eucliBoxConnection, windowControls, releaseViews, onReleaseRefresh } = props
  const s = controller.getState()
  const data = s.data
  const appDataVersion = useScopedUiVersion(controller, refreshScopes.appData())
  const settingsVersion = useScopedUiVersion(controller, refreshScopes.settings())
  const domainVersion = useScopedUiVersions(controller, APP_ROOT_REFRESH_SCOPES)

  const colorThemeSource = data?.settings?.colorTheme
  const colorThemeDraft = (s.draft as any)?.colorThemeDraft
  const colorThemePreset = React.useMemo(
    () => resolveColorThemePreview(colorThemeSource, colorThemeDraft),
    [appDataVersion, settingsVersion, colorThemeSource, colorThemeDraft],
  )
  const colorThemeColors = React.useMemo(() => getColorThemeColors(colorThemePreset), [colorThemePreset])
  const theme = React.useMemo(() => createStudioMuiTheme(colorThemePreset.mode, colorThemeColors), [colorThemePreset.mode, colorThemeColors])
  const { roles, workspaces, providers, modelGroups, hookPrompts, placeholders, systemPlugins, providerPlugins } = readColdShellSnapshot(s, data)
  const transparentChatBg = isTransparentChatBg(data?.settings)
  const chatBgOpacity = normalizeChatBgOpacity(data?.settings?.chatBgOpacity)
  const chatBgBlur = normalizeChatBgBlur(data?.settings?.chatBgBlur)
  const chatFontSize = normalizeChatFontSize(data?.settings?.chatFontSize)
  const chatFontFamily = normalizeChatFontFamily(data?.settings?.chatFontFamily)
  const chatLetterSpacing = normalizeChatLetterSpacing(data?.settings?.chatLetterSpacing)
  const chatLineHeight = normalizeChatLineHeight(data?.settings?.chatLineHeight)
  const bgAlpha = transparentChatBg ? wallpaperVeilAlpha(chatBgOpacity, chatBgBlur) : 1
  const wallpaper = React.useMemo(
    () => normalizeWallpaperSettings(data?.settings?.wallpaper),
    [appDataVersion, settingsVersion, data?.settings?.wallpaper],
  )
  const activeWallpaper = React.useMemo(
    () => (wallpaper.enabled ? wallpaper.presets.find((preset) => preset.id === wallpaper.activeId) || null : null),
    [wallpaper],
  )
  const activeWallpaperSrc = useWallpaperImage(controller, activeWallpaper?.relPath || '')

  const [page, setPage] = React.useState<'chat' | 'settings'>('chat')
  const [settingsTab, setSettingsTab] = React.useState<SettingsTab>('auto')
  const [settingsVisited, setSettingsVisited] = React.useState(false)
  const settingsMounted = settingsVisited || page === 'settings' || !!bootstrap?.businessAvailable
  React.useEffect(() => {
    if (page === 'settings') {
      setSettingsVisited(true)
      void controller?.actions?.refreshRelayKeys?.(false)
      void controller?.actions?.refreshToolParallelLimitConfig?.(false)
      void perfLog?.refreshStatus?.()
    }
  }, [page, controller, perfLog])

  React.useEffect(() => {
    void controller.actions.checkToolWorkDirectoryPrompt?.()
  }, [controller])

  const onTopbarPointerDown = useEvent((e: React.PointerEvent) => {
    if (e.button !== 0) return
    const t = e.target as any
    if (!t || typeof t.closest !== 'function') return
    if (t.closest('button, a, input, textarea, select, [role="button"], [data-window-controls="true"]')) return
    controller?.capabilities?.ui?.startDragging?.()
  })

  const standaloneWindowControls = React.useMemo(
    () => (windowControls?.standalone ? <StandaloneWindowControls actions={windowControls.actions} /> : null),
    [windowControls?.standalone, windowControls?.actions],
  )

  const settingsContent = React.useMemo(() => (
    <PluginSettingsPage
      controller={controller}
      bootstrap={bootstrap}
      perfLog={perfLog}
      releaseViews={releaseViews}
      onReleaseRefresh={onReleaseRefresh}
      tab={settingsTab}
      onTabChange={setSettingsTab}
      visible={page === 'settings'}
      dataDirectory={dataDirectory}
      eucliBoxConnection={eucliBoxConnection}
    />
  ), [
    controller,
    bootstrap,
    perfLog,
    releaseViews,
    onReleaseRefresh,
    settingsTab,
    setSettingsTab,
    page,
    dataDirectory,
    eucliBoxConnection,
  ])

  const settingsSurface = React.useMemo(() => (
    <SettingsSurface
      mounted={settingsMounted}
      visible={page === 'settings'}
      content={settingsContent}
    />
  ), [settingsMounted, page, settingsContent])

  return (
    <ShellFrame
      theme={theme}
      colorThemeColors={colorThemeColors}
      transparentChatBg={transparentChatBg}
      bgAlpha={bgAlpha}
      chatBgBlur={chatBgBlur}
      chatFontSize={chatFontSize}
      chatFontFamily={chatFontFamily}
      chatLetterSpacing={chatLetterSpacing}
      chatLineHeight={chatLineHeight}
      activeWallpaper={activeWallpaper}
      activeWallpaperSrc={activeWallpaperSrc}
    >
      <ChatWorkspaceShell
        controller={controller}
        appDataVersion={appDataVersion}
        settingsVersion={settingsVersion}
        domainVersion={domainVersion}
        page={page}
        setPage={setPage}
        setSettingsTab={setSettingsTab}
        standaloneWindowControls={standaloneWindowControls}
        onTopbarPointerDown={onTopbarPointerDown}
        transparentChatBg={transparentChatBg}
        bgAlpha={bgAlpha}
        chatFontSize={chatFontSize}
        chatFontFamily={chatFontFamily}
        chatLetterSpacing={chatLetterSpacing}
        chatLineHeight={chatLineHeight}
        settingsSurface={settingsSurface}
      />

      <ProvidersDialog open={s.modal === 'providers'} controller={controller} providers={providers} draft={s.draft} models={s.models} loading={!!s.loading} providerCapabilities={s.providerCapabilities?.value} providerPlugins={providerPlugins} />
      <RoleDialog open={s.modal === 'role'} controller={controller} providers={providers} modelGroups={modelGroups} draft={s.draft} models={s.models} tools={(s as any).tools} hookPrompts={hookPrompts} placeholders={placeholders} systemPlugins={systemPlugins} />
      <WorkspaceDialog open={s.modal === 'workspace'} controller={controller} draft={s.draft} roles={roles} />
      <ToolWorkDirectoryPromptDialog controller={controller} state={(s as any).toolWorkDirectory} />
      <ConfirmDialog open={s.modal === 'confirm'} controller={controller} draft={s.draft} roles={roles} providers={providers} workspaces={workspaces} />
      <MermaidDialog open={s.modal === 'mermaid'} controller={controller} mermaid={s.mermaid} />
      <ImageDialog open={s.modal === 'image'} controller={controller} viewer={s.imageViewer} />
    </ShellFrame>
  )
}

// 热工作区壳：承载导航、当前会话正文、会话列表与运行态卡片的高频订阅，
// 位于 ShellFrame 之内，与全局主题/样式/设置页/应用级弹窗彻底物理隔离。
const ChatWorkspaceShell = React.memo(function ChatWorkspaceShell(props: ChatWorkspaceShellProps) {
  const {
    controller,
    appDataVersion,
    settingsVersion,
    domainVersion,
    page,
    setPage,
    setSettingsTab,
    standaloneWindowControls,
    onTopbarPointerDown,
    transparentChatBg,
    bgAlpha,
    chatFontSize,
    chatFontFamily,
    chatLetterSpacing,
    chatLineHeight,
    settingsSurface,
  } = props
  const s = controller.getState()
  const data = s.data
  const runCardsVersion = useScopedUiVersion(controller, refreshScopes.runCards())

  const activeTargetKind0 = String((s.draft as any)?.activeTargetKind || (data?.ui as any)?.activeTargetKind || 'role').trim()
  const activeTargetKind: 'role' | 'workspace' = activeTargetKind0 === 'workspace' ? 'workspace' : 'role'
  const activeWorkspaceId = String((s.draft as any)?.activeWorkspaceId || (data?.ui as any)?.activeWorkspaceId || '')
  const activeRole = controller.activeRole()
  const rolesRaw = Array.isArray(data?.roles) ? data.roles : []
  const workspacesRaw = Array.isArray((data as any)?.workspaces) ? ((data as any).workspaces as any[]) : []
  const activeWorkspace = React.useMemo(
    () => workspacesRaw.find((workspace: any) => String(workspace?.id || '') === activeWorkspaceId) || null,
    [workspacesRaw, activeWorkspaceId],
  )
  const activeWorkspaceRoles = React.useMemo(() => workspaceRolesInScope(activeWorkspace, rolesRaw), [activeWorkspace, rolesRaw])
  const activeChatTargetId = activeChatTargetKey(activeTargetKind, { workspaceId: activeWorkspaceId, roleId: (activeRole as any)?.id })
  const activeChatListScope = React.useMemo(
    () => (activeChatTargetId ? refreshScopes.chatList(activeTargetKind, activeChatTargetId) : ''),
    [activeTargetKind, activeChatTargetId],
  )
  const activeChatListVersion = useScopedUiVersion(controller, activeChatListScope, !!activeChatListScope)
  const activeChatSelectionBox = activeChatTargetId
    ? activeTargetKind === 'workspace'
      ? (data as any)?.chatsByWorkspace?.[activeChatTargetId]
      : data?.chatsByRole?.[activeChatTargetId]
    : null
  const activeChat = controller.activeChat()
  const preferredActiveChatId = String(activeChatSelectionBox?.activeChatId || '').trim()
  const chatSwitch = useSessionSwitch(controller, activeChat, preferredActiveChatId)
  const renderChat = chatSwitch.renderChat
  const renderChatId = chatSwitch.renderChatId
  const activeChatId = chatSwitch.activeChatId

  const navigationVersion = useScopedUiVersion(controller, refreshScopes.navigation())
  const activeSessionScope = React.useMemo(
    () => (activeChatId && activeChatTargetId
      ? refreshScopes.session(activeTargetKind, activeChatTargetId, activeChatId)
      : ''),
    [activeTargetKind, activeChatTargetId, activeChatId],
  )
  const activeSessionVersion = useScopedUiVersion(controller, activeSessionScope, !!activeSessionScope)

  const display = useWorkspaceDisplaySettings({
    s,
    data,
    appDataVersion,
    settingsVersion,
    domainVersion,
    activeSessionVersion,
    activeTargetKind,
    activeChatTargetId,
    activeChatId,
    activeRole,
    activeChat,
    chatFontSize,
    chatFontFamily,
    chatLetterSpacing,
    chatLineHeight,
  })
  const { roles, workspaces, providers, modelGroups } = display

  const chatLoadFailure = selectChatLoadFailure(
    (s as any)?.chatLoadFailures,
    activeTargetKind,
    activeChatTargetId,
    activeChatId,
  )
  const chatLoadErrorReason = String(chatLoadFailure?.reason || '').trim()
  const notifyLoadFailed = chatSwitch.notifyLoadFailed
  React.useLayoutEffect(() => {
    if (!chatLoadErrorReason) return
    notifyLoadFailed(chatLoadErrorReason)
  }, [chatLoadErrorReason, notifyLoadFailed])

  const [runningSessionsOpen, setRunningSessionsOpen] = React.useState(false)
  const jumpToRunningSession = useRunningSessionNavigation({ controller, requestSwitch: chatSwitch.requestSwitch })

  const openingChatMeta = React.useMemo(
    () => resolveOpeningChatMeta({ activeChat, data, activeChatTargetId, activeChatSelectionBox, activeChatId }),
    [appDataVersion, activeChatListVersion, activeChat, data, activeChatTargetId, activeChatId, activeChatSelectionBox],
  )
  const { branchDraft, branchDraftKey } = resolveActiveBranchDraft({ s, activeTargetKind, activeRole, activeChat })

  const treeSuppressClickRef = React.useRef(false)

  const {
    chatSessionRunNotices,
    clearChatSessionRunNotice,
    chatSessionRunIndicatorKind,
    isSendingThisChat,
  } = useSessionRunObservations({
    data,
    s,
    activeTargetKind,
    activeChatTargetId,
    activeChatId,
    controller,
  })

  const [favoritesOpen, setFavoritesOpen] = React.useState(false)
  const favHooks = useFavoriteFolders({
    controller,
    data,
    roles,
    workspaces,
    clearChatSessionRunNotice,
    requestSwitch: chatSwitch.requestSwitch,
    closeFavoritesDialog: () => setFavoritesOpen(false),
    chatSessionRunIndicatorKind,
    activeTargetKind,
    activeChatTargetId,
    activeChatId,
  })
  const favoriteFolderNav = useFavoriteFolderNavigation({ folders: favHooks.favoriteFolders })

  const chatRootRef = React.useRef<HTMLDivElement | null>(null)
  const revealMessageRef = React.useRef<((mid: string) => void) | null>(null)
  const autoScrollBlockUntilRef = React.useRef(0)
  const stickFollowRef = React.useRef<StickFollow | null>(null)
  const pauseFollow = React.useCallback(() => {
    stickFollowRef.current?.setFollowing(false)
  }, [])
  const composerRef = React.useRef<HTMLDivElement | null>(null)
  const [composerHeight, setComposerHeight] = React.useState(0)
  const chatPaneRef = React.useRef<HTMLDivElement | null>(null)
  const [branchNav, setBranchNav] = React.useState<{ mid: string; at: number }>({ mid: '', at: 0 })

  const sessionPickers = useChatSessionPickers({
    controller,
    data,
    loading: !!s.loading,
    page,
    setPage,
    setSettingsTab,
    activeTargetKind,
    activeWorkspace,
    activeRole,
    activeChatTargetId,
    setFavoriteChatMenu: favHooks.setFavoriteChatMenu,
    closeFavoriteChatMenu: favHooks.closeFavoriteChatMenu,
    closeFavoriteFolderMenu: favHooks.closeFavoriteFolderMenu,
    closeFavoriteDialog: favHooks.closeFavoriteDialog,
    closeCreateFavoriteFolder: favHooks.closeCreateFavoriteFolder,
    closeRenameFavoriteFolder: favHooks.closeRenameFavoriteFolder,
    closeDeleteFavoriteFolderConfirm: favHooks.closeDeleteFavoriteFolderConfirm,
    closeMoveFavoriteFolderContents: favHooks.closeMoveFavoriteFolderContents,
    closeMoveFavoriteFolderDialog: favHooks.closeMoveFavoriteFolderDialog,
    closeConfirmClearFavoriteFolder: favHooks.closeConfirmClearFavoriteFolder,
    setFavoriteSearchOpen: favHooks.setFavoriteSearchOpen,
    setFavoriteSearchText: favHooks.setFavoriteSearchText,
  })
  const composerInputRef = React.useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const roleSessionControlsEnabled = !!activeRole
  const sidebarVisible = page === 'chat'

  const [centerView, setCenterView] = React.useState<'auto' | 'chat' | 'home'>('auto')
  const [entityBrowserOpen, setEntityBrowserOpen] = React.useState(false)
  const [entityBrowserRoute, setEntityBrowserRoute] = React.useState<HomeRoute>(() =>
    getRememberedEntityRoute('roles'),
  )
  const onEntityBrowserRouteChange = useEvent((next: HomeRoute) => {
    rememberEntityRoute(next)
    setEntityBrowserRoute(next)
  })
  const switchSession = useEvent((chatId: any, options?: { force?: boolean }) => {
    const nextChatId = String(chatId || '').trim()
    if (!nextChatId) return
    chatSwitch.requestSwitch(nextChatId, options)
    setPage('chat')
    setCenterView('chat')
  })

  const imagePicker = useComposerImagePicker({ controller, loading: !!s.loading })
  const { openImagePicker, onPaste } = imagePicker

  const onClickOpenImageViewer = useEvent((e: React.MouseEvent) => openImageViewerFromClick(controller, e))

  const {
    chatAllMessagesRaw,
    chatAllById,
    prevAiMidByAssistantId,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    activeChatRunCards,
    activeBranchIdUi,
  } = useChatMessageIndex({ s, renderChat, renderChatId, activeChatId, activeChat, activeTargetKind, activeChatTargetId })

  const followRunIntent = ((s as any)?.followRunIntent ?? null)
  const readLatestFollowRunId = useEvent(() => String((controller.getState() as any)?.followRunIntent?.runId || ''))
  const viewSel = useSessionViewSelection({
    renderChat,
    renderChatId,
    branchDraftKey,
    branchDraftForkMid: String((branchDraft as any)?.forkFromMid || '').trim(),
    followIntent: followRunIntent,
    activeSessionRunCards,
    readLatestFollowRunId,
  })
  const effectiveSelection = viewSel.effectiveSelection
  const viewFocusMid = viewSel.viewFocusMid
  const onNodeRemoving = viewSel.prepareNodeRemoval

  const getLastMsgId = useEvent(() => String(lastMsgId || ''))

  const chatTree = useChatTree({
    controller,
    data,
    activeChat,
    renderChat,
    renderChatId,
    page,
    composerInputRef,
    chatPaneRef,
    chatAllById,
    chatAllMessagesRaw,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    viewFocusMid,
    setViewIntentFromNodeClick: viewSel.selectNode,
    branchDraft,
    branchDraftKey,
    pauseFollow,
    autoScrollBlockUntilRef,
    setBranchNav,
    treeSuppressClickRef,
    getLastMsgId,
  })
  const msgView = useChatMessageView({
    renderChat,
    renderChatId,
    chatAllMessagesRaw,
    prevAiMidByAssistantId,
    activeBranchIdUi,
    viewFocusMid,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    activeChatRunCards,
    pendingOwnedRunId: viewSel.pendingOwnedRunId,
    activeChat,
  })
  const { allMessages, lastMsgText, lastMsgId } = msgView

  const sessionPageBlocked =
    !!s.loading ||
    (activeTargetKind === 'workspace' && !activeWorkspace) ||
    (activeTargetKind === 'workspace' && !activeWorkspaceRoles.length) ||
    !activeRole
  const sessionPageKey = !sessionPageBlocked && renderChatId ? renderChatId : ''
  const sessionVisibleKey = chatSwitch.visibleKey
  const hasRecoverableSession =
    !!sessionPageKey || !!sessionVisibleKey || !!openingChatMeta || !!activeChat || !!preferredActiveChatId
  const effectiveCenterView: 'chat' | 'home' =
    centerView !== 'auto'
      ? centerView
      : s.loading || !data || hasRecoverableSession
        ? 'chat'
        : 'home'
  const isHomeView = page === 'chat' && effectiveCenterView === 'home'
  const isChatView = page === 'chat' && effectiveCenterView === 'chat'
  const sessionKeepAliveKeys = useSessionKeepAlive(sessionPageKey, {
    limit: display.sessionKeepAliveLimit,
    pinnedKey: sessionVisibleKey,
  })
  const messageLayoutSignature = `${display.baseMessageLayoutSignature}|${
    chatTree.treeOpen && chatTree.effectiveTreeView === 'right' ? `tree:${Math.round(chatTree.treePanelW)}` : 'tree:off'
  }`
  const treeHighlightEdgeKeys = useTreeHighlightEdgeKeys(chatTree.treeRender, lastMsgId)

  const composerTools = useComposerTools({
    controller,
    roleSessionControlsEnabled,
    activeRole,
    providers,
    modelGroups,
    effectiveModelRef: display.effectiveModelRef,
    reasoningProfile: display.reasoningProfile,
    activeTargetKind,
    activeWorkspaceId,
    activeChatId: String(activeChatId || ''),
    activeAsyncToolTasks: msgView.activeAsyncToolTasks,
  })

  const uiBusy = !!s.loading
  const activeRoleId = String(activeRole?.id || '')
  const chatNav = useWorkspaceChatNav({
    appDataVersion,
    navigationVersion,
    activeChatListVersion,
    activeSessionVersion,
    s,
    data,
    activeTargetKind,
    activeWorkspaceId,
    activeRoleId,
    activeChat,
  })

  React.useLayoutEffect(() => {
    if (!isChatView) {
      document.documentElement.style.removeProperty('--studio-toast-bottom')
      return
    }
    const el = composerRef.current
    if (!el) return
    const measure = () => {
      try {
        const height = Math.ceil(el.getBoundingClientRect().height || 0)
        setComposerHeight(height)
        document.documentElement.style.setProperty('--studio-toast-bottom', `${height + 32}px`)
      } catch (_) {
        // Ignore transient layout measurement failure during unmount.
      }
    }
    const raf = requestAnimationFrame(measure)
    if (typeof ResizeObserver === 'undefined') return () => cancelAnimationFrame(raf)
    const ro = new ResizeObserver(() => measure())
    ro.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [isChatView])

  const pageVisible = sessionVisibleKey === sessionPageKey && !!sessionPageKey
  const stickFollow = useStickFollow({
    scrollRef: chatRootRef,
    enabled: isChatView && pageVisible,
    viewportKey: sessionPageKey,
    trackFollowingState: false,
  })
  stickFollowRef.current = stickFollow
  const { followingRef: stickToBottomRef, setFollowing, schedulePin: scheduleStickToBottom, cancelPin } = stickFollow

  const sessionScrollAnimator = React.useMemo(() => createSessionScrollAnimator(), [])
  React.useEffect(() => () => sessionScrollAnimator.cancel(), [sessionScrollAnimator])
  React.useEffect(() => {
    sessionScrollAnimator.cancel()
  }, [sessionScrollAnimator, sessionPageKey])

  const onSessionScrollIntent = useEvent((intent: SessionScrollIntent, el: HTMLElement) => {
    cancelPin()
    setFollowing(intent === 'bottom' || (intent === 'page-down' && isNearBottom(el)))
    const base = sessionScrollAnimator.target() ?? el.scrollTop
    sessionScrollAnimator.moveTo(
      el,
      resolveSessionScrollTop(
        { scrollTop: base, clientHeight: el.clientHeight, scrollHeight: el.scrollHeight },
        intent,
        display.sessionScrollStepRatio,
      ),
    )
  })
  useSessionScrollNav({
    enabled: isChatView && pageVisible && !s.modal,
    scrollRef: chatRootRef,
    onIntent: onSessionScrollIntent,
  })

  React.useEffect(() => {
    if (!isChatView || !pageVisible || !chatRootRef.current) return
    if (Date.now() < autoScrollBlockUntilRef.current || branchNav.mid) return
    setFollowing(true)
    scheduleStickToBottom()
  }, [isChatView, pageVisible, sessionPageKey, activeRole?.id, activeChat?.id, activeBranchIdUi, branchDraftKey, branchNav.mid, setFollowing, scheduleStickToBottom])

  React.useEffect(() => {
    if (!isChatView || !pageVisible || !chatRootRef.current) return
    if (Date.now() < autoScrollBlockUntilRef.current || !stickToBottomRef.current) return
    scheduleStickToBottom()
  }, [isChatView, pageVisible, sessionPageKey, allMessages.length, lastMsgId, lastMsgText, activeBranchIdUi, branchDraftKey, scheduleStickToBottom])

  React.useEffect(() => {
    if (!isChatView || !pageVisible) return
    const mid = String(lastMsgId || '').trim()
    if (!mid || typeof controller?.subscribeScope !== 'function') return
    return controller.subscribeScope(messageRefreshScope(mid), () => {
      if (!chatRootRef.current) return
      if (Date.now() < autoScrollBlockUntilRef.current || !stickToBottomRef.current) return
      scheduleStickToBottom()
    })
  }, [isChatView, pageVisible, sessionPageKey, lastMsgId, activeBranchIdUi, branchDraftKey, controller, scheduleStickToBottom])

  React.useEffect(() => {
    if (!isChatView) return
    const mid = String(branchNav.mid || '').trim()
    const root = chatRootRef.current
    if (!mid || !root) return
    setFollowing(false)
    let tries = 0
    let canceled = false
    const tick = () => {
      if (canceled) return
      tries++
      revealMessageRef.current?.(mid)
      const esc = typeof CSS !== 'undefined' && typeof (CSS as any).escape === 'function' ? (CSS as any).escape(mid) : mid.replace(/"/g, '\\"')
      const node = root.querySelector(`[data-mid="${esc}"]`) as HTMLElement | null
      if (node) {
        try {
          const rr = root.getBoundingClientRect()
          const nr = node.getBoundingClientRect()
          root.scrollTop = Math.max(0, Math.floor(nr.top - rr.top + root.scrollTop - 12))
        } catch (_) {
          // Ignore layout scroll exception when target detaches mid-frame.
        }
        setBranchNav({ mid: '', at: 0 })
        return
      }
      if (tries >= 10) {
        setBranchNav({ mid: '', at: 0 })
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return () => { canceled = true }
  }, [page, sessionPageKey, activeRole?.id, activeChat?.id, activeBranchIdUi, branchNav.mid, branchNav.at])

  const { onSend, onStop } = useChatSending({
    controller,
    activeChat,
    activeStopRunId: msgView.activeStopRunId,
    displayedMid: effectiveSelection.mid,
  })
  const msgActions = useMessageActions({
    controller,
    loading: !!s.loading,
    page,
    activeChat,
    activeRoleId: String(activeRole?.id || ''),
    activeBranchIdUi,
    branchDraftKey,
    userMessageCollapseEnabled: display.userMessageCollapseEnabled,
    renderChat,
    renderChatId,
    activeSessionRunCards,
    activeSessionRunCardsKey,
    chatAllById,
    onBranchSiblingSelected: viewSel.selectSibling,
    setBranchNav,
    pauseFollow,
    autoScrollBlockUntilRef,
    treeSuppressClickRef,
  })

  const activeTargetCanCreate = activeTargetKind === 'workspace' ? !!(activeWorkspace && activeRole) : !!activeRole
  const canCreateChat = activeTargetCanCreate
  const runningSessions = React.useMemo(
    () => collectRunningSessions({ state: s, data }),
    [appDataVersion, runCardsVersion, activeChatListVersion, s, data],
  )
  const activeRunningSessionKey = runningSessionKey(activeTargetKind, activeChatTargetId, activeChatId)

  const favoriteLevel = React.useMemo(
    () => favHooks.buildFavoriteFolderLevel(favoriteFolderNav.currentFolderId),
    [favHooks.buildFavoriteFolderLevel, favoriteFolderNav.currentFolderId],
  )
  const prefetchedFavoriteScopesRef = React.useRef(new Set<string>())
  React.useEffect(() => {
    const pendingRefs = favoriteLevel.refs.filter((ref) => ref.status === 'pending')
    if (!pendingRefs.length) return
    const scopes = sessionRefScopes(pendingRefs).filter(
      (scope) => !prefetchedFavoriteScopesRef.current.has(`${scope.kind}:${scope.targetId}`),
    )
    if (!scopes.length) return
    for (const scope of scopes) prefetchedFavoriteScopesRef.current.add(`${scope.kind}:${scope.targetId}`)
    void (async () => {
      try {
        const ok = await controller.actions.hydrateSessionIndexScopes?.(scopes)
        if (ok) favHooks.bumpChatIndex()
      } catch {
        // 预取失败不影响收藏夹展示，保持待加载占位即可。
      }
    })()
  }, [favoriteLevel, controller])

  const navProps = useWorkspaceNavigationProps({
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
  })

  // 统一全局快捷键调度器：所有已登记的全局动作在此集中路由（类型穷尽约束，新增动作不会漏接）。
  const hotkeyBindings = React.useMemo(
    () => resolveHotkeyBindings(data?.settings),
    [appDataVersion, settingsVersion, data?.settings],
  )
  const hasAnyGlobalHotkey = Object.values(hotkeyBindings).some(Boolean)
  const dispatchGlobalHotkey = useEvent((actionId: HotkeyActionId) => {
    if (s.modal) return
    const handlers: Record<HotkeyActionId, () => void> = {
      openRolesModal: () => {
        if (entityBrowserOpen && homeRouteRootTab(entityBrowserRoute) === 'roles') {
          setEntityBrowserOpen(false)
          return
        }
        if (favoritesOpen) setFavoritesOpen(false)
        if (runningSessionsOpen) setRunningSessionsOpen(false)
        navProps.navControlsProps.onOpenRoles()
      },
      openWorkspacesModal: () => {
        if (entityBrowserOpen && homeRouteRootTab(entityBrowserRoute) === 'workspaces') {
          setEntityBrowserOpen(false)
          return
        }
        if (favoritesOpen) setFavoritesOpen(false)
        if (runningSessionsOpen) setRunningSessionsOpen(false)
        navProps.navControlsProps.onOpenWorkspaces()
      },
      toggleBranchTreeModal: () => {
        if (!isChatView && !chatTree.treeOpen) return
        if (entityBrowserOpen) setEntityBrowserOpen(false)
        chatTree.toggleTreeModal()
      },
    }
    handlers[actionId]()
  })
  React.useEffect(() => {
    if (page !== 'chat' || !hasAnyGlobalHotkey) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || (e as any).isComposing) return
      const cur = hotkeyFromKeyEvent(e)
      if (!cur) return
      const actionId = matchHotkeyAction(hotkeyBindings, cur)
      if (!actionId) return
      e.preventDefault()
      e.stopPropagation()
      dispatchGlobalHotkey(actionId)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [page, hasAnyGlobalHotkey, hotkeyBindings, dispatchGlobalHotkey])

  const hasActiveChat = !!activeChat
  const composerProps = useWorkspaceComposerProps({
    controller,
    s,
    display,
    chatTree,
    msgView,
    composerTools,
    composerRef,
    composerInputRef,
    onClickOpenImageViewer,
    activeTargetKind,
    activeWorkspaceId,
    activeChatTargetId: String(activeChatTargetId || ''),
    activeChatId: String(activeChatId || ''),
    activeRole,
    openImagePicker,
    roleSessionControlsEnabled,
    hasActiveChat,
    onSend,
    onStop,
    onPaste,
    settingsVersion,
    domainVersion,
  })

  const { sessionPage, emptyOverlay, treeElement, composerElement } = useWorkspaceViewportElements({
    controller,
    s,
    display,
    activeRole,
    activeTargetKind,
    activeWorkspace,
    activeWorkspaceRoles,
    prevAiMidByAssistantId,
    chatAllMessagesRaw,
    msgView,
    msgActions,
    chatTree,
    treeSuppressClickRef,
    treeHighlightEdgeKeys,
    uiBusy,
    settingsVersion,
    domainVersion,
    transparentChatBg,
    bgAlpha,
    composerHeight,
    sessionPageKey,
    sessionVisibleKey,
    messageLayoutSignature,
    revealMessageRef,
    onClickOpenImageViewer,
    renderChat,
    chatSwitch,
    openingChatMeta,
    openPluginSettings: sessionPickers.openPluginSettings,
    composerProps,
  })

  const overlay = useWorkspaceOverlayProps({
    controller,
    s,
    domainVersion,
    display,
    activeWorkspaceRoles,
    activeRole,
    activeWorkspaceId,
    activeTargetKind,
    roleSessionControlsEnabled,
    uiBusy,
    imagePicker,
    msgActions,
    onNodeRemoving,
    composerTools,
    sessionPickers,
    favoritesOpen,
    favHooks,
    isSendingThisChat,
    navProps,
    runningSessionsOpen,
    runningSessions,
    activeRunningSessionKey,
  })

  return (
    <>
      <TopBarSurface
        page={page}
        topbarOpacity={display.topbarOpacity}
        topbarBlur={display.topbarBlur}
        standaloneWindowControls={standaloneWindowControls}
        onTopbarPointerDown={onTopbarPointerDown}
        onCloseSettings={sessionPickers.closePluginSettings}
        nav={navProps.navControlsProps}
      />

      <Box sx={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'row' }}>
        {sidebarVisible && display.leftSidebarPanels.length > 0 ? (
          <SidebarSurface {...navProps.leftSidebarProps} />
        ) : null}

        <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
          <SessionViewport
            frozen={!isChatView}
            visible={isChatView}
            chatPaneRef={chatPaneRef}
            transparentChatBg={transparentChatBg}
            switching={chatSwitch.switching}
            activeKey={sessionPageKey}
            visibleKey={sessionVisibleKey}
            keys={sessionKeepAliveKeys}
            activeScrollRef={chatRootRef}
            onPainted={chatSwitch.notifyPainted}
            activePage={sessionPage}
            emptyOverlay={emptyOverlay}
            extras={treeElement}
            composer={composerElement}
          />

          <HomeSurface
            visible={isHomeView}
            transparentChatBg={transparentChatBg}
            controller={controller}
            onOpenRoleSession={navProps.entityBrowserDialogProps.onOpenRoleSession}
            onOpenWorkspaceSession={navProps.entityBrowserDialogProps.onOpenWorkspaceSession}
          />

          {/* 全局弹层区：刻意放在页面冻结子树之外。 */}
          <OverlaySurface
            imagePicker={overlay.overlayImagePicker}
            messageMenus={overlay.overlayMessageMenus}
            composerControls={overlay.overlayComposerControls}
            rolePicker={overlay.overlayRolePicker}
            entityBrowser={overlay.overlayEntityBrowser}
            favorites={overlay.overlayFavorites}
            contextMenus={overlay.overlayContextMenus}
            favoriteDialogs={overlay.overlayFavoriteDialogs}
            sessionDialogs={overlay.overlaySessionDialogs}
            runningSessions={overlay.overlayRunningSessions}
          />

          {settingsSurface}
        </Box>

        {sidebarVisible && display.rightSidebarPanels.length > 0 ? (
          <SidebarSurface {...navProps.rightSidebarProps} />
        ) : null}
      </Box>

      <SidebarResizeLine lineRef={navProps.sidebarResizeLeft.lineRef} active={navProps.sidebarResizeLeft.resizing} />
      <SidebarResizeLine lineRef={navProps.sidebarResizeRight.lineRef} active={navProps.sidebarResizeRight.resizing} />
    </>
  )
})

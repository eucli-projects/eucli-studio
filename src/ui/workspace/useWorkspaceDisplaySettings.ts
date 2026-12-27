import * as React from 'react'
import { clampNum } from '../utils/numbers'
import { formatModelRefDisplayText, normalizeModelRef } from '../../domain/modelRefUtils'
import { roleDefaultModelRef } from '../../domain/roleModelCandidates'
import { chatReasoningEffort, effectiveReasoningEffort, modelReasoningProfileFromModelRef, reasoningEffortLabel } from '../../domain/reasoning'
import { normalizeReasoningDisplayMode, normalizeReasoningRenderEnabled } from '../../domain/reasoningDisplay'
import {
  normalizeWorkProcessDisplayEnabled,
  normalizeWorkProcessDisplayMode,
  normalizeWorkProcessInnerScrollChainingEnabled,
  normalizeWorkProcessInnerScrollEnabled,
  normalizeWorkProcessInnerScrollHeight,
  normalizeWorkProcessInnerScrollWidth,
} from '../../domain/workProcessDisplay'
import { normalizeMessageOffscreenSkipEnabled } from '../../domain/messageOffscreen'
import { normalizeSessionKeepAliveLimit } from '../../domain/sessionKeepAlive'
import { normalizeComposerMinRows, normalizeComposerModelShowProvider, normalizeComposerRadius, normalizeComposerWidthPercent } from '../../domain/composerAppearance'
import { normalizeSessionScrollStepPercent } from '../../domain/sessionScrollSettings'
import { normalizeComposerToolsLayout } from '../../domain/composerToolsLayout'
import {
  normalizeComposerBlur,
  normalizeComposerOpacity,
  normalizeTopbarBlur,
  normalizeTopbarOpacity,
} from '../../domain/appearanceSettings'
import { chatStreamEnabled } from '../../domain/chatStream'
import {
  chatPermissionMode,
  effectivePermissionMode,
  hasCustomPermissionMode,
  permissionModeLabel,
} from '../../domain/permissionMode'
import {
  SIDEBAR_LAYOUT_SETTING_KEY,
  panelsOnSidebarSide,
  resolveSidebarLayout,
} from '../../domain/sidebarLayout'
import { DESK_HOVER_ROLE_ICON_SETTING_KEY, normalizeDeskHoverRoleIcon } from '../../domain/desks'
import { FAVORITE_HOVER_ROLE_ICON_SETTING_KEY, normalizeFavoriteHoverRoleIcon } from '../../domain/favoriteFolderSettings'
import { chatSettingsTargetKey } from '../../controller/chatSessionTarget'
import { resolveActiveChatNav } from '../../domain/chatNavigation'
import type { HookPromptLibrary } from '../../domain/hookPrompt'

const EMPTY_TREE_HIGHLIGHT_EDGE_KEYS = new Set<string>()

export function readColdShellSnapshot(s: any, data: any) {
  const roles = Array.isArray(data?.roles) ? data.roles : []
  const workspaces = Array.isArray((data as any)?.workspaces) ? ((data as any).workspaces as any[]) : []
  const providers = Array.isArray(data?.settings?.providers) ? data.settings.providers : []
  const modelGroups = Array.isArray((s as any)?.modelGroups?.items) ? (s as any).modelGroups.items : []
  const hookPrompts = (s as any)?.hookPrompts && typeof (s as any).hookPrompts === 'object' ? (s as any).hookPrompts : { loading: false, error: '', library: { presets: [] } as HookPromptLibrary }
  const placeholders = (s as any)?.placeholders && typeof (s as any).placeholders === 'object' ? (s as any).placeholders : { loading: false, error: '', library: { placeholders: [], folders: [] }, preview: { text: '', problems: [] }, problems: [], dependencyTree: { name: '' } }
  const systemPlugins = (s as any)?.systemPlugins && typeof (s as any).systemPlugins === 'object' ? (s as any).systemPlugins : { loading: false, error: '', items: [], selectedPluginId: '', selectedPlugin: null, availableInterfaces: [] }
  const providerPlugins = (s as any)?.providerPlugins && typeof (s as any).providerPlugins === 'object' ? (s as any).providerPlugins : { loading: false, error: '', items: [], selectedPluginId: '', selectedPlugin: null, detailsById: {}, installStates: {}, authStatusByProvider: {}, authSessionByProvider: {}, authBusyByProvider: {}, authErrorByProvider: {} }
  return { roles, workspaces, providers, modelGroups, hookPrompts, placeholders, systemPlugins, providerPlugins }
}

export function isNearBottom(el: HTMLElement, thresholdPx = 24) {
  const gap = el.scrollHeight - el.scrollTop - el.clientHeight
  return Math.ceil(gap) <= thresholdPx
}

export function openImageViewerFromClick(controller: any, e: React.MouseEvent) {
  const t = e.target as any
  if (!(t instanceof Element)) return
  const img = t.closest?.('img[data-fw-img="1"]')
  if (!img || !(img instanceof HTMLImageElement)) return
  const src = String(img.getAttribute('src') || '').trim()
  if (!src) return
  e.preventDefault()
  e.stopPropagation()
  controller.actions.openImageViewer(e.currentTarget as any, img)
}

export function sameStringSet(prev: ReadonlySet<string>, next: ReadonlySet<string>): boolean {
  if (prev.size !== next.size) return false
  for (const item of next) {
    if (!prev.has(item)) return false
  }
  return true
}

export function useWorkspaceDisplaySettings(params: {
  s: any
  data: any
  appDataVersion: number
  settingsVersion: number
  domainVersion: string
  activeSessionVersion: number
  activeTargetKind: 'role' | 'workspace'
  activeChatTargetId: string
  activeChatId: string
  activeRole: any
  activeChat: any
  chatFontSize: number
  chatFontFamily: string
  chatLetterSpacing: number
  chatLineHeight: number
}) {
  const {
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
  } = params

  const roles = Array.isArray(data?.roles) ? data.roles : []
  const workspaces = Array.isArray((data as any)?.workspaces) ? ((data as any).workspaces as any[]) : []
  const providers = Array.isArray(data?.settings?.providers) ? data.settings.providers : []
  const modelGroups = Array.isArray((s as any)?.modelGroups?.items) ? (s as any).modelGroups.items : []
  const hookPrompts =
    (s as any)?.hookPrompts && typeof (s as any).hookPrompts === 'object'
      ? (s as any).hookPrompts
      : { loading: false, error: '', library: { presets: [] } as HookPromptLibrary }

  const topbarOpacity = normalizeTopbarOpacity(data?.settings?.topbarOpacity)
  const topbarBlur = normalizeTopbarBlur(data?.settings?.topbarBlur)
  const composerOpacity = normalizeComposerOpacity(data?.settings?.composerOpacity)
  const composerBlur = normalizeComposerBlur(data?.settings?.composerBlur)
  const composerWidthPercent = normalizeComposerWidthPercent(data?.settings?.composerWidthPercent)
  const composerMinRows = normalizeComposerMinRows(data?.settings?.composerMinRows)
  const composerRadius = normalizeComposerRadius(data?.settings?.composerRadius)
  const sessionScrollStepRatio = normalizeSessionScrollStepPercent((data?.settings as any)?.sessionScrollStepPercent) / 100
  const composerModelShowProvider = normalizeComposerModelShowProvider(data?.settings?.composerModelShowProvider)
  const composerToolsLayoutSource = (data?.settings as any)?.composerToolsLayout
  const composerToolsLayout = React.useMemo(
    () => normalizeComposerToolsLayout(composerToolsLayoutSource),
    [composerToolsLayoutSource, settingsVersion],
  )
  const renderSafetyPolicy = (() => {
    const v = String((data?.settings as any)?.renderSafetyPolicy || 'original').trim()
    return v === 'unsafe' ? 'unsafe' : v === 'baseline' ? 'baseline' : 'original'
  })()
  const userMessageCollapseEnabled = !!data?.settings?.userMessageCollapseEnabled
  const userMessageCollapseLines = clampNum(Number(data?.settings?.userMessageCollapseLines ?? 8), 1, 50)
  const reasoningDisplayMode = normalizeReasoningDisplayMode(data?.settings?.reasoningDisplayMode)
  const reasoningRenderEnabled = normalizeReasoningRenderEnabled(data?.settings?.reasoningRenderEnabled)
  const workProcessDisplayEnabled = normalizeWorkProcessDisplayEnabled(data?.settings?.workProcessDisplayEnabled)
  const workProcessDisplayMode = normalizeWorkProcessDisplayMode(data?.settings?.workProcessDisplayMode)
  const workProcessInnerScrollEnabled = normalizeWorkProcessInnerScrollEnabled(data?.settings?.workProcessInnerScrollEnabled)
  const workProcessInnerScrollHeight = normalizeWorkProcessInnerScrollHeight(data?.settings?.workProcessInnerScrollHeight)
  const workProcessInnerScrollWidth = normalizeWorkProcessInnerScrollWidth(data?.settings?.workProcessInnerScrollWidth)
  const workProcessInnerScrollChainingEnabled = normalizeWorkProcessInnerScrollChainingEnabled(
    data?.settings?.workProcessInnerScrollChainingEnabled,
  )
  const messageOffscreenSkipEnabled = normalizeMessageOffscreenSkipEnabled(data?.settings?.messageOffscreenSkipEnabled)
  const sessionKeepAliveLimit = normalizeSessionKeepAliveLimit((data?.settings as any)?.sessionKeepAliveLimit)
  const stickersEnabled = !!data?.settings?.stickers?.enabled
  const stickerMap = data?.settings?.stickers?.map

  const sidebarLayoutSource = (data?.settings as any)?.[SIDEBAR_LAYOUT_SETTING_KEY]
  const sidebarLayout = React.useMemo(
    () => resolveSidebarLayout(data?.settings),
    [sidebarLayoutSource, settingsVersion],
  )
  const leftSidebarPanels = React.useMemo(() => panelsOnSidebarSide(sidebarLayout, 'left'), [sidebarLayout])
  const rightSidebarPanels = React.useMemo(() => panelsOnSidebarSide(sidebarLayout, 'right'), [sidebarLayout])

  const deskHoverShowsRoleIcon = normalizeDeskHoverRoleIcon(
    (data?.settings as any)?.[DESK_HOVER_ROLE_ICON_SETTING_KEY],
  )
  const favoriteHoverShowsRoleIcon = normalizeFavoriteHoverRoleIcon(
    (data?.settings as any)?.[FAVORITE_HOVER_ROLE_ICON_SETTING_KEY],
  )

  const chatSettingsSavingByTarget = (s as any)?.chatSettings?.savingByTarget
  const activeChatSettingsTargetKey =
    activeChatTargetId && activeChatId
      ? chatSettingsTargetKey({ kind: activeTargetKind, targetId: activeChatTargetId, sessionId: activeChatId })
      : ''
  const chatSettingsSavingStatuses = React.useMemo(() => {
    if (!chatSettingsSavingByTarget || typeof chatSettingsSavingByTarget !== 'object') return []
    return Object.values(chatSettingsSavingByTarget).filter(
      (item: any) =>
        chatSettingsTargetKey({
          kind: String(item?.kind || '') as any,
          targetId: String(item?.targetId || ''),
          sessionId: String(item?.sessionId || ''),
        }) === activeChatSettingsTargetKey,
    ) as any[]
  }, [appDataVersion, activeSessionVersion, chatSettingsSavingByTarget, activeChatSettingsTargetKey])
  const chatSettingsSavingFor = React.useCallback(
    (action: string) => chatSettingsSavingStatuses.find((item: any) => String(item?.action || '') === action) || null,
    [chatSettingsSavingStatuses],
  )
  const chatSettingsReasoningSaving = !!chatSettingsSavingFor('reasoning')
  const chatSettingsPermissionSaving = !!chatSettingsSavingFor('permission')
  const chatSettingsStreamSaving = !!chatSettingsSavingFor('stream')
  const chatSettingsHookSaving = !!chatSettingsSavingFor('hook')

  const formatModelRefText = React.useCallback(
    (modelRef: any) => formatModelRefDisplayText(modelRef, providers, modelGroups),
    [providers, modelGroups],
  )

  const chatOverride = (activeChat && typeof activeChat === 'object' ? (activeChat as any).modelOverride : null) as any
  const chatOverrideKind = String(chatOverride?.kind || '').trim()
  const chatOverrideProviderId = String(chatOverride?.providerId || '').trim()
  const chatOverrideGroupId = String(chatOverride?.groupId || '').trim()
  const chatOverrideModelId = String(chatOverride?.modelId || '').trim()
  const chatOverrideRef = React.useMemo(
    () => normalizeModelRef(chatOverride),
    [chatOverrideKind, chatOverrideProviderId, chatOverrideGroupId, chatOverrideModelId],
  )
  const hasChatOverride = !!chatOverrideRef
  const overrideModelId = String(chatOverrideRef?.modelId || '').trim()

  const roleModelRef = React.useMemo(() => roleDefaultModelRef(activeRole), [domainVersion, activeRole])
  const roleModelId = String(roleModelRef?.modelId || '').trim()

  const effectiveModelId = hasChatOverride ? overrideModelId : roleModelId
  const effectiveModelRef = hasChatOverride ? chatOverrideRef : roleModelRef
  const reasoningProfile = React.useMemo(
    () => modelReasoningProfileFromModelRef(effectiveModelRef, providers, modelGroups),
    [domainVersion, effectiveModelRef, providers, modelGroups],
  )
  const activeChatReasoningEffort = chatReasoningEffort(activeChat)
  const activeEffectiveReasoningEffort = effectiveReasoningEffort(activeChat, reasoningProfile)
  const activeReasoningLabel = reasoningEffortLabel(
    activeEffectiveReasoningEffort,
    s.providerCapabilities?.value?.reasoningEfforts || [],
  )
  const hasChatReasoningOverride = !!activeChatReasoningEffort
  const activeChatPermissionMode = chatPermissionMode(activeChat)
  const activeEffectivePermissionMode = effectivePermissionMode(activeChat)
  const activePermissionModeLabel = permissionModeLabel(
    activeEffectivePermissionMode,
    s.providerCapabilities?.value?.permissionModes || [],
  )
  const hasCustomChatPermissionMode = hasCustomPermissionMode(activeChatPermissionMode)

  const activeHookPromptMode =
    String((activeChat as any)?.hookPromptMode || '').trim() === 'none'
      ? 'none'
      : String((activeChat as any)?.hookPromptMode || '').trim() === 'preset'
        ? 'preset'
        : 'inherit'
  const activeHookPromptPresetId = String((activeChat as any)?.hookPromptPresetId || '').trim()
  const activeStreamOn = chatStreamEnabled(activeChat)
  const roleDefaultHookPromptPresetId = String((activeRole as any)?.hookPromptPresetId || '').trim()
  const hookPromptSelectorDisabled = s.loading || !activeChat
  const hookPromptSelectorDisabledReason = !activeChat
    ? '请先创建或选择会话'
    : chatSettingsHookSaving
      ? 'hook 提示词保存中…'
      : ''

  const baseMessageLayoutSignature = [
    chatFontSize,
    chatFontFamily,
    chatLetterSpacing,
    chatLineHeight,
    userMessageCollapseEnabled ? userMessageCollapseLines : 0,
    reasoningDisplayMode,
    reasoningRenderEnabled ? 1 : 0,
    workProcessDisplayEnabled ? 1 : 0,
    workProcessDisplayMode,
    workProcessInnerScrollEnabled ? workProcessInnerScrollHeight : 0,
    workProcessInnerScrollEnabled ? workProcessInnerScrollWidth : 0,
    renderSafetyPolicy,
    stickersEnabled ? `stickers:${Object.keys(stickerMap || {}).length}` : 'stickers:off',
  ].join('|')

  return {
    roles,
    workspaces,
    providers,
    modelGroups,
    hookPrompts,
    topbarOpacity,
    topbarBlur,
    composerOpacity,
    composerBlur,
    composerWidthPercent,
    composerMinRows,
    composerRadius,
    sessionScrollStepRatio,
    composerModelShowProvider,
    composerToolsLayout,
    renderSafetyPolicy,
    userMessageCollapseEnabled,
    userMessageCollapseLines,
    reasoningDisplayMode,
    reasoningRenderEnabled,
    workProcessDisplayEnabled,
    workProcessDisplayMode,
    workProcessInnerScrollEnabled,
    workProcessInnerScrollHeight,
    workProcessInnerScrollWidth,
    workProcessInnerScrollChainingEnabled,
    messageOffscreenSkipEnabled,
    sessionKeepAliveLimit,
    stickersEnabled,
    stickerMap,
    sidebarLayout,
    leftSidebarPanels,
    rightSidebarPanels,
    deskHoverShowsRoleIcon,
    favoriteHoverShowsRoleIcon,
    chatSettingsReasoningSaving,
    chatSettingsPermissionSaving,
    chatSettingsStreamSaving,
    chatSettingsHookSaving,
    formatModelRefText,
    hasChatOverride,
    effectiveModelId,
    effectiveModelRef,
    reasoningProfile,
    activeChatReasoningEffort,
    activeEffectiveReasoningEffort,
    activeReasoningLabel,
    hasChatReasoningOverride,
    activeEffectivePermissionMode,
    activePermissionModeLabel,
    hasCustomChatPermissionMode,
    activeHookPromptMode,
    activeHookPromptPresetId,
    activeStreamOn,
    roleDefaultHookPromptPresetId,
    hookPromptSelectorDisabled,
    hookPromptSelectorDisabledReason,
    baseMessageLayoutSignature,
  }
}

export function useTreeHighlightEdgeKeys(treeRender: any, lastMsgId: string) {
  return React.useMemo(() => {
    const tr: any = treeRender
    const target = String(lastMsgId || '').trim()
    if (!tr || !target) return EMPTY_TREE_HIGHLIGHT_EDGE_KEYS
    const byId = tr?.byId
    if (!byId || typeof byId.get !== 'function') return EMPTY_TREE_HIGHLIGHT_EDGE_KEYS

    const out = new Set<string>()
    const seen = new Set<string>()
    let cur = target
    let guard = 0
    while (cur && !seen.has(cur) && guard < 6000) {
      guard++
      seen.add(cur)
      const n = byId.get(cur) || null
      if (!n) break
      const p = String(n?.parentId || '').trim()
      if (!p) break
      out.add(`${p}->${cur}`)
      cur = p
    }
    return out
  }, [treeRender, lastMsgId])
}

export function resolveParentMidIfRemovingFocused(
  chatAllById: ReadonlyMap<string, any>,
  focusedMidRaw: string,
  removingMidRaw: string,
  scope: 'single' | 'subtree',
): string {
  const target = String(removingMidRaw || '').trim()
  const focused = String(focusedMidRaw || '').trim()
  if (!target || !focused) return ''
  let affected = scope === 'single' && focused === target
  if (scope === 'subtree') {
    let cursor = focused
    let guard = 0
    while (cursor && guard++ < 6000) {
      if (cursor === target) {
        affected = true
        break
      }
      cursor = String(chatAllById.get(cursor)?.parentMid || '')
    }
  }
  if (!affected) return ''
  return String(chatAllById.get(target)?.parentMid || '')
}

export function useWorkspaceChatNav(params: {
  appDataVersion: number
  navigationVersion: number
  activeChatListVersion: number
  activeSessionVersion: number
  s: any
  data: any
  activeTargetKind: 'role' | 'workspace'
  activeWorkspaceId: string
  activeRoleId: string
  activeChat: any
}) {
  const {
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
  } = params
  const prevChatNavRef = React.useRef<ReturnType<typeof resolveActiveChatNav> | null>(null)
  return React.useMemo(() => {
    const next = resolveActiveChatNav({
      loading: !!s.loading,
      kind: activeTargetKind,
      workspaceId: activeWorkspaceId,
      roleId: activeRoleId,
      data,
      state: s,
      activeChat,
    })
    const prev = prevChatNavRef.current
    if (prev && prev.olderId === next.olderId && prev.newerId === next.newerId && prev.lockedReason === next.lockedReason) {
      return prev
    }
    prevChatNavRef.current = next
    return next
  }, [appDataVersion, navigationVersion, activeChatListVersion, activeSessionVersion, s, data, activeTargetKind, activeWorkspaceId, activeRoleId, activeChat])
}

export function resolveOpeningChatMeta(params: {
  activeChat: any
  data: any
  activeChatTargetId: string
  activeChatSelectionBox: any
  activeChatId: string
}) {
  const { activeChat, data, activeChatTargetId, activeChatSelectionBox, activeChatId } = params
  if (activeChat || !data) return null
  const targetId = String(activeChatTargetId || '').trim()
  if (!targetId) return null
  const openingChatId = String(activeChatId || activeChatSelectionBox?.activeChatId || '').trim()
  if (!openingChatId) return null
  const metas = Array.isArray(activeChatSelectionBox?.chatMetas) ? activeChatSelectionBox.chatMetas : []
  return metas.find((m: any) => String(m?.id || '') === openingChatId) || null
}

export function resolveActiveBranchDraft(params: {
  s: any
  activeTargetKind: 'role' | 'workspace'
  activeRole: any
  activeChat: any
}) {
  const { s, activeTargetKind, activeRole, activeChat } = params
  const raw: any = (s as any)?.branchDraft
  const branchDraft =
    activeTargetKind === 'role' &&
    raw &&
    typeof raw === 'object' &&
    String(raw?.roleId || '') === String(activeRole?.id || '') &&
    String(raw?.chatId || '') === String(activeChat?.id || '')
      ? raw
      : null
  const branchDraftKey = branchDraft
    ? `${String(branchDraft?.chatId || '')}:${String(branchDraft?.forkFromMid || '')}:${String(branchDraft?.createdAt || '')}`
    : ''
  return { branchDraft, branchDraftKey }
}

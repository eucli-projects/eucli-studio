import * as React from 'react'
import { Box, Button, Typography } from '@mui/material'
import { TOPBAR_H } from '../appConstants'
import { SessionMessagePage } from '../components/SessionMessagePage'
import { ChatTreeModal } from '../chatTree/ChatTreeModal'
import { ComposerSurface } from '../surfaces/ComposerSurface'
import type { useWorkspaceDisplaySettings } from './useWorkspaceDisplaySettings'

type DisplaySettings = ReturnType<typeof useWorkspaceDisplaySettings>

const SESSION_SCROLL_HOST_SX = { flex: 1, minHeight: 0 } as const

const EMPTY_SESSION_CONTENT = (
  <Typography variant="body2" color="text.secondary">
    还没有消息。输入内容并发送。
  </Typography>
)

export function useWorkspaceComposerProps(params: {
  controller: any
  s: any
  display: DisplaySettings
  chatTree: any
  msgView: any
  composerTools: any
  composerRef: React.RefObject<HTMLDivElement | null>
  composerInputRef: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>
  onClickOpenImageViewer: (e: React.MouseEvent) => void
  activeTargetKind: 'role' | 'workspace'
  activeWorkspaceId: string
  activeChatTargetId: string
  activeChatId: string
  activeRole: any
  openImagePicker: any
  roleSessionControlsEnabled: boolean
  hasActiveChat: boolean
  onSend: any
  onStop: any
  onPaste: any
  settingsVersion: number
  domainVersion: string
}) {
  const {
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
    activeChatTargetId,
    activeChatId,
    activeRole,
    openImagePicker,
    roleSessionControlsEnabled,
    hasActiveChat,
    onSend,
    onStop,
    onPaste,
    settingsVersion,
    domainVersion,
  } = params

  return React.useMemo(
    () => ({
      controller,
      loading: !!s.loading,
      composerRef,
      onClickOpenImageViewer,
      treeOpen: chatTree.treeOpen,
      effectiveTreeView: chatTree.effectiveTreeView,
      treePanelW: chatTree.treePanelW,
      composerOpacity: display.composerOpacity,
      composerBlur: display.composerBlur,
      composerWidthPercent: display.composerWidthPercent,
      composerMinRows: display.composerMinRows,
      composerRadius: display.composerRadius,
      composerModelShowProvider: display.composerModelShowProvider,
      composerToolsLayout: display.composerToolsLayout,
      activeSessionComposerDraftKey: String((s as any).activeSessionComposerDraftKey || ''),
      composerInputRef,
      activeTargetKind,
      activeWorkspaceId,
      activeChatTargetId: String(activeChatTargetId || ''),
      activeChatId: String(activeChatId || ''),
      activeRole,
      roles: display.roles,
      workspaces: display.workspaces,
      activeStopRunId: msgView.activeStopRunId,
      openImagePicker,
      hookPrompts: display.hookPrompts,
      activeHookPromptMode: display.activeHookPromptMode as any,
      activeHookPromptPresetId: display.activeHookPromptPresetId,
      roleDefaultHookPromptPresetId: display.roleDefaultHookPromptPresetId,
      hookPromptSelectorDisabled: display.hookPromptSelectorDisabled,
      chatSettingsHookSaving: display.chatSettingsHookSaving,
      hookPromptSelectorDisabledReason: display.hookPromptSelectorDisabledReason,
      roleSessionControlsEnabled,
      hasChatOverride: display.hasChatOverride,
      effectiveModelId: display.effectiveModelId,
      effectiveModelRef: display.effectiveModelRef,
      openTempModelPicker: composerTools.openTempModelPicker,
      roleModelStepPrevEnabled: composerTools.roleModelStepPrevEnabled,
      roleModelStepNextEnabled: composerTools.roleModelStepNextEnabled,
      stepRoleModelCandidate: composerTools.stepRoleModelCandidate,
      providers: display.providers,
      modelGroups: display.modelGroups,
      reasoningProfile: display.reasoningProfile,
      activeReasoningLabel: display.activeReasoningLabel,
      chatSettingsReasoningSaving: display.chatSettingsReasoningSaving,
      openReasoningPicker: composerTools.openReasoningPicker,
      hasChatReasoningOverride: display.hasChatReasoningOverride,
      activePermissionModeLabel: display.activePermissionModeLabel,
      chatSettingsPermissionSaving: display.chatSettingsPermissionSaving,
      hasCustomPermissionMode: display.hasCustomChatPermissionMode,
      openPermissionPicker: composerTools.openPermissionPicker,
      activeContextTokenUsageText: msgView.activeContextTokenUsageText,
      activeContextTokenUsageShortText: msgView.activeContextTokenUsageShortText,
      activeCacheRateText: msgView.activeCacheRateText,
      activeAsyncToolTaskRunningCount: msgView.activeAsyncToolTaskRunningCount,
      openAsyncToolTasks: composerTools.openAsyncToolTasks,
      activeStreamOn: display.activeStreamOn,
      chatSettingsStreamSaving: display.chatSettingsStreamSaving,
      hasActiveChat,
      onSend,
      onStop,
      onPaste,
    }),
    [
      controller,
      s.loading,
      (s as any).activeSessionComposerDraftKey,
      composerRef,
      onClickOpenImageViewer,
      chatTree.treeOpen,
      chatTree.effectiveTreeView,
      chatTree.treePanelW,
      display.composerOpacity,
      display.composerBlur,
      display.composerWidthPercent,
      display.composerMinRows,
      display.composerRadius,
      display.composerModelShowProvider,
      display.composerToolsLayout,
      composerInputRef,
      activeTargetKind,
      activeWorkspaceId,
      activeChatTargetId,
      activeChatId,
      activeRole,
      display.roles,
      display.workspaces,
      msgView.activeStopRunId,
      openImagePicker,
      display.hookPrompts,
      display.activeHookPromptMode,
      display.activeHookPromptPresetId,
      display.roleDefaultHookPromptPresetId,
      display.hookPromptSelectorDisabled,
      display.chatSettingsHookSaving,
      display.hookPromptSelectorDisabledReason,
      roleSessionControlsEnabled,
      display.hasChatOverride,
      display.effectiveModelId,
      display.effectiveModelRef,
      composerTools.openTempModelPicker,
      composerTools.roleModelStepPrevEnabled,
      composerTools.roleModelStepNextEnabled,
      composerTools.stepRoleModelCandidate,
      display.providers,
      display.modelGroups,
      display.reasoningProfile,
      display.activeReasoningLabel,
      display.chatSettingsReasoningSaving,
      composerTools.openReasoningPicker,
      display.hasChatReasoningOverride,
      display.activePermissionModeLabel,
      display.chatSettingsPermissionSaving,
      display.hasCustomChatPermissionMode,
      composerTools.openPermissionPicker,
      msgView.activeContextTokenUsageText,
      msgView.activeContextTokenUsageShortText,
      msgView.activeCacheRateText,
      msgView.activeAsyncToolTaskRunningCount,
      composerTools.openAsyncToolTasks,
      display.activeStreamOn,
      display.chatSettingsStreamSaving,
      hasActiveChat,
      onSend,
      onStop,
      onPaste,
      settingsVersion,
      domainVersion,
    ],
  )
}

export function useWorkspaceViewportElements(params: {
  controller: any
  s: any
  display: DisplaySettings
  activeRole: any
  activeTargetKind: 'role' | 'workspace'
  activeWorkspace: any
  activeWorkspaceRoles: any[]
  prevAiMidByAssistantId: any
  chatAllMessagesRaw: any[]
  msgView: any
  msgActions: any
  chatTree: any
  treeSuppressClickRef: React.MutableRefObject<boolean>
  treeHighlightEdgeKeys: Set<string>
  uiBusy: boolean
  settingsVersion: number
  domainVersion: string
  transparentChatBg: boolean
  bgAlpha: number
  composerHeight: number
  sessionPageKey: string
  sessionVisibleKey: string
  messageLayoutSignature: string
  revealMessageRef: React.MutableRefObject<((mid: string) => void) | null>
  onClickOpenImageViewer: (e: React.MouseEvent) => void
  renderChat: any
  chatSwitch: any
  openingChatMeta: any
  openPluginSettings: (tab?: any) => void
  composerProps: any
}) {
  const {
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
    openPluginSettings,
    composerProps,
  } = params

  const messageListProps = React.useMemo(
    () => ({
      controller,
      roles: display.roles,
      activeRole,
      activeTargetKind,
      activeVisibleRunCards: msgView.activeVisibleRunCards,
      prevAiMidByAssistantId,
      assistantSiblingsByPrevAiMid: msgView.assistantSiblingsByPrevAiMid,
      chatAllMessagesRaw,
      expandedToolMsgIds: msgActions.expandedToolMsgIds,
      expandedUserMsgIds: msgActions.expandedUserMsgIds,
      editingMsg: msgActions.editingMsg,
      loading: s.loading,
      uiBusy,
      userMessageCollapseEnabled: display.userMessageCollapseEnabled,
      userMessageCollapseLines: display.userMessageCollapseLines,
      reasoningDisplayMode: display.reasoningDisplayMode,
      reasoningRenderEnabled: display.reasoningRenderEnabled,
      liveToolProcessSignature: msgView.liveToolProcessSignature,
      workProcessDisplayEnabled: display.workProcessDisplayEnabled,
      workProcessDisplayMode: display.workProcessDisplayMode,
      workProcessInnerScrollEnabled: display.workProcessInnerScrollEnabled,
      workProcessInnerScrollHeight: display.workProcessInnerScrollHeight,
      workProcessInnerScrollWidth: display.workProcessInnerScrollWidth,
      workProcessInnerScrollChainingEnabled: display.workProcessInnerScrollChainingEnabled,
      stickersEnabled: display.stickersEnabled,
      stickerMap: display.stickerMap,
      renderSafetyPolicyKey: display.renderSafetyPolicy,
      formatModelRefText: display.formatModelRefText,
      messageMutationBlocked: msgActions.messageMutationBlocked,
      onMessageContextMenu: msgActions.onMessageContextMenu,
      onToggleToolMessage: msgActions.toggleExpandedToolMsg,
      onToggleUserMessage: msgActions.toggleExpandedUserMsg,
      onEditTextChange: msgActions.setEditingMsgText,
      onCancelEditMessage: msgActions.cancelEditMessage,
      onSaveEditMessage: msgActions.saveEditMessage,
      onStartEditMessage: msgActions.startEditMessage,
      onCopyMessageText: msgActions.copyMessageText,
      onSwitchBranchSibling: msgActions.switchBranchSibling,
      onRegenerate: msgActions.openRegenConfirm,
      onDeleteMessage: msgActions.openDeleteMessageConfirm,
    }),
    [
      controller,
      display.roles,
      activeRole,
      activeTargetKind,
      msgView.activeVisibleRunCards,
      prevAiMidByAssistantId,
      msgView.assistantSiblingsByPrevAiMid,
      chatAllMessagesRaw,
      msgActions.expandedToolMsgIds,
      msgActions.expandedUserMsgIds,
      msgActions.editingMsg,
      s.loading,
      uiBusy,
      display.userMessageCollapseEnabled,
      display.userMessageCollapseLines,
      display.reasoningDisplayMode,
      display.reasoningRenderEnabled,
      msgView.liveToolProcessSignature,
      display.workProcessDisplayEnabled,
      display.workProcessDisplayMode,
      display.workProcessInnerScrollEnabled,
      display.workProcessInnerScrollHeight,
      display.workProcessInnerScrollWidth,
      display.workProcessInnerScrollChainingEnabled,
      display.stickersEnabled,
      display.stickerMap,
      display.renderSafetyPolicy,
      display.formatModelRefText,
      msgActions.messageMutationBlocked,
      msgActions.onMessageContextMenu,
      msgActions.toggleExpandedToolMsg,
      msgActions.toggleExpandedUserMsg,
      msgActions.setEditingMsgText,
      msgActions.cancelEditMessage,
      msgActions.saveEditMessage,
      msgActions.startEditMessage,
      msgActions.copyMessageText,
      msgActions.switchBranchSibling,
      msgActions.openRegenConfirm,
      msgActions.openDeleteMessageConfirm,
      settingsVersion,
      domainVersion,
    ],
  )

  const scrollSx = React.useMemo(
    () => ({
      height: '100%',
      overflowX: 'hidden',
      overflowAnchor: 'none',
      pl: 2,
      pr: chatTree.treeOpen && chatTree.effectiveTreeView === 'right' ? `calc(16px + ${Math.round(chatTree.treePanelW)}px)` : 2,
      pt: `calc(${TOPBAR_H}px + 16px)`,
      bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-paper-muted)',
      paddingBottom: `calc(${Math.max(0, composerHeight)}px + 24px)`,
    }),
    [chatTree.treeOpen, chatTree.effectiveTreeView, chatTree.treePanelW, transparentChatBg, composerHeight],
  )

  const hasRenderMessages = chatAllMessagesRaw.length > 0
  const sessionPage = React.useMemo(
    () =>
      sessionPageKey ? (
        <SessionMessagePage
          sessionKey={sessionPageKey}
          messages={msgView.renderMessages}
          hasMessages={hasRenderMessages}
          activeRunTailPendingMessage={msgView.activeRunTailPendingMessage}
          layoutSignature={messageLayoutSignature}
          messageOffscreenEnabled={display.messageOffscreenSkipEnabled}
          revealMessageRef={revealMessageRef}
          emptyContent={EMPTY_SESSION_CONTENT}
          messageListProps={messageListProps}
          scrollHostSx={SESSION_SCROLL_HOST_SX}
          scrollSx={scrollSx}
          onClick={onClickOpenImageViewer}
        />
      ) : null,
    [
      sessionPageKey,
      msgView.renderMessages,
      hasRenderMessages,
      msgView.activeRunTailPendingMessage,
      messageLayoutSignature,
      display.messageOffscreenSkipEnabled,
      revealMessageRef,
      messageListProps,
      scrollSx,
      onClickOpenImageViewer,
    ],
  )

  const emptyOverlay = React.useMemo(() => {
    if (sessionPageKey || sessionVisibleKey) return null
    return (
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          overflowY: 'auto',
          pl: 2,
          pr: chatTree.treeOpen && chatTree.effectiveTreeView === 'right' ? `calc(16px + ${Math.round(chatTree.treePanelW)}px)` : 2,
          pt: `calc(${TOPBAR_H}px + 16px)`,
          bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-paper-muted)',
          paddingBottom: `calc(${Math.max(0, composerHeight)}px + 24px)`,
        }}
      >
        {s.loading ? (
          <Typography variant="body2" color="text.secondary">
            加载中…
          </Typography>
        ) : activeTargetKind === 'workspace' && !activeWorkspace ? (
          <Typography variant="body2" color="text.secondary">
            请选择工作区
          </Typography>
        ) : activeTargetKind === 'workspace' && !activeWorkspaceRoles.length ? (
          <Box>
            <Typography variant="body2" color="text.secondary">
              当前工作区还没有注册角色。
            </Typography>
            <Button size="small" variant="contained" sx={{ mt: 1 }} onClick={() => openPluginSettings('workspaces')}>
              去注册角色
            </Button>
          </Box>
        ) : !activeRole ? (
          <Typography variant="body2" color="text.secondary">
            请选择角色
          </Typography>
        ) : !renderChat ? (
          chatSwitch.failed ? (
            <Box role="alert" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Typography variant="body2" color="error">
                会话加载失败：{chatSwitch.failedReason || '未知错误'}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="contained" onClick={() => chatSwitch.retryLoad()}>
                  重试
                </Button>
              </Box>
            </Box>
          ) : openingChatMeta ? (
            <Box role="status" aria-live="polite" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              {[0, 1, 2].map((i) => (
                <Box
                  key={i}
                  sx={{
                    height: i === 0 ? 56 : 96,
                    borderRadius: 3,
                    bgcolor: 'var(--studio-paper)',
                    border: '1px solid var(--studio-border)',
                    opacity: 0.6,
                  }}
                />
              ))}
              <Typography variant="caption" color="text.secondary">
                正在打开「{String((openingChatMeta as any)?.title || '会话')}」…
              </Typography>
            </Box>
          ) : (
            EMPTY_SESSION_CONTENT
          )
        ) : (
          EMPTY_SESSION_CONTENT
        )}
      </Box>
    )
  }, [
    sessionPageKey,
    sessionVisibleKey,
    s.loading,
    activeTargetKind,
    activeWorkspace,
    activeWorkspaceRoles,
    activeRole,
    renderChat,
    chatSwitch.failed,
    chatSwitch.failedReason,
    chatSwitch.retryLoad,
    openingChatMeta,
    openPluginSettings,
    transparentChatBg,
    chatTree.treeOpen,
    chatTree.effectiveTreeView,
    chatTree.treePanelW,
    composerHeight,
  ])

  const treeElement = React.useMemo(
    () => (
      <ChatTreeModal
        treeOpen={chatTree.treeOpen}
        effectiveTreeView={chatTree.effectiveTreeView}
        treePanelW={chatTree.treePanelW}
        treeResizing={chatTree.treeResizing}
        transparentChatBg={transparentChatBg}
        bgAlpha={bgAlpha}
        onTreeSplitterPointerDown={chatTree.onTreeSplitterPointerDown}
        onTreeSplitterPointerMove={chatTree.onTreeSplitterPointerMove}
        endTreeResize={chatTree.endTreeResize}
        setTreePan={chatTree.setTreePan}
        setTreeScale={chatTree.setTreeScale}
        treeViewRef={chatTree.treeViewRef}
        scheduleTreeViewTransform={chatTree.scheduleTreeViewTransform}
        applyTreeViewTransform={chatTree.applyTreeViewTransform}
        treeDir={chatTree.treeDir}
        cycleTreeDir={chatTree.cycleTreeDir}
        treeDragging={chatTree.treeDragging}
        onTreePointerDown={chatTree.onTreePointerDown}
        onTreePointerMove={chatTree.onTreePointerMove}
        endTreeDrag={chatTree.endTreeDrag}
        onTreeWheel={chatTree.onTreeWheel}
        treeHostRightRef={chatTree.treeHostRightRef}
        treeHostFloatRef={chatTree.treeHostFloatRef}
        treeViewportRef={chatTree.treeViewportRef}
        treeSuppressClickRef={treeSuppressClickRef}
        treeRender={chatTree.treeRender}
        treeFocusMid={chatTree.treeFocusMid}
        treeHighlightEdgeKeys={treeHighlightEdgeKeys}
        treePop={chatTree.treePop}
        setTreePop={chatTree.setTreePop}
        jumpToMessage={chatTree.jumpToMessage}
        onTreeNodeContextMenu={msgActions.onTreeNodeContextMenu}
        closeTreeModal={chatTree.closeTreeModal}
      />
    ),
    [
      chatTree.treeOpen,
      chatTree.effectiveTreeView,
      chatTree.treePanelW,
      chatTree.treeResizing,
      transparentChatBg,
      bgAlpha,
      chatTree.onTreeSplitterPointerDown,
      chatTree.onTreeSplitterPointerMove,
      chatTree.endTreeResize,
      chatTree.setTreePan,
      chatTree.setTreeScale,
      chatTree.treeViewRef,
      chatTree.scheduleTreeViewTransform,
      chatTree.applyTreeViewTransform,
      chatTree.treeDir,
      chatTree.cycleTreeDir,
      chatTree.treeDragging,
      chatTree.onTreePointerDown,
      chatTree.onTreePointerMove,
      chatTree.endTreeDrag,
      chatTree.onTreeWheel,
      chatTree.treeHostRightRef,
      chatTree.treeHostFloatRef,
      chatTree.treeViewportRef,
      treeSuppressClickRef,
      chatTree.treeRender,
      chatTree.treeFocusMid,
      treeHighlightEdgeKeys,
      chatTree.treePop,
      chatTree.setTreePop,
      chatTree.jumpToMessage,
      msgActions.onTreeNodeContextMenu,
      chatTree.closeTreeModal,
    ],
  )

  const composerElement = React.useMemo(() => <ComposerSurface {...composerProps} />, [composerProps])

  return { sessionPage, emptyOverlay, treeElement, composerElement }
}

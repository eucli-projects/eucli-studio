import * as React from 'react'
import {
  SIDEBAR_PANEL_DEFINITIONS,
  type SidebarPanelId,
  type SidebarSide,
} from '../../domain/sidebarLayout'
import {
  deskAllRefs,
  hasExpandedDeskGroups,
  type DeskEntry,
  type DeskGroup,
  type DeskGroupDisbandPlan,
} from '../../domain/desks'
import {
  ACTIVE_DESK_UI_KEY,
  activeDeskSpace,
  defaultSessionDesks,
  deskSpaceItemCount,
  normalizeSessionDesks,
  planDeskSpaceDelete,
  type DeskSpace,
  type DeskSpaceDeletePlan,
} from '../../domain/deskSpaces'
import { sessionRefScopes } from '../../domain/sessionRefScope'
import {
  getDeskDrafts,
  getDeskDraftsVersion,
  subscribeDeskDrafts,
  type DeskDraft,
} from '../../domain/deskDrafts'
import {
  planUnifiedDeskGroupDisband,
  resolveUnifiedDeskRows,
} from '../../domain/deskUnified'
import { refreshScopes } from '../../domain/uiRefreshScope'
import { workspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import type { ChatSessionRunNotice } from '../chatSessionRunObservations'
import {
  deskEntryNoticeKey,
  resolveBackgroundDesksNoticeSummary,
  resolveDeskNoticeDot,
  type DeskNoticeDotKind,
} from '../deskNotice'
import { useScopedUiVersion, useScopedUiVersions } from '../hooks/useScopedUiVersion'
import type { SidebarTabsVariant } from '../../domain/sidebarTabs'
import { SidebarFrame } from './SidebarFrame'
import { SidebarTabsHeader, type SidebarTabItem } from './SidebarTabsHeader'
import { FavoriteFoldersBrowser, type FavoriteFoldersBrowserProps } from './favorites/FavoriteFoldersBrowser'
import { DeskChatList } from './sidebar-b/DeskChatList'
import { DeskToolbar } from './sidebar-b/DeskToolbar'
import { DeskSpaceDeleteDialog } from './sidebar-b/DeskSwitcherMenus'
import {
  DeskGroupTagMenu,
  DeskGroupTagRemoveDialog,
  DeskGroupTagRenameDialog,
  type DeskGroupTagMenuState,
} from './sidebar-b/DeskGroupTagMenus'

const PANEL_LABEL_BY_ID: Readonly<Record<SidebarPanelId, string>> = Object.fromEntries(
  SIDEBAR_PANEL_DEFINITIONS.map((def) => [def.id, def.label]),
) as Record<SidebarPanelId, string>

// 内存草稿是模块级可变状态：订阅版本号，再按版本取快照。
function useDeskDrafts(): DeskDraft[] {
  const version = React.useSyncExternalStore(subscribeDeskDrafts, getDeskDraftsVersion, getDeskDraftsVersion)
  return React.useMemo(() => getDeskDrafts(), [version])
}

export type SidebarBPanelProps = {
  side: SidebarSide
  /** 当前槽位分配到的侧边栏模块列表（缺省兼容旧测试：全部模块）。 */
  panels?: readonly SidebarPanelId[]
  width: number
  sidebarRef: React.Ref<HTMLElement>
  resizing: boolean
  onSplitterPointerDown: (e: React.PointerEvent) => void
  topbarOpacity: number
  topbarBlur: number
  tab: SidebarPanelId
  onTabChange: (tab: SidebarPanelId) => void
  tabsVariant: SidebarTabsVariant
  favoritesBrowser: FavoriteFoldersBrowserProps
  controller: any
  data: any
  activeChatId: string
  runningChatIds: ReadonlySet<string>
  /** 会话运行通知（键 ＝ targetKind:targetId:chatId）：桌面行尾的红 / 绿点看它。 */
  chatSessionRunNotices: Readonly<Record<string, ChatSessionRunNotice>>
  /** 正卡在「等待确认」的会话键：桌面行尾的黄点看它。 */
  waitingConfirmationKeys: ReadonlySet<string>
  hoverShowsRoleIcon: boolean
  onOpenDeskEntry: (entry: DeskEntry) => void
  onRemoveDeskEntry: (entry: DeskEntry) => void
  onOpenDeskDraft?: (draft: DeskDraft) => void
  onRemoveDeskDraft?: (draft: DeskDraft) => void
  onDismissDeskNotice: (entry: DeskEntry) => void
  onDeskEntryContextMenu: (event: React.MouseEvent, entry: DeskEntry) => void
}

const DEFAULT_PANELS: readonly SidebarPanelId[] = ['desk', 'favorites']

// 通用侧边栏槽位面板：左、右两个侧边栏共用它，只渲染当前被分配到该侧的模块。
// 未来扩展新的侧边栏系统时，只需在注册表登记并在下方分派对应渲染分支即可。
export const SidebarBPanel = React.memo(function SidebarBPanel(props: SidebarBPanelProps) {
  const {
    side,
    panels = DEFAULT_PANELS,
    width,
    sidebarRef,
    resizing,
    onSplitterPointerDown,
    topbarOpacity,
    topbarBlur,
    tab: requestedTab,
    onTabChange,
    tabsVariant,
    favoritesBrowser,
    controller,
    data,
    activeChatId,
    runningChatIds,
    chatSessionRunNotices,
    waitingConfirmationKeys,
    hoverShowsRoleIcon,
    onOpenDeskEntry,
    onRemoveDeskEntry,
    onOpenDeskDraft,
    onRemoveDeskDraft,
    onDismissDeskNotice,
    onDeskEntryContextMenu,
  } = props

  const activeTab: SidebarPanelId = panels.includes(requestedTab) ? requestedTab : panels[0] || 'desk'
  const hasDeskPanel = panels.includes('desk')

  const tabs = React.useMemo<SidebarTabItem<SidebarPanelId>[]>(
    () => panels.map((id) => ({ value: id, label: PANEL_LABEL_BY_ID[id] || id })),
    [panels],
  )

  // 仅在包含工作桌面模块时订阅桌面数据域；另一侧不含桌面模块时保持零额外订阅。
  const desksVersion = useScopedUiVersion(controller, refreshScopes.entities('desks'), hasDeskPanel)
  const deskSource = (data as any)?.desks
  const preferredActiveDeskId = (data as any)?.ui?.[ACTIVE_DESK_UI_KEY]

  const sessionDesks = React.useMemo(
    () => (hasDeskPanel ? normalizeSessionDesks(deskSource) : defaultSessionDesks()),
    [hasDeskPanel, deskSource, desksVersion],
  )
  const activeDesk = React.useMemo(
    () => activeDeskSpace(sessionDesks, preferredActiveDeskId),
    [sessionDesks, preferredActiveDeskId],
  )
  const otherDesks = React.useMemo(
    () => sessionDesks.desks.filter((desk) => desk.id !== activeDesk.id),
    [sessionDesks, activeDesk.id],
  )

  const allActiveRefs = React.useMemo(
    () => (hasDeskPanel ? deskAllRefs(activeDesk) : []),
    [hasDeskPanel, activeDesk],
  )
  const chatListScopes = React.useMemo(
    () =>
      allActiveRefs.map((ref: any) =>
        refreshScopes.chatList(
          ref.targetKind,
          ref.targetKind === 'workspace' ? workspaceRoleTargetId(ref.targetId, ref.roleId) : ref.targetId,
        ),
      ),
    [allActiveRefs],
  )
  const chatListVersion = useScopedUiVersions(controller, chatListScopes, hasDeskPanel)
  const allDeskDrafts = useDeskDrafts()
  const activeDeskDrafts = React.useMemo(
    () => allDeskDrafts.filter((draft) => draft.deskId === activeDesk.id),
    [allDeskDrafts, activeDesk.id],
  )

  const itemCountByDeskId = React.useMemo(() => {
    const out: Record<string, number> = {}
    for (const desk of sessionDesks.desks) {
      out[desk.id] = deskSpaceItemCount(desk, allDeskDrafts)
    }
    return out
  }, [sessionDesks, allDeskDrafts])

  const backgroundNoticeSummary = React.useMemo(
    () =>
      hasDeskPanel
        ? resolveBackgroundDesksNoticeSummary(
            sessionDesks,
            activeDesk.id,
            activeChatId,
            chatSessionRunNotices,
            waitingConfirmationKeys,
          )
        : { dotByDeskId: {}, backgroundTopDot: '' as const },
    [hasDeskPanel, sessionDesks, activeDesk.id, activeChatId, chatSessionRunNotices, waitingConfirmationKeys],
  )

  const unifiedRows = React.useMemo(
    () => (hasDeskPanel ? resolveUnifiedDeskRows(data, activeDesk, activeDeskDrafts) : []),
    [hasDeskPanel, data, activeDesk, activeDeskDrafts, desksVersion, chatListVersion],
  )

  const deskEntries = React.useMemo(() => {
    const out: DeskEntry[] = []
    for (const row of unifiedRows) {
      if (row.kind === 'chat') out.push(row.entry)
      else if (row.kind === 'group') {
        for (const item of row.items) {
          if (item.kind === 'chat') out.push(item.entry)
        }
      }
    }
    return out
  }, [unifiedRows])

  const prefetchedDeskScopesRef = React.useRef(new Set<string>())
  const pendingDeskScopes = React.useMemo(
    () => sessionRefScopes(deskEntries.filter((entry) => entry.status === 'pending')),
    [deskEntries],
  )
  React.useEffect(() => {
    if (!hasDeskPanel || activeTab !== 'desk') return
    const scopes = pendingDeskScopes.filter(
      (scope) => !prefetchedDeskScopesRef.current.has(`${scope.kind}:${scope.targetId}`),
    )
    if (!scopes.length) return
    for (const scope of scopes) prefetchedDeskScopesRef.current.add(`${scope.kind}:${scope.targetId}`)
    void (async () => {
      try {
        await controller.actions?.hydrateSessionIndexScopes?.(scopes)
      } catch {
        // 预取失败保持占位：索引下一轮刷新时条目自会恢复真标题。
      }
    })()
  }, [controller, hasDeskPanel, pendingDeskScopes, activeTab])

  const [groupMenu, setGroupMenu] = React.useState<DeskGroupTagMenuState>(null)
  const [renameTarget, setRenameTarget] = React.useState<DeskGroup | null>(null)
  const [removePlan, setRemovePlan] = React.useState<DeskGroupDisbandPlan | null>(null)
  const [deleteDeskPlan, setDeleteDeskPlan] = React.useState<DeskSpaceDeletePlan | null>(null)

  const openGroupMenu = React.useCallback((event: React.MouseEvent, group: DeskGroup) => {
    setGroupMenu({ mouseX: event.clientX, mouseY: event.clientY, group })
  }, [])

  const handleRequestDeleteDesk = React.useCallback(
    (desk: DeskSpace) => {
      const plan = planDeskSpaceDelete(sessionDesks, allDeskDrafts, desk.id)
      if (!plan || !plan.canDelete) return
      if (plan.totalLeaving === 0) {
        controller.actions?.deleteDesk?.(desk.id)
        return
      }
      setDeleteDeskPlan(plan)
    },
    [sessionDesks, allDeskDrafts, controller],
  )

  const noticeDotByKey = React.useMemo(() => {
    const out: Record<string, DeskNoticeDotKind> = {}
    for (const entry of deskEntries) {
      if (entry.chatId === activeChatId) continue
      const key = deskEntryNoticeKey(entry)
      if (!key) continue
      const dot = resolveDeskNoticeDot({
        notice: chatSessionRunNotices[key],
        waitingConfirmation: waitingConfirmationKeys.has(key),
      })
      if (dot) out[entry.key] = dot
    }
    return out
  }, [deskEntries, activeChatId, chatSessionRunNotices, waitingConfirmationKeys])

  const handleOpenDraft = React.useCallback(
    (draft: DeskDraft) => {
      onOpenDeskDraft?.(draft)
    },
    [onOpenDeskDraft],
  )

  const handleRemoveDraft = React.useCallback(
    (draft: DeskDraft) => {
      onRemoveDeskDraft?.(draft)
    },
    [onRemoveDeskDraft],
  )

  const sideLabel = side === 'left' ? '左侧边栏' : '右侧边栏'

  return (
    <SidebarFrame
      sidebarId={side}
      ariaLabel={sideLabel}
      side={side}
      width={width}
      sidebarRef={sidebarRef}
      resizing={resizing}
      onSplitterPointerDown={onSplitterPointerDown}
      topbarOpacity={topbarOpacity}
      topbarBlur={topbarBlur}
      header={
        <SidebarTabsHeader
          ariaLabel={`${sideLabel}页签`}
          tabs={tabs}
          value={activeTab}
          onChange={onTabChange}
          variant={tabsVariant}
        />
      }
    >
      {activeTab === 'desk' ? (
        <>
          <DeskToolbar
            desks={sessionDesks.desks}
            activeDeskId={activeDesk.id}
            itemCountByDeskId={itemCountByDeskId}
            backgroundTopDot={backgroundNoticeSummary.backgroundTopDot}
            dotByDeskId={backgroundNoticeSummary.dotByDeskId}
            onSelectDesk={(deskId) => controller.actions?.setActiveDesk?.(deskId)}
            onCreateDesk={() => controller.actions?.createDesk?.()}
            onRenameDesk={(deskId, name) => controller.actions?.renameDesk?.(deskId, name)}
            onSetDeskColor={(deskId, color) => controller.actions?.setDeskColor?.(deskId, color)}
            onReorderDesks={(fromId, toId) => controller.actions?.reorderDesks?.(fromId, toId)}
            onRequestDeleteDesk={handleRequestDeleteDesk}
            hasExpandedGroups={hasExpandedDeskGroups(activeDesk)}
            onCollapseAll={() => controller.actions?.collapseAllDeskGroups?.()}
            onCreateGroup={() => controller.actions?.createDeskGroup?.()}
          />
          <DeskChatList
            rows={unifiedRows}
            desks={activeDesk}
            activeChatId={activeChatId}
            runningChatIds={runningChatIds}
            noticeDotByKey={noticeDotByKey}
            hoverShowsRoleIcon={hoverShowsRoleIcon}
            onOpen={onOpenDeskEntry}
            onRemove={onRemoveDeskEntry}
            onDismissNotice={onDismissDeskNotice}
            onContextMenu={onDeskEntryContextMenu}
            onOpenDraft={handleOpenDraft}
            onRemoveDraft={handleRemoveDraft}
            onMove={(activeUnitId, overUnitId) => controller.actions?.moveDeskUnit?.(activeUnitId, overUnitId)}
            onMoveToGroupEnd={(activeUnitId, groupId) =>
              controller.actions?.moveDeskUnitToGroupEnd?.(activeUnitId, groupId)
            }
            onToggleCollapsed={(groupId) => controller.actions?.toggleDeskGroupCollapsed?.(groupId)}
            onGroupContextMenu={openGroupMenu}
          />

          <DeskGroupTagMenu
            state={groupMenu}
            otherDesks={otherDesks}
            onClose={() => setGroupMenu(null)}
            onRename={(group) => setRenameTarget(group)}
            onSetColor={(groupId, color) => controller.actions?.setDeskGroupColor?.(groupId, color)}
            onMoveToDesk={(group, toDeskId) => controller.actions?.moveGroupToDesk?.(group.id, toDeskId)}
            onRemove={(group) => controller.actions?.dissolveDeskGroup?.(group.id)}
            onRemoveWithChats={(group) =>
              setRemovePlan(planUnifiedDeskGroupDisband(activeDesk, activeDeskDrafts, group.id, 'remove-with-chats'))
            }
          />
          <DeskGroupTagRenameDialog
            open={!!renameTarget}
            group={renameTarget}
            onClose={() => setRenameTarget(null)}
            onSubmit={(groupId, name) => controller.actions?.renameDeskGroup?.(groupId, name)}
          />
          <DeskGroupTagRemoveDialog
            plan={removePlan}
            onClose={() => setRemovePlan(null)}
            onConfirm={(groupId) => controller.actions?.removeDeskGroupWithChats?.(groupId)}
          />
          <DeskSpaceDeleteDialog
            plan={deleteDeskPlan}
            onClose={() => setDeleteDeskPlan(null)}
            onConfirm={(deskId) => controller.actions?.deleteDesk?.(deskId)}
          />
        </>
      ) : (
        <FavoriteFoldersBrowser {...favoritesBrowser} />
      )}
    </SidebarFrame>
  )
})

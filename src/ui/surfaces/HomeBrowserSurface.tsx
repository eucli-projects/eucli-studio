import * as React from 'react'
import { Box, Stack } from '@mui/material'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import WorkspacesOutlinedIcon from '@mui/icons-material/WorkspacesOutlined'
import {
  getDeskDrafts,
  getDeskDraftsVersion,
  subscribeDeskDrafts,
  type DeskDraft,
} from '../../domain/deskDrafts'
import { getRememberedEntitySearch, rememberEntitySearch } from '../../domain/entityBrowserMemory'
import {
  homeRouteParent,
  homeRouteSearchScopeKey,
  resolveHomeRoute,
  type HomeRootTab,
  type HomeRoute,
} from '../../domain/homeNavigation'
import { roleSidebarSessions, workspaceSidebarSessions } from '../../domain/sidebarSessions'
import { refreshScopes } from '../../domain/uiRefreshScope'
import { workspaceRolesInScope } from '../../domain/workspaceRoleScope'
import { workspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import { TOPBAR_H } from '../appConstants'
import { colorMixVar } from '../colorThemeStyles'
import type { ChatSessionRunIndicatorKind } from '../components/ChatSessionRunIndicator'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { HomeBreadcrumbBar, HomeSearchBox, type HomeBreadcrumbItem } from '../components/home/HomeBreadcrumbBar'
import { HomeRoleGrid, HomeWorkspaceGrid } from '../components/home/HomeEntityGrid'
import { HomeSessionList } from '../components/home/HomeSessionList'
import { WorkspaceRoleQuickCreatePopover } from '../components/home/WorkspaceRoleQuickCreatePopover'
import { useScopedUiVersion } from '../hooks/useScopedUiVersion'

function useDeskDraftsSnapshot(): DeskDraft[] {
  const version = React.useSyncExternalStore(subscribeDeskDrafts, getDeskDraftsVersion, getDeskDraftsVersion)
  return React.useMemo(() => getDeskDrafts(), [version])
}

export type HomeBrowserSurfaceProps = {
  visible: boolean
  /** 范围订阅开关：默认跟随 visible；模态窗退场动画期间可先停用订阅再卸 DOM。 */
  subscribed?: boolean
  /** 呈现形态：modal 贴合固定高宽模态窗内部滚动；page 铺满中间视口。 */
  layout?: 'page' | 'modal'
  /** 是否将搜索词记入进程内存缓存（跨模态窗开合复用，不落盘）。 */
  rememberSearch?: boolean
  transparentChatBg: boolean
  controller: any
  data: any
  roles: readonly any[]
  workspaces: readonly any[]
  activeChatId: string
  route: HomeRoute
  onRouteChange: (next: HomeRoute) => void
  formatModelRefText: (modelRef: any) => string
  fmtTime: (value: number) => string
  chatSessionRunIndicatorKind: (
    targetKind: 'role' | 'workspace',
    targetId: string,
    chat: any,
    selected: boolean,
  ) => ChatSessionRunIndicatorKind | ''
  onOpenRoleSession: (roleId: string, chatId: string) => void
  onOpenWorkspaceSession: (workspaceId: string, roleId: string, chatId: string) => void
  onAddSessionToDeskOnly: (targetKind: 'role' | 'workspace', targetId: string, chatId: string) => void
  onOpenDeskDraft: (draft: DeskDraft) => void
  onQuickCreateRoleSession: (roleId: string) => void
  onQuickCreateWorkspaceRoleSession: (workspaceId: string, roleId: string) => void
  onOpenSettings: (tab: 'roles' | 'workspaces') => void
  onChatContextMenu: (
    event: React.MouseEvent,
    targetKind: 'role' | 'workspace',
    targetId: string,
    chatId: string,
    title: string,
  ) => void
}

const ROOT_TABS: readonly { value: HomeRootTab; label: string; icon: React.ElementType }[] = [
  { value: 'roles', label: '角色', icon: PersonOutlinedIcon },
  { value: 'workspaces', label: '工作区', icon: WorkspacesOutlinedIcon },
]

// 中间区域「主页」浏览器表面：
// 隐藏态下不启用任何范围订阅，确保聊天流式输出期间严格零唤醒；
// 展开后支持「角色 / 工作区」页签切换、面包屑下钻、单行聊天记录浏览与 Ctrl/+ 快捷新建会话。
export const HomeBrowserSurface = React.memo(function HomeBrowserSurface(props: HomeBrowserSurfaceProps) {
  const {
    visible,
    subscribed,
    layout = 'page',
    rememberSearch = false,
    transparentChatBg,
    controller,
    data,
    roles,
    workspaces,
    activeChatId,
    route: rawRoute,
    onRouteChange,
    formatModelRefText,
    fmtTime,
    chatSessionRunIndicatorKind,
    onOpenRoleSession,
    onOpenWorkspaceSession,
    onAddSessionToDeskOnly,
    onOpenDeskDraft,
    onQuickCreateRoleSession,
    onQuickCreateWorkspaceRoleSession,
    onOpenSettings,
    onChatContextMenu,
  } = props

  const route = React.useMemo(
    () => resolveHomeRoute(rawRoute, roles, workspaces),
    [rawRoute, roles, workspaces],
  )

  const sessionScopeKind: 'role' | 'workspace' | '' =
    route.kind === 'role-sessions'
      ? 'role'
      : route.kind === 'workspace-role-sessions'
        ? 'workspace'
        : ''
  const sessionScopeTargetId =
    route.kind === 'role-sessions'
      ? route.roleId
      : route.kind === 'workspace-role-sessions'
        ? workspaceRoleTargetId(route.workspaceId, route.roleId)
        : ''

  const subscriptionActive = subscribed ?? visible

  // 仅在浏览器可见且处于会话列表层级时订阅该 target 的 chatList 与 runCards；
  // 关闭后订阅自动停用，不干扰聊天流式渲染预算。
  const chatListVersion = useScopedUiVersion(
    controller,
    sessionScopeKind && sessionScopeTargetId ? refreshScopes.chatList(sessionScopeKind, sessionScopeTargetId) : '',
    subscriptionActive && !!sessionScopeKind && !!sessionScopeTargetId,
  )
  const runCardsVersion = useScopedUiVersion(controller, refreshScopes.runCards(), subscriptionActive && !!sessionScopeKind)
  const allDrafts = useDeskDraftsSnapshot()

  // 搜索词按路由范围记账：切换层级或页签后自动对应当前范围；开启 rememberSearch 时同步内存缓存。
  const searchScopeKey = homeRouteSearchScopeKey(route)
  const [searchDraft, setSearchDraft] = React.useState(() => ({
    scopeKey: searchScopeKey,
    text: rememberSearch ? getRememberedEntitySearch(searchScopeKey) : '',
  }))
  const searchText =
    searchDraft.scopeKey === searchScopeKey
      ? searchDraft.text
      : rememberSearch
        ? getRememberedEntitySearch(searchScopeKey)
        : ''
  const setSearchText = React.useCallback(
    (text: string) => {
      if (rememberSearch) rememberEntitySearch(searchScopeKey, text)
      setSearchDraft({ scopeKey: searchScopeKey, text })
    },
    [rememberSearch, searchScopeKey],
  )

  // 工作区快捷新建角色悬浮窗状态（Ctrl+点击工作区或点工作区「+」时打开）。
  const [quickCreatePicker, setQuickCreatePicker] = React.useState<{
    workspaceId: string
    anchorEl: HTMLElement
  } | null>(null)

  const openQuickCreateForWorkspace = React.useCallback((workspaceId: string, anchorEl: HTMLElement) => {
    setQuickCreatePicker({ workspaceId, anchorEl })
  }, [])
  const closeQuickCreatePicker = React.useCallback(() => setQuickCreatePicker(null), [])

  const hydrateRoleSessions = React.useCallback(
    (roleId: string) => {
      void controller?.actions?.hydrateSessionIndexScopes?.([{ kind: 'role', targetId: roleId }])
    },
    [controller],
  )

  const hydrateWorkspaceRoleSessions = React.useCallback(
    (workspaceId: string, roleId: string) => {
      const targetId = workspaceRoleTargetId(workspaceId, roleId)
      if (!targetId) return
      void (async () => {
        const loaded = await controller?.actions?.hydrateSessionIndexScopes?.([
          { kind: 'workspace', targetId },
        ])
        if (!loaded) {
          await controller?.actions?.refreshWorkspaceSessionList?.(workspaceId, roleId)
        }
      })().catch(() => {})
    },
    [controller],
  )

  const drillIntoRole = React.useCallback(
    (roleId: string) => {
      hydrateRoleSessions(roleId)
      onRouteChange({ kind: 'role-sessions', roleId })
    },
    [hydrateRoleSessions, onRouteChange],
  )

  const drillIntoWorkspace = React.useCallback(
    (workspaceId: string) => {
      onRouteChange({ kind: 'workspace-roles', workspaceId })
    },
    [onRouteChange],
  )

  const drillIntoWorkspaceRole = React.useCallback(
    (workspaceId: string, roleId: string) => {
      hydrateWorkspaceRoleSessions(workspaceId, roleId)
      onRouteChange({ kind: 'workspace-role-sessions', workspaceId, roleId })
    },
    [hydrateWorkspaceRoleSessions, onRouteChange],
  )

  const currentRole =
    route.kind === 'role-sessions' || route.kind === 'workspace-role-sessions'
      ? roles.find((item) => String(item?.id || '') === route.roleId) || null
      : null
  const currentWorkspace =
    route.kind === 'workspace-roles' || route.kind === 'workspace-role-sessions'
      ? workspaces.find((item) => String(item?.id || '') === route.workspaceId) || null
      : null

  const currentWorkspaceRoles = React.useMemo(
    () => (currentWorkspace ? workspaceRolesInScope(currentWorkspace, roles as any[]) : []),
    [currentWorkspace, roles],
  )

  const quickCreateWorkspace = quickCreatePicker
    ? workspaces.find((item) => String(item?.id || '') === quickCreatePicker.workspaceId) || null
    : null
  const quickCreateRoles = React.useMemo(
    () => (quickCreateWorkspace ? workspaceRolesInScope(quickCreateWorkspace, roles as any[]) : []),
    [quickCreateWorkspace, roles],
  )

  const sessionListData = React.useMemo(() => {
    if (route.kind === 'role-sessions') {
      return roleSidebarSessions(data, route.roleId).sessions
    }
    if (route.kind === 'workspace-role-sessions') {
      return workspaceSidebarSessions(data, route.workspaceId, route.roleId).sessions
    }
    return []
  }, [route, data, chatListVersion, runCardsVersion])

  const routeDrafts = React.useMemo(() => {
    if (route.kind === 'role-sessions') {
      return allDrafts.filter((draft) => draft.targetKind === 'role' && draft.targetId === route.roleId)
    }
    if (route.kind === 'workspace-role-sessions') {
      return allDrafts.filter(
        (draft) =>
          draft.targetKind === 'workspace' &&
          draft.targetId === route.workspaceId &&
          draft.roleId === route.roleId,
      )
    }
    return []
  }, [route, allDrafts])

  if (!visible) return null

  let breadcrumbItems: HomeBreadcrumbItem[] = []
  let breadcrumbSearchPlaceholder = '搜索…'
  let breadcrumbCreateLabel = ''
  let onBreadcrumbCreate: ((event: React.MouseEvent<HTMLElement>) => void) | undefined

  if (route.kind === 'role-sessions') {
    breadcrumbItems = [
      { key: 'root', label: '角色', onClick: () => onRouteChange({ kind: 'root', tab: 'roles' }) },
      { key: `role:${route.roleId}`, label: String(currentRole?.name || '角色') },
    ]
    breadcrumbSearchPlaceholder = '搜索聊天记录…'
    breadcrumbCreateLabel = '新建会话'
    onBreadcrumbCreate = () => onQuickCreateRoleSession(route.roleId)
  } else if (route.kind === 'workspace-roles') {
    breadcrumbItems = [
      { key: 'root', label: '工作区', onClick: () => onRouteChange({ kind: 'root', tab: 'workspaces' }) },
      { key: `ws:${route.workspaceId}`, label: String(currentWorkspace?.name || '工作区') },
    ]
    breadcrumbSearchPlaceholder = '搜索工作区角色…'
    breadcrumbCreateLabel = '新建会话'
    onBreadcrumbCreate = (event) => openQuickCreateForWorkspace(route.workspaceId, event.currentTarget)
  } else if (route.kind === 'workspace-role-sessions') {
    breadcrumbItems = [
      { key: 'root', label: '工作区', onClick: () => onRouteChange({ kind: 'root', tab: 'workspaces' }) },
      {
        key: `ws:${route.workspaceId}`,
        label: String(currentWorkspace?.name || '工作区'),
        onClick: () => onRouteChange({ kind: 'workspace-roles', workspaceId: route.workspaceId }),
      },
      { key: `role:${route.roleId}`, label: String(currentRole?.name || '角色') },
    ]
    breadcrumbSearchPlaceholder = '搜索聊天记录…'
    breadcrumbCreateLabel = '新建会话'
    onBreadcrumbCreate = () => onQuickCreateWorkspaceRoleSession(route.workspaceId, route.roleId)
  }

  const isModalLayout = layout === 'modal'

  return (
    <Box
      data-home-browser="1"
      sx={{
        ...(isModalLayout
          ? {
              position: 'relative',
              flex: 1,
              pt: 2.5,
              px: 3,
              pb: 2,
              bgcolor: 'transparent',
            }
          : {
              position: 'absolute',
              inset: 0,
              pt: `calc(${TOPBAR_H}px + 16px)`,
              px: 3,
              pb: 2,
              bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-paper-muted)',
            }),
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <Box
        sx={{
          width: '100%',
          maxWidth: 1080,
          mx: 'auto',
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {route.kind === 'root' ? (
          <>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1.5,
                flexWrap: 'wrap',
                mb: 2.5,
              }}
            >
              <Stack
                direction="row"
                spacing={0.5}
                role="tablist"
                aria-label="主页分类"
                sx={{
                  p: 0.5,
                  borderRadius: 2.5,
                  bgcolor: colorMixVar('--studio-paper', 72),
                }}
              >
                {ROOT_TABS.map((item) => {
                  const selected = route.tab === item.value
                  const Icon = item.icon
                  return (
                    <Box
                      key={item.value}
                      component="button"
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => onRouteChange({ kind: 'root', tab: item.value })}
                      sx={{
                        border: 'none',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.75,
                        px: 1.75,
                        py: 0.75,
                        borderRadius: 2,
                        fontSize: 13.5,
                        fontWeight: selected ? 900 : 600,
                        color: selected ? 'primary.main' : 'text.secondary',
                        bgcolor: selected ? colorMixVar('--studio-primary', 14) : 'transparent',
                        transition: 'background-color 140ms ease, color 140ms ease',
                        '&:hover': {
                          color: selected ? 'primary.main' : 'text.primary',
                          bgcolor: colorMixVar('--studio-primary', selected ? 18 : 8),
                        },
                      }}
                    >
                      <Icon sx={{ fontSize: 17 }} />
                      {item.label}
                    </Box>
                  )
                })}
              </Stack>

              <HomeSearchBox
                value={searchText}
                placeholder={route.tab === 'roles' ? '搜索角色…' : '搜索工作区…'}
                onChange={setSearchText}
              />
            </Box>

            <CustomScrollArea hostSx={{ flex: 1, minHeight: 0 }} scrollSx={{ height: '100%', pr: 0.5, pb: 3 }}>
              {route.tab === 'roles' ? (
                <HomeRoleGrid
                  roles={roles}
                  searchText={searchText}
                  scope="role"
                  formatModelRefText={formatModelRefText}
                  onDrillDown={drillIntoRole}
                  onQuickCreate={onQuickCreateRoleSession}
                  onOpenEditor={(roleId) => controller?.actions?.openRoleEditor?.(roleId)}
                  onOpenSettings={onOpenSettings}
                />
              ) : (
                <HomeWorkspaceGrid
                  workspaces={workspaces}
                  roles={roles}
                  searchText={searchText}
                  onDrillDown={drillIntoWorkspace}
                  onQuickCreate={openQuickCreateForWorkspace}
                  onOpenEditor={(workspaceId) => controller?.actions?.openWorkspaceEditor?.(workspaceId)}
                  onOpenSettings={onOpenSettings}
                />
              )}
            </CustomScrollArea>
          </>
        ) : (
          <>
            <HomeBreadcrumbBar
              items={breadcrumbItems}
              onBack={() => onRouteChange(homeRouteParent(route))}
              searchValue={searchText}
              searchPlaceholder={breadcrumbSearchPlaceholder}
              onSearchChange={setSearchText}
              createLabel={breadcrumbCreateLabel}
              onCreate={onBreadcrumbCreate}
            />

            {route.kind === 'workspace-roles' ? (
              <CustomScrollArea hostSx={{ flex: 1, minHeight: 0 }} scrollSx={{ height: '100%', pr: 0.5, pb: 3 }}>
                <HomeRoleGrid
                  roles={currentWorkspaceRoles}
                  searchText={searchText}
                  scope="workspace"
                  formatModelRefText={formatModelRefText}
                  onDrillDown={(roleId) => drillIntoWorkspaceRole(route.workspaceId, roleId)}
                  onQuickCreate={(roleId) => onQuickCreateWorkspaceRoleSession(route.workspaceId, roleId)}
                  onOpenEditor={(roleId) => controller?.actions?.openRoleEditor?.(roleId)}
                  onOpenSettings={onOpenSettings}
                />
              </CustomScrollArea>
            ) : route.kind === 'role-sessions' ? (
              <HomeSessionList
                sessions={sessionListData}
                drafts={routeDrafts}
                targetKind="role"
                targetId={route.roleId}
                workspaceId=""
                roleId={route.roleId}
                roleAvatarImage={String(currentRole?.avatarImage || '')}
                activeChatId={activeChatId}
                searchText={searchText}
                fmtTime={fmtTime}
                chatSessionRunIndicatorKind={chatSessionRunIndicatorKind}
                onOpenSession={(chatId) => onOpenRoleSession(route.roleId, chatId)}
                onAddSessionToDeskOnly={(chatId) => onAddSessionToDeskOnly('role', route.roleId, chatId)}
                onOpenDraft={onOpenDeskDraft}
                onCreateSession={() => onQuickCreateRoleSession(route.roleId)}
                onChatContextMenu={onChatContextMenu}
              />
            ) : (
              <HomeSessionList
                sessions={sessionListData}
                drafts={routeDrafts}
                targetKind="workspace"
                targetId={workspaceRoleTargetId(route.workspaceId, route.roleId)}
                workspaceId={route.workspaceId}
                roleId={route.roleId}
                roleAvatarImage={String(currentRole?.avatarImage || '')}
                activeChatId={activeChatId}
                searchText={searchText}
                fmtTime={fmtTime}
                chatSessionRunIndicatorKind={chatSessionRunIndicatorKind}
                onOpenSession={(chatId) => onOpenWorkspaceSession(route.workspaceId, route.roleId, chatId)}
                onAddSessionToDeskOnly={(chatId) =>
                  onAddSessionToDeskOnly(
                    'workspace',
                    workspaceRoleTargetId(route.workspaceId, route.roleId),
                    chatId,
                  )
                }
                onOpenDraft={onOpenDeskDraft}
                onCreateSession={() => onQuickCreateWorkspaceRoleSession(route.workspaceId, route.roleId)}
                onChatContextMenu={onChatContextMenu}
              />
            )}
          </>
        )}
      </Box>

      <WorkspaceRoleQuickCreatePopover
        anchorEl={quickCreatePicker?.anchorEl || null}
        workspaceName={String(quickCreateWorkspace?.name || '工作区')}
        roles={quickCreateRoles}
        formatModelRefText={formatModelRefText}
        onClose={closeQuickCreatePicker}
        onPickRole={(roleId) => {
          if (quickCreatePicker?.workspaceId) {
            onQuickCreateWorkspaceRoleSession(quickCreatePicker.workspaceId, roleId)
          }
        }}
        onOpenWorkspaceSettings={() => onOpenSettings('workspaces')}
      />
    </Box>
  )
})

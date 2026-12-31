import * as React from 'react'
import { Box, Button, IconButton, Tooltip } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import HomeRoundedIcon from '@mui/icons-material/HomeRounded'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import WorkspacesOutlinedIcon from '@mui/icons-material/WorkspacesOutlined'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import AccountTreeIcon from '@mui/icons-material/AccountTree'
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline'
import SettingsIcon from '@mui/icons-material/Settings'
import StorageIcon from '@mui/icons-material/Storage'
import type { HomeRootTab } from '../../domain/homeNavigation'
import { colorMixVar } from '../colorThemeStyles'

function navPillButtonSx(active: boolean) {
  return {
    minWidth: 0,
    px: 1.1,
    py: 0.35,
    borderRadius: 1.5,
    fontSize: 12.5,
    fontWeight: active ? 900 : 700,
    textTransform: 'none' as const,
    color: active ? 'primary.main' : 'text.primary',
    bgcolor: active ? colorMixVar('--studio-primary', 14) : 'transparent',
    '&:hover': {
      bgcolor: colorMixVar('--studio-primary', active ? 18 : 10),
    },
  }
}

// 顶栏左侧依次提供同风格的「主页 / 角色 / 工作区」入口，右侧提供会话操作与全局入口；
// 点击「主页」进入空白主页，点击「角色」或「工作区」以无顶底栏模态窗打开对应浏览区。
export type ChatNavControlsProps = {
  isHome: boolean
  entityBrowserOpen: boolean
  entityBrowserTab: HomeRootTab
  canCreateChat: boolean
  treeOpen: boolean
  chatNav: { olderId: any; newerId: any; lockedReason: any }
  onOpenHome: () => void
  onOpenRoles: () => void
  onOpenWorkspaces: () => void
  onOpenFavorites: () => void
  onOpenRunningSessions: () => void
  /** 新建聊天并默认加入工作桌面。 */
  onCreateChat: (event?: React.MouseEvent) => void
  onToggleTree: () => void
  onOpenProviders: () => void
  onOpenSettings: (tab?: any) => void
  onSwitchChat: (chatId: any) => void
}

export function ChatNavControls(props: ChatNavControlsProps) {
  const {
    isHome,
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
    onOpenSettings,
    onSwitchChat,
  } = props

  const homeActive = isHome && !entityBrowserOpen
  const rolesActive = entityBrowserOpen && entityBrowserTab === 'roles'
  const workspacesActive = entityBrowserOpen && entityBrowserTab === 'workspaces'

  const primaryEntries: Array<{
    key: string
    label: string
    tooltip: string
    active: boolean
    icon: React.ReactNode
    onClick: () => void
  }> = [
    {
      key: 'home',
      label: '主页',
      tooltip: homeActive ? '当前位于主页' : '回到主页',
      active: homeActive,
      icon: <HomeRoundedIcon fontSize="small" />,
      onClick: onOpenHome,
    },
    {
      key: 'roles',
      label: '角色',
      tooltip: '浏览角色',
      active: rolesActive,
      icon: <PersonOutlinedIcon fontSize="small" />,
      onClick: onOpenRoles,
    },
    {
      key: 'workspaces',
      label: '工作区',
      tooltip: '浏览工作区',
      active: workspacesActive,
      icon: <WorkspacesOutlinedIcon fontSize="small" />,
      onClick: onOpenWorkspaces,
    },
  ]

  const actions: Array<{
    key: string
    icon: React.ReactNode
    tooltip: string
    aria: string
    disabled: boolean
    onClick: (e: React.MouseEvent<HTMLElement>) => void
  }> = [
    {
      key: 'older',
      icon: <ChevronLeftIcon fontSize="small" />,
      tooltip: isHome ? '回到会话后可切换相邻会话' : chatNav.lockedReason || (chatNav.olderId ? '切换到较旧会话' : '没有更旧的会话'),
      aria: '切换到较旧会话',
      disabled: isHome || !!chatNav.lockedReason || !chatNav.olderId,
      onClick: () => onSwitchChat(chatNav.olderId),
    },
    {
      key: 'newer',
      icon: <ChevronRightIcon fontSize="small" />,
      tooltip: isHome ? '回到会话后可切换相邻会话' : chatNav.lockedReason || (chatNav.newerId ? '切换到较新会话' : '没有更新的会话'),
      aria: '切换到较新会话',
      disabled: isHome || !!chatNav.lockedReason || !chatNav.newerId,
      onClick: () => onSwitchChat(chatNav.newerId),
    },
    {
      key: 'running',
      icon: <PlayCircleOutlineIcon fontSize="small" />,
      tooltip: '正在运行的会话',
      aria: '正在运行的会话',
      disabled: false,
      onClick: () => onOpenRunningSessions(),
    },
    {
      key: 'favorites',
      icon: <StarBorderRoundedIcon fontSize="small" />,
      tooltip: '收藏夹',
      aria: '收藏夹',
      disabled: false,
      onClick: () => onOpenFavorites(),
    },
    {
      key: 'create',
      icon: <AddIcon fontSize="small" />,
      tooltip: '新建聊天（自动加入工作桌面）',
      aria: '新建聊天',
      disabled: !canCreateChat,
      onClick: (event?: React.MouseEvent) => onCreateChat(event),
    },
    {
      key: 'tree',
      icon: <AccountTreeIcon fontSize="small" />,
      tooltip: treeOpen ? '收起分支树' : '展开分支树',
      aria: treeOpen ? '收起分支树' : '展开分支树',
      disabled: isHome,
      onClick: () => onToggleTree(),
    },
    {
      key: 'providers',
      icon: <StorageIcon fontSize="small" />,
      tooltip: '供应商',
      aria: '供应商',
      disabled: false,
      onClick: () => onOpenProviders(),
    },
    {
      key: 'settings',
      icon: <SettingsIcon fontSize="small" />,
      tooltip: '设置',
      aria: '设置',
      disabled: false,
      onClick: () => onOpenSettings(),
    },
  ]

  return (
    <>
      {primaryEntries.map((entry) => (
        <Tooltip key={entry.key} title={entry.tooltip}>
          <Button
            size="small"
            aria-label={entry.label}
            aria-pressed={entry.active}
            startIcon={entry.icon}
            onClick={entry.onClick}
            sx={navPillButtonSx(entry.active)}
          >
            {entry.label}
          </Button>
        </Tooltip>
      ))}

      <Box sx={{ flex: 1 }} />
      {actions.map((item) => (
        <Tooltip key={item.key} title={item.tooltip}>
          <span>
            <IconButton onClick={item.onClick} size="small" disabled={item.disabled} aria-label={item.aria}>
              {item.icon}
            </IconButton>
          </span>
        </Tooltip>
      ))}
    </>
  )
}

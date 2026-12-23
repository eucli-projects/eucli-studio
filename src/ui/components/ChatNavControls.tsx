import * as React from 'react'
import { Box, Button, IconButton, Tooltip } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import HomeRoundedIcon from '@mui/icons-material/HomeRounded'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import AccountTreeIcon from '@mui/icons-material/AccountTree'
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline'
import SettingsIcon from '@mui/icons-material/Settings'
import StorageIcon from '@mui/icons-material/Storage'
import { colorMixVar } from '../colorThemeStyles'

// 顶栏左侧提供「主页」入口，右侧提供会话操作与全局入口；
// 角色 / 工作区浏览已迁移到中间区域主页，侧边栏由左右双槽位承载。
export type ChatNavControlsProps = {
  isHome: boolean
  canCreateChat: boolean
  treeOpen: boolean
  chatNav: { olderId: any; newerId: any; lockedReason: any }
  onOpenHome: () => void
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
    canCreateChat,
    treeOpen,
    chatNav,
    onOpenHome,
    onOpenFavorites,
    onOpenRunningSessions,
    onCreateChat,
    onToggleTree,
    onOpenProviders,
    onOpenSettings,
    onSwitchChat,
  } = props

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
      <Tooltip title={isHome ? '返回主页顶层' : '回到主页'}>
        <Button
          size="small"
          aria-label="主页"
          aria-pressed={isHome}
          startIcon={<HomeRoundedIcon fontSize="small" />}
          onClick={onOpenHome}
          sx={{
            minWidth: 0,
            px: 1.1,
            py: 0.35,
            borderRadius: 1.5,
            fontSize: 12.5,
            fontWeight: isHome ? 900 : 700,
            textTransform: 'none',
            color: isHome ? 'primary.main' : 'text.primary',
            bgcolor: isHome ? colorMixVar('--studio-primary', 14) : 'transparent',
            '&:hover': {
              bgcolor: colorMixVar('--studio-primary', isHome ? 18 : 10),
            },
          }}
        >
          主页
        </Button>
      </Tooltip>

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

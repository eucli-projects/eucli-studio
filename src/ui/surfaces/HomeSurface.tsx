import * as React from 'react'
import { Box } from '@mui/material'
import {
  collectHomeOverviewStats,
  collectRecentHomeSessions,
  greetingForHour,
} from '../../domain/homeDashboard'
import type { RunningSessionEntry } from '../../domain/runningSessions'
import { refreshScopes } from '../../domain/uiRefreshScope'
import { TOPBAR_H } from '../appConstants'
import { colorMixVar } from '../colorThemeStyles'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { useScopedUiVersion } from '../hooks/useScopedUiVersion'
import { HomeBentoGrid } from './home/HomeBentoGrid'
import { HomeHeroQuickStart } from './home/HomeHeroQuickStart'
import {
  HOME_KEYFRAMES_SX,
  HOME_ORB_PRIMARY_NAME,
  HOME_ORB_SECONDARY_NAME,
  HOME_REDUCED_MOTION_SX,
} from './home/homeMotion'

export type HomeSurfaceProps = {
  visible: boolean
  transparentChatBg: boolean
  controller: any
  data: any
  roles: readonly any[]
  workspaces: readonly any[]
  providers: readonly any[]
  runningSessions: readonly RunningSessionEntry[]
  activeRoleId: string
  formatModelRefText: (modelRef: any) => string
  fmtTime: (value: number) => string
  onQuickStartPrompt: (roleId: string, promptText: string) => void
  onQuickCreateRoleSession: (roleId: string) => void
  onOpenRoleSession: (roleId: string, chatId: string) => void
  onOpenWorkspaceSession: (workspaceId: string, roleId: string, chatId: string) => void
  onOpenRoleInModal: (roleId: string) => void
  onOpenWorkspaceInModal: (workspaceId: string) => void
  onOpenRolesModal: () => void
  onOpenWorkspacesModal: () => void
  onOpenRunningSessions: () => void
  onOpenFavorites: () => void
  onOpenProviders: () => void
  onOpenSettings: (tab?: any) => void
}

// 全新主页工作台表面：
// - 隐藏态下零渲染、零范围订阅，确保聊天流式输出期间严格零唤醒；
// - 全部色彩从当前主题 CSS 变量动态派生，兼容浅/深色、全部内置与自定义主题及透明壁纸；
// - 无线条双层倒角（Double-Bezel）+ 环境光雾 + 指针追光 + 弹簧级交错入场动效。
export const HomeSurface = React.memo(function HomeSurface(props: HomeSurfaceProps) {
  const {
    visible,
    transparentChatBg,
    controller,
    data,
    roles,
    workspaces,
    providers,
    runningSessions,
    activeRoleId,
    formatModelRefText,
    fmtTime,
    onQuickStartPrompt,
    onQuickCreateRoleSession,
    onOpenRoleSession,
    onOpenWorkspaceSession,
    onOpenRoleInModal,
    onOpenWorkspaceInModal,
    onOpenRolesModal,
    onOpenWorkspacesModal,
    onOpenRunningSessions,
    onOpenFavorites,
    onOpenProviders,
    onOpenSettings,
  } = props

  const navVersion = useScopedUiVersion(controller, refreshScopes.navigation(), visible)
  const runCardsVersion = useScopedUiVersion(controller, refreshScopes.runCards(), visible)

  const recentSessions = React.useMemo(
    () =>
      visible
        ? collectRecentHomeSessions({
            data,
            roles,
            workspaces,
            runningSessions,
            limit: 4,
          })
        : [],
    [visible, data, roles, workspaces, runningSessions, navVersion, runCardsVersion],
  )

  const stats = React.useMemo(
    () =>
      visible
        ? collectHomeOverviewStats({
            data,
            roles,
            workspaces,
            providers,
            runningSessions,
          })
        : {
            roleCount: 0,
            workspaceCount: 0,
            providerCount: 0,
            runningCount: 0,
            favoriteCount: 0,
            sessionCount: 0,
          },
    [visible, data, roles, workspaces, providers, runningSessions, navVersion, runCardsVersion],
  )

  const greeting = React.useMemo(() => greetingForHour(new Date().getHours()), [visible])

  if (!visible) return null

  return (
    <Box
      data-home-surface="1"
      sx={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-paper-muted)',
        ...HOME_KEYFRAMES_SX,
      }}
    >
      {/* 柔和氛围双光球（固定于视口底层、pointer-events: none、纯 GPU 位移） */}
      <Box
        aria-hidden="true"
        sx={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
          zIndex: 0,
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            top: '-14%',
            right: '-6%',
            width: { xs: 340, md: 520 },
            height: { xs: 340, md: 520 },
            borderRadius: '50%',
            background: `radial-gradient(circle, ${colorMixVar('--studio-primary', 18)} 0%, transparent 68%)`,
            filter: 'blur(36px)',
            animation: `${HOME_ORB_PRIMARY_NAME} 24s ease-in-out infinite`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            bottom: '-18%',
            left: '-8%',
            width: { xs: 320, md: 480 },
            height: { xs: 320, md: 480 },
            borderRadius: '50%',
            background: `radial-gradient(circle, ${colorMixVar('--studio-secondary', 15)} 0%, transparent 70%)`,
            filter: 'blur(42px)',
            animation: `${HOME_ORB_SECONDARY_NAME} 30s ease-in-out infinite`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        />
      </Box>

      <CustomScrollArea
        hostSx={{ position: 'relative', zIndex: 1, flex: 1, minHeight: 0 }}
        scrollSx={{
          height: '100%',
          pt: `calc(${TOPBAR_H}px + 18px)`,
          pb: 5,
          px: { xs: 2, sm: 3.5 },
        }}
      >
        <Box
          sx={{
            width: '100%',
            maxWidth: 1120,
            mx: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 2.25,
          }}
        >
          <HomeHeroQuickStart
            greeting={greeting}
            stats={stats}
            roles={roles}
            activeRoleId={activeRoleId}
            onQuickStartPrompt={onQuickStartPrompt}
            onQuickCreateRoleSession={onQuickCreateRoleSession}
            onOpenRolesModal={onOpenRolesModal}
            onOpenWorkspacesModal={onOpenWorkspacesModal}
            onOpenRunningSessions={onOpenRunningSessions}
            onOpenSettings={onOpenSettings}
          />

          <HomeBentoGrid
            recentSessions={recentSessions}
            roles={roles}
            workspaces={workspaces}
            stats={stats}
            formatModelRefText={formatModelRefText}
            fmtTime={fmtTime}
            onOpenRoleSession={onOpenRoleSession}
            onOpenWorkspaceSession={onOpenWorkspaceSession}
            onQuickCreateRoleSession={onQuickCreateRoleSession}
            onOpenRoleInModal={onOpenRoleInModal}
            onOpenWorkspaceInModal={onOpenWorkspaceInModal}
            onOpenRolesModal={onOpenRolesModal}
            onOpenWorkspacesModal={onOpenWorkspacesModal}
            onOpenRunningSessions={onOpenRunningSessions}
            onOpenFavorites={onOpenFavorites}
            onOpenProviders={onOpenProviders}
            onOpenSettings={onOpenSettings}
          />
        </Box>
      </CustomScrollArea>
    </Box>
  )
})

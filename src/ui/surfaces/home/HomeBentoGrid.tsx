import * as React from 'react'
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded'
import ArrowOutwardRoundedIcon from '@mui/icons-material/ArrowOutwardRounded'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded'
import StarOutlineRoundedIcon from '@mui/icons-material/StarOutlineRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import type { HomeOverviewStats, HomeRecentSession } from '../../../domain/homeDashboard'
import { roleDefaultModelRef } from '../../../domain/roleModelCandidates'
import { workspaceUnavailableDirectoryCount } from '../../../domain/workspaceHealth'
import { workspaceIconImageSrc } from '../../../domain/workspaceIcon'
import { workspaceRolesInScope } from '../../../domain/workspaceRoleScope'
import { colorMixVar } from '../../colorThemeStyles'
import { EntityAvatar } from '../../components/avatar/EntityAvatar'
import {
  doubleBezelInnerSx,
  doubleBezelOuterSx,
  handleSpotlightPointerLeave,
  handleSpotlightPointerMove,
  HOME_EASE,
  HOME_PULSE_HALO_NAME,
  HOME_REDUCED_MOTION_SX,
  homeEntranceSx,
} from './homeMotion'

export type HomeBentoGridProps = {
  recentSessions: readonly HomeRecentSession[]
  roles: readonly any[]
  workspaces: readonly any[]
  stats: HomeOverviewStats
  formatModelRefText: (modelRef: any) => string
  fmtTime: (value: number) => string
  onOpenRoleSession: (roleId: string, chatId: string) => void
  onOpenWorkspaceSession: (workspaceId: string, roleId: string, chatId: string) => void
  onQuickCreateRoleSession: (roleId: string) => void
  onOpenRoleInModal: (roleId: string) => void
  onOpenWorkspaceInModal: (workspaceId: string) => void
  onOpenRolesModal: () => void
  onOpenWorkspacesModal: () => void
  onOpenRunningSessions: () => void
  onOpenFavorites: () => void
  onOpenProviders: () => void
  onOpenSettings: (tab?: any) => void
}

function SectionActionPill(props: { label: string; onClick: () => void }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={props.onClick}
      sx={{
        border: 'none',
        cursor: 'pointer',
        fontFamily: 'inherit',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.4,
        px: 1.35,
        py: 0.5,
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 800,
        color: 'text.secondary',
        bgcolor: colorMixVar('--studio-paper-muted', 76),
        transition: `transform 220ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}, color 200ms ${HOME_EASE}`,
        '&:hover': {
          color: 'primary.main',
          bgcolor: colorMixVar('--studio-primary', 12),
          transform: 'translateY(-1px)',
        },
        '&:active': { transform: 'scale(0.97)' },
        ...HOME_REDUCED_MOTION_SX,
      }}
    >
      {props.label}
      <ArrowOutwardRoundedIcon sx={{ fontSize: 14 }} />
    </Box>
  )
}

export const HomeBentoGrid = React.memo(function HomeBentoGrid(props: HomeBentoGridProps) {
  const {
    recentSessions,
    roles,
    workspaces,
    stats,
    formatModelRefText,
    fmtTime,
    onOpenRoleSession,
    onOpenWorkspaceSession,
    onQuickCreateRoleSession,
    onOpenRoleInModal,
    onOpenWorkspaceInModal,
    onOpenRolesModal,
    onOpenWorkspacesModal,
    onOpenRunningSessions,
    onOpenFavorites,
    onOpenProviders,
    onOpenSettings,
  } = props

  const spotlightRoles = React.useMemo(() => roles.slice(0, 4), [roles])
  const spotlightWorkspaces = React.useMemo(() => workspaces.slice(0, 3), [workspaces])
  const firstRoleId = String(roles[0]?.id || '')

  const pulseTiles = [
    {
      key: 'running',
      label: '正在运行',
      value: stats.runningCount,
      hint: stats.runningCount > 0 ? '点击查看实时任务' : '当前安静待命',
      toneVar: '--studio-primary',
      icon: PlayCircleOutlineRoundedIcon,
      live: stats.runningCount > 0,
      onClick: onOpenRunningSessions,
    },
    {
      key: 'favorites',
      label: '我的收藏',
      value: stats.favoriteCount,
      hint: '跨角色常用精华',
      toneVar: '--studio-warning',
      icon: StarOutlineRoundedIcon,
      live: false,
      onClick: onOpenFavorites,
    },
    {
      key: 'providers',
      label: '模型供应商',
      value: stats.providerCount,
      hint: '管理通道与模型',
      toneVar: '--studio-secondary',
      icon: StorageRoundedIcon,
      live: false,
      onClick: onOpenProviders,
    },
  ]

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', md: 'repeat(12, minmax(0, 1fr))' },
        gap: 2.25,
        alignItems: 'stretch',
      }}
    >
      {/* Row 1 Left (7 cols)：继续对话（实时运行置顶 + 最近活跃） */}
      <Box sx={{ gridColumn: { xs: 'span 1', md: 'span 7' }, ...doubleBezelOuterSx('neutral'), ...homeEntranceSx(140) }}>
        <Box
          onPointerMove={handleSpotlightPointerMove}
          onPointerLeave={handleSpotlightPointerLeave}
          sx={{ ...doubleBezelInnerSx('paper'), p: { xs: 1.75, sm: 2.15 }, gap: 1.35 }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontSize: 16, fontWeight: 900, letterSpacing: '-0.02em', color: 'text.primary' }}>
                继续对话
              </Typography>
              {stats.sessionCount > 0 ? (
                <Typography
                  component="span"
                  sx={{
                    px: 1,
                    py: 0.2,
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: 'primary.main',
                    bgcolor: colorMixVar('--studio-primary', 11),
                  }}
                >
                  {stats.sessionCount}
                </Typography>
              ) : null}
            </Box>
            <SectionActionPill label="全部会话" onClick={onOpenRolesModal} />
          </Box>

          {recentSessions.length ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {recentSessions.map((session) => {
                const isRunning = !!session.runningStatusKey
                const timeText = session.updatedAt ? fmtTime(session.updatedAt) : ''
                return (
                  <Box
                    key={session.key}
                    role="button"
                    tabIndex={0}
                    data-home-recent-session={session.chatId}
                    onClick={() => {
                      if (session.targetKind === 'workspace') {
                        onOpenWorkspaceSession(session.workspaceId, session.roleId, session.chatId)
                        return
                      }
                      onOpenRoleSession(session.roleId, session.chatId)
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      if (session.targetKind === 'workspace') {
                        onOpenWorkspaceSession(session.workspaceId, session.roleId, session.chatId)
                        return
                      }
                      onOpenRoleSession(session.roleId, session.chatId)
                    }}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.5,
                      px: 1.4,
                      py: 1,
                      borderRadius: '16px',
                      cursor: 'pointer',
                      userSelect: 'none',
                      outline: 'none',
                      bgcolor: isRunning
                        ? colorMixVar('--studio-primary', 10)
                        : colorMixVar('--studio-primary', 4.5),
                      transition: `transform 240ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}`,
                      '&:hover': {
                        bgcolor: colorMixVar('--studio-primary', isRunning ? 16 : 11),
                        transform: 'translate3d(4px, 0, 0)',
                        '& .home-row-arrow': {
                          opacity: 1,
                          transform: 'translate3d(0, 0, 0)',
                        },
                      },
                      '&:active': { transform: 'scale(0.99)' },
                      '&:focus-visible': { boxShadow: 'var(--studio-focus)' },
                      ...HOME_REDUCED_MOTION_SX,
                    }}
                  >
                    <Box sx={{ position: 'relative', flexShrink: 0 }}>
                      <EntityAvatar kind={session.targetKind} image={session.avatarImage} size={36} />
                      {isRunning ? (
                        <Box
                          sx={{
                            position: 'absolute',
                            right: -2,
                            bottom: -2,
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            bgcolor: 'var(--studio-primary)',
                            boxShadow: '0 0 0 2px var(--studio-paper)',
                          }}
                        />
                      ) : null}
                    </Box>

                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.85, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: 13.75, fontWeight: 800, color: 'text.primary' }}>
                          {session.title}
                        </Typography>
                        {isRunning ? (
                          <Typography
                            component="span"
                            sx={{
                              flexShrink: 0,
                              px: 0.85,
                              py: 0.15,
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 900,
                              color: 'primary.main',
                              bgcolor: colorMixVar('--studio-primary', 14),
                            }}
                          >
                            {session.runningStatusLabel}
                          </Typography>
                        ) : null}
                      </Box>
                      <Typography noWrap variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.2 }}>
                        {session.targetName}
                        {session.preview ? ` · ${session.preview}` : ''}
                      </Typography>
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                      {timeText ? (
                        <Typography
                          variant="caption"
                          sx={{ color: 'text.disabled', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                        >
                          {timeText}
                        </Typography>
                      ) : null}
                      <Box
                        className="home-row-arrow"
                        sx={{
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          bgcolor: colorMixVar('--studio-primary', 14),
                          color: 'primary.main',
                          opacity: 0,
                          transform: 'translate3d(-6px, 0, 0)',
                          transition: `opacity 220ms ${HOME_EASE}, transform 240ms ${HOME_EASE}`,
                        }}
                      >
                        <ArrowForwardRoundedIcon sx={{ fontSize: 15 }} />
                      </Box>
                    </Box>
                  </Box>
                )
              })}
            </Box>
          ) : (
            <Box
              sx={{
                flex: 1,
                minHeight: 168,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                borderRadius: '18px',
                bgcolor: colorMixVar('--studio-paper-muted', 56),
                px: 3,
                py: 4,
              }}
            >
              <ChatBubbleOutlineRoundedIcon sx={{ fontSize: 30, color: 'primary.main', opacity: 0.45, mb: 1 }} />
              <Typography sx={{ fontSize: 14, fontWeight: 800, color: 'text.primary' }}>
                还没有最近的对话记录
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary', mt: 0.4, mb: 1.75 }}>
                可以直接在上方输入框发一句开场白，或新建一场对话。
              </Typography>
              {firstRoleId ? (
                <Button
                  size="small"
                  variant="contained"
                  disableElevation
                  onClick={() => onQuickCreateRoleSession(firstRoleId)}
                  sx={{ borderRadius: 999, px: 2, fontWeight: 800, textTransform: 'none' }}
                >
                  开启第一场对话
                </Button>
              ) : null}
            </Box>
          )}
        </Box>
      </Box>

      {/* Row 1 Right (5 cols)：常用角色（柔主色托盘，拉开 Bento 层次节奏） */}
      <Box sx={{ gridColumn: { xs: 'span 1', md: 'span 5' }, ...doubleBezelOuterSx('primary'), ...homeEntranceSx(200) }}>
        <Box
          onPointerMove={handleSpotlightPointerMove}
          onPointerLeave={handleSpotlightPointerLeave}
          sx={{ ...doubleBezelInnerSx('tinted'), p: { xs: 1.75, sm: 2.15 }, gap: 1.35 }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontSize: 16, fontWeight: 900, letterSpacing: '-0.02em', color: 'text.primary' }}>
              精选角色
            </Typography>
            <SectionActionPill label="全部角色" onClick={onOpenRolesModal} />
          </Box>

          {spotlightRoles.length ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.9, flex: 1 }}>
              {spotlightRoles.map((role: any) => {
                const roleId = String(role?.id || '')
                const name = String(role?.name || '角色')
                const modelText = formatModelRefText(roleDefaultModelRef(role)) || '未配置模型'
                return (
                  <Box
                    key={roleId}
                    role="button"
                    tabIndex={0}
                    data-home-spotlight-role={roleId}
                    onClick={() => onOpenRoleInModal(roleId)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      onOpenRoleInModal(roleId)
                    }}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25,
                      px: 1.35,
                      py: 1.05,
                      borderRadius: '16px',
                      cursor: 'pointer',
                      userSelect: 'none',
                      outline: 'none',
                      bgcolor: colorMixVar('--studio-paper', 76),
                      transition: `transform 240ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}`,
                      '&:hover': {
                        bgcolor: colorMixVar('--studio-primary', 11),
                        transform: 'translateY(-1.5px)',
                      },
                      '&:active': { transform: 'scale(0.985)' },
                      '&:focus-visible': { boxShadow: 'var(--studio-focus)' },
                      ...HOME_REDUCED_MOTION_SX,
                    }}
                  >
                    <EntityAvatar kind="role" image={String(role?.avatarImage || '')} size={38} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: 13.75, fontWeight: 900, color: 'text.primary' }}>
                        {name}
                      </Typography>
                      <Typography noWrap variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                        {modelText}
                      </Typography>
                    </Box>
                    <Tooltip title={`新建 ${name} 对话`}>
                      <IconButton
                        size="small"
                        aria-label={`快速新建 ${name} 对话`}
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          onQuickCreateRoleSession(roleId)
                        }}
                        sx={{
                          width: 30,
                          height: 30,
                          color: 'primary.main',
                          bgcolor: colorMixVar('--studio-primary', 12),
                          transition: `transform 220ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}`,
                          '&:hover': {
                            bgcolor: colorMixVar('--studio-primary', 22),
                            transform: 'scale(1.08)',
                          },
                        }}
                      >
                        <AddRoundedIcon sx={{ fontSize: 17 }} />
                      </IconButton>
                    </Tooltip>
                  </Box>
                )
              })}
            </Box>
          ) : (
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '18px',
                bgcolor: colorMixVar('--studio-paper-muted', 56),
                p: 3,
                textAlign: 'center',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary' }}>
                还没有角色
              </Typography>
              <Button
                size="small"
                onClick={() => onOpenSettings('roles')}
                sx={{ mt: 1.25, borderRadius: 999, fontWeight: 800, textTransform: 'none' }}
              >
                去创建角色
              </Button>
            </Box>
          )}
        </Box>
      </Box>

      {/* Row 2 Left (5 cols)：工作区停靠坞（反向 5+7 配重形成错落韵律） */}
      <Box sx={{ gridColumn: { xs: 'span 1', md: 'span 5' }, ...doubleBezelOuterSx('secondary'), ...homeEntranceSx(260) }}>
        <Box
          onPointerMove={handleSpotlightPointerMove}
          onPointerLeave={handleSpotlightPointerLeave}
          sx={{ ...doubleBezelInnerSx('tinted'), p: { xs: 1.75, sm: 2.15 }, gap: 1.35 }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontSize: 16, fontWeight: 900, letterSpacing: '-0.02em', color: 'text.primary' }}>
              工作区
            </Typography>
            <SectionActionPill label="全部工作区" onClick={onOpenWorkspacesModal} />
          </Box>

          {spotlightWorkspaces.length ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.9, flex: 1 }}>
              {spotlightWorkspaces.map((ws: any) => {
                const wsId = String(ws?.id || '')
                const name = String(ws?.name || '工作区')
                const dirCount = Array.isArray(ws?.directories) ? ws.directories.length : 0
                const badDirs = workspaceUnavailableDirectoryCount(ws)
                const roleCount = workspaceRolesInScope(ws, roles as any[]).length
                return (
                  <Box
                    key={wsId}
                    role="button"
                    tabIndex={0}
                    data-home-spotlight-workspace={wsId}
                    onClick={() => onOpenWorkspaceInModal(wsId)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      event.preventDefault()
                      onOpenWorkspaceInModal(wsId)
                    }}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25,
                      px: 1.35,
                      py: 1.1,
                      borderRadius: '16px',
                      cursor: 'pointer',
                      userSelect: 'none',
                      outline: 'none',
                      bgcolor: colorMixVar('--studio-paper', 76),
                      transition: `transform 240ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}`,
                      '&:hover': {
                        bgcolor: colorMixVar('--studio-secondary', 11),
                        transform: 'translateY(-1.5px)',
                        '& .home-ws-arrow': { opacity: 1, transform: 'translate3d(0,0,0)' },
                      },
                      '&:active': { transform: 'scale(0.985)' },
                      '&:focus-visible': { boxShadow: 'var(--studio-focus)' },
                      ...HOME_REDUCED_MOTION_SX,
                    }}
                  >
                    <EntityAvatar kind="workspace" image={workspaceIconImageSrc(ws?.icon)} size={36} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: 13.75, fontWeight: 900, color: 'text.primary' }}>
                          {name}
                        </Typography>
                        <Box
                          sx={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            flexShrink: 0,
                            bgcolor: badDirs ? 'var(--studio-warning)' : 'var(--studio-success)',
                          }}
                        />
                      </Box>
                      <Typography noWrap variant="caption" sx={{ color: badDirs ? 'warning.main' : 'text.secondary' }}>
                        {dirCount} 个目录{badDirs ? ` · ${badDirs} 个异常` : ''} · {roleCount} 位角色
                      </Typography>
                    </Box>
                    <ArrowForwardRoundedIcon
                      className="home-ws-arrow"
                      sx={{
                        fontSize: 16,
                        color: 'secondary.main',
                        opacity: 0.35,
                        transform: 'translate3d(-4px, 0, 0)',
                        transition: `opacity 220ms ${HOME_EASE}, transform 240ms ${HOME_EASE}`,
                      }}
                    />
                  </Box>
                )
              })}
            </Box>
          ) : (
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '18px',
                bgcolor: colorMixVar('--studio-paper-muted', 56),
                p: 3,
                textAlign: 'center',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary' }}>
                还没有工作区
              </Typography>
              <Button
                size="small"
                onClick={() => onOpenSettings('workspaces')}
                sx={{ mt: 1.25, borderRadius: 999, fontWeight: 800, textTransform: 'none' }}
              >
                去配置工作区
              </Button>
            </Box>
          )}
        </Box>
      </Box>

      {/* Row 2 Right (7 cols)：工作台脉搏与快捷入口 */}
      <Box sx={{ gridColumn: { xs: 'span 1', md: 'span 7' }, ...doubleBezelOuterSx('neutral'), ...homeEntranceSx(320) }}>
        <Box
          onPointerMove={handleSpotlightPointerMove}
          onPointerLeave={handleSpotlightPointerLeave}
          sx={{ ...doubleBezelInnerSx('paper'), p: { xs: 1.75, sm: 2.15 }, gap: 1.5 }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography sx={{ fontSize: 16, fontWeight: 900, letterSpacing: '-0.02em', color: 'text.primary' }}>
              工作台脉搏
            </Typography>
            <SectionActionPill label="偏好设置" onClick={() => onOpenSettings('auto')} />
          </Box>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
              gap: 1.25,
              flex: 1,
            }}
          >
            {pulseTiles.map((tile) => {
              const Icon = tile.icon
              return (
                <Box
                  key={tile.key}
                  role="button"
                  tabIndex={0}
                  data-home-pulse-tile={tile.key}
                  onClick={tile.onClick}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return
                    event.preventDefault()
                    tile.onClick()
                  }}
                  sx={{
                    p: 1.75,
                    borderRadius: '18px',
                    cursor: 'pointer',
                    userSelect: 'none',
                    outline: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 1.5,
                    bgcolor: colorMixVar(tile.toneVar, 9),
                    transition: `transform 260ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}`,
                    '&:hover': {
                      bgcolor: colorMixVar(tile.toneVar, 15),
                      transform: 'translateY(-2px)',
                    },
                    '&:active': { transform: 'scale(0.98)' },
                    '&:focus-visible': { boxShadow: 'var(--studio-focus)' },
                    ...HOME_REDUCED_MOTION_SX,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: '12px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: colorMixVar(tile.toneVar, 16),
                        color: `var(${tile.toneVar})`,
                      }}
                    >
                      <Icon sx={{ fontSize: 19 }} />
                    </Box>
                    {tile.live ? (
                      <Box sx={{ position: 'relative', width: 8, height: 8 }}>
                        <Box
                          sx={{
                            position: 'absolute',
                            inset: 0,
                            borderRadius: '50%',
                            bgcolor: 'var(--studio-primary)',
                            animation: `${HOME_PULSE_HALO_NAME} 1.8s ${HOME_EASE} infinite`,
                            ...HOME_REDUCED_MOTION_SX,
                          }}
                        />
                        <Box
                          sx={{
                            position: 'relative',
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            bgcolor: 'var(--studio-primary)',
                          }}
                        />
                      </Box>
                    ) : null}
                  </Box>

                  <Box>
                    <Typography
                      sx={{
                        fontSize: '1.7rem',
                        fontWeight: 900,
                        lineHeight: 1.1,
                        letterSpacing: '-0.03em',
                        fontVariantNumeric: 'tabular-nums',
                        color: 'text.primary',
                      }}
                    >
                      {tile.value}
                    </Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 800, color: 'text.primary', mt: 0.4 }}>
                      {tile.label}
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.15 }}>
                      {tile.hint}
                    </Typography>
                  </Box>
                </Box>
              )
            })}
          </Box>
        </Box>
      </Box>
    </Box>
  )
})

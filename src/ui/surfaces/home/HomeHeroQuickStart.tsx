import * as React from 'react'
import { Box, Button, IconButton, InputBase, Tooltip, Typography } from '@mui/material'
import ArrowOutwardRoundedIcon from '@mui/icons-material/ArrowOutwardRounded'
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import WorkspacesOutlinedIcon from '@mui/icons-material/WorkspacesOutlined'
import type { HomeGreeting, HomeOverviewStats } from '../../../domain/homeDashboard'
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

export type HomeHeroQuickStartProps = {
  greeting: HomeGreeting
  stats: HomeOverviewStats
  roles: readonly any[]
  activeRoleId: string
  onQuickStartPrompt: (roleId: string, promptText: string) => void
  onQuickCreateRoleSession: (roleId: string) => void
  onOpenRolesModal: () => void
  onOpenWorkspacesModal: () => void
  onOpenRunningSessions: () => void
  onOpenSettings: (tab: 'roles' | 'workspaces') => void
}

const MAX_QUICK_ROLE_CHIPS = 6

export const HomeHeroQuickStart = React.memo(function HomeHeroQuickStart(props: HomeHeroQuickStartProps) {
  const {
    greeting,
    stats,
    roles,
    activeRoleId,
    onQuickStartPrompt,
    onQuickCreateRoleSession,
    onOpenRolesModal,
    onOpenWorkspacesModal,
    onOpenRunningSessions,
    onOpenSettings,
  } = props

  const [pickedRoleId, setPickedRoleId] = React.useState('')
  const [promptText, setPromptText] = React.useState('')

  const effectiveRole = React.useMemo(() => {
    const byPicked = roles.find((item) => String(item?.id || '') === pickedRoleId)
    if (byPicked) return byPicked
    const byActive = roles.find((item) => String(item?.id || '') === activeRoleId)
    return byActive || roles[0] || null
  }, [roles, pickedRoleId, activeRoleId])

  const effectiveRoleId = String(effectiveRole?.id || '')
  const effectiveRoleName = String(effectiveRole?.name || '角色')
  const quickRoles = React.useMemo(() => roles.slice(0, MAX_QUICK_ROLE_CHIPS), [roles])
  const trimmedPrompt = promptText.trim()
  const canSendPrompt = !!effectiveRoleId && !!trimmedPrompt

  const submitPrompt = React.useCallback(() => {
    if (!effectiveRoleId || !trimmedPrompt) return
    setPromptText('')
    onQuickStartPrompt(effectiveRoleId, trimmedPrompt)
  }, [effectiveRoleId, trimmedPrompt, onQuickStartPrompt])

  const hasRunning = stats.runningCount > 0

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* 非对称顶部问候与主动作区 */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          alignItems: { xs: 'flex-start', md: 'flex-end' },
          justifyContent: 'space-between',
          gap: 2,
          ...homeEntranceSx(0),
        }}
      >
        <Box sx={{ minWidth: 0, maxWidth: 680 }}>
          {/* 实时状态呼吸胶囊 */}
          <Box
            component="button"
            type="button"
            onClick={hasRunning ? onOpenRunningSessions : onOpenRolesModal}
            sx={{
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'inherit',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 1,
              px: 1.5,
              py: 0.5,
              mb: 1.15,
              borderRadius: 999,
              bgcolor: hasRunning ? colorMixVar('--studio-primary', 14) : colorMixVar('--studio-paper', 78),
              color: hasRunning ? 'primary.main' : 'text.secondary',
              fontSize: 12,
              fontWeight: 800,
              boxShadow: 'var(--studio-shadow-soft)',
              transition: `transform 240ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}`,
              '&:hover': {
                transform: 'translateY(-1px)',
                bgcolor: colorMixVar('--studio-primary', hasRunning ? 20 : 12),
                color: 'primary.main',
              },
              '&:active': { transform: 'scale(0.98)' },
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            <Box sx={{ position: 'relative', width: 8, height: 8, flexShrink: 0 }}>
              <Box
                sx={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  bgcolor: hasRunning ? 'var(--studio-primary)' : 'var(--studio-success)',
                  animation: `${HOME_PULSE_HALO_NAME} ${hasRunning ? '1.8s' : '3.4s'} ${HOME_EASE} infinite`,
                  ...HOME_REDUCED_MOTION_SX,
                }}
              />
              <Box
                sx={{
                  position: 'relative',
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: hasRunning ? 'var(--studio-primary)' : 'var(--studio-success)',
                }}
              />
            </Box>
            {hasRunning
              ? `${stats.runningCount} 个会话正在生成中 · 点击查看`
              : `${stats.roleCount} 位角色 · ${stats.workspaceCount} 个工作区已就绪`}
          </Box>

          <Typography
            component="h1"
            sx={{
              fontSize: { xs: '1.75rem', sm: '2.1rem', md: '2.35rem' },
              fontWeight: 900,
              letterSpacing: '-0.035em',
              lineHeight: 1.14,
              color: 'text.primary',
              mb: 0.65,
            }}
          >
            {greeting.title}
          </Typography>
          <Typography
            sx={{
              fontSize: 14.25,
              lineHeight: 1.55,
              color: 'text.secondary',
              maxWidth: '52ch',
            }}
          >
            {greeting.subtitle}
          </Typography>
        </Box>

        {/* 右侧嵌套胶囊主操作组（Button-in-Button 微动效） */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', flexShrink: 0 }}>
          <Button
            variant="contained"
            disableElevation
            disabled={!effectiveRoleId}
            onClick={() => {
              if (effectiveRoleId) onQuickCreateRoleSession(effectiveRoleId)
            }}
            sx={{
              borderRadius: 999,
              pl: 2.4,
              pr: 0.9,
              py: 0.85,
              fontSize: 13.5,
              fontWeight: 800,
              textTransform: 'none',
              whiteSpace: 'nowrap',
              gap: 1.25,
              bgcolor: 'var(--studio-primary)',
              color: 'var(--studio-button-text)',
              boxShadow: `0 14px 30px -14px ${colorMixVar('--studio-primary', 65)}`,
              transition: `transform 260ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}, box-shadow 260ms ${HOME_EASE}`,
              '&:hover': {
                bgcolor: 'var(--studio-primary-hover)',
                transform: 'translateY(-1.5px)',
                boxShadow: `0 18px 34px -14px ${colorMixVar('--studio-primary', 75)}`,
                '& .home-cta-orb': {
                  transform: 'translate3d(2px, -1px, 0) scale(1.08)',
                },
              },
              '&:active': { transform: 'scale(0.975)' },
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            新建对话
            <Box
              component="span"
              className="home-cta-orb"
              sx={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'rgba(255, 255, 255, 0.2)',
                transition: `transform 280ms ${HOME_EASE}`,
              }}
            >
              <AddRoundedIcon sx={{ fontSize: 17 }} />
            </Box>
          </Button>

          <Button
            onClick={onOpenRolesModal}
            startIcon={<PersonOutlinedIcon sx={{ fontSize: 17 }} />}
            sx={{
              borderRadius: 999,
              px: 2,
              py: 0.95,
              fontSize: 13,
              fontWeight: 800,
              textTransform: 'none',
              whiteSpace: 'nowrap',
              color: 'text.primary',
              bgcolor: colorMixVar('--studio-paper', 84),
              boxShadow: 'var(--studio-shadow-soft)',
              transition: `transform 240ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}`,
              '&:hover': {
                transform: 'translateY(-1px)',
                bgcolor: colorMixVar('--studio-primary', 12),
                color: 'primary.main',
              },
              '&:active': { transform: 'scale(0.975)' },
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            角色库
          </Button>

          <Button
            onClick={onOpenWorkspacesModal}
            startIcon={<WorkspacesOutlinedIcon sx={{ fontSize: 17 }} />}
            sx={{
              borderRadius: 999,
              px: 2,
              py: 0.95,
              fontSize: 13,
              fontWeight: 800,
              textTransform: 'none',
              whiteSpace: 'nowrap',
              color: 'text.primary',
              bgcolor: colorMixVar('--studio-paper', 84),
              boxShadow: 'var(--studio-shadow-soft)',
              transition: `transform 240ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}`,
              '&:hover': {
                transform: 'translateY(-1px)',
                bgcolor: colorMixVar('--studio-secondary', 12),
                color: 'secondary.main',
              },
              '&:active': { transform: 'scale(0.975)' },
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            工作区
          </Button>
        </Box>
      </Box>

      {/* 双层倒角快捷开聊胶囊：选角色 + 一句话直接起聊 */}
      <Box
        sx={{
          ...doubleBezelOuterSx('primary'),
          ...homeEntranceSx(70),
          '&:focus-within': {
            transform: 'translateY(-1.5px)',
            bgcolor: colorMixVar('--studio-primary', 12),
          },
        }}
      >
        <Box
          onPointerMove={handleSpotlightPointerMove}
          onPointerLeave={handleSpotlightPointerLeave}
          sx={{
            ...doubleBezelInnerSx('paper'),
            px: { xs: 1.75, sm: 2.25 },
            py: 1.55,
            gap: 1.25,
          }}
        >
          {/* 角色直选芯片带 */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            {quickRoles.length ? (
              <>
                {quickRoles.map((role: any) => {
                  const rid = String(role?.id || '')
                  const rname = String(role?.name || '角色')
                  const selected = rid === effectiveRoleId
                  return (
                    <Box
                      key={rid}
                      component="button"
                      type="button"
                      data-home-quick-role={rid}
                      aria-pressed={selected}
                      onClick={() => setPickedRoleId(rid)}
                      sx={{
                        border: 'none',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.75,
                        pl: 0.65,
                        pr: 1.4,
                        py: 0.45,
                        borderRadius: 999,
                        fontSize: 12.5,
                        fontWeight: selected ? 900 : 700,
                        color: selected ? 'primary.main' : 'text.secondary',
                        bgcolor: selected ? colorMixVar('--studio-primary', 16) : colorMixVar('--studio-primary', 5),
                        boxShadow: selected
                          ? `0 8px 18px -10px ${colorMixVar('--studio-primary', 55)}`
                          : 'none',
                        transition: `transform 220ms ${HOME_EASE}, background-color 200ms ${HOME_EASE}, color 200ms ${HOME_EASE}, box-shadow 220ms ${HOME_EASE}`,
                        '&:hover': {
                          color: 'primary.main',
                          bgcolor: colorMixVar('--studio-primary', selected ? 18 : 10),
                          transform: 'translateY(-1px)',
                        },
                        '&:active': { transform: 'scale(0.97)' },
                        ...HOME_REDUCED_MOTION_SX,
                      }}
                    >
                      <EntityAvatar kind="role" image={String(role?.avatarImage || '')} size={22} />
                      {rname}
                    </Box>
                  )
                })}
                {roles.length > MAX_QUICK_ROLE_CHIPS ? (
                  <Box
                    component="button"
                    type="button"
                    onClick={onOpenRolesModal}
                    sx={{
                      border: 'none',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.35,
                      px: 1.25,
                      py: 0.5,
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'text.secondary',
                      bgcolor: 'transparent',
                      '&:hover': { color: 'primary.main', bgcolor: colorMixVar('--studio-primary', 8) },
                    }}
                  >
                    全部 {roles.length} 位
                    <ArrowOutwardRoundedIcon sx={{ fontSize: 14 }} />
                  </Box>
                ) : null}
              </>
            ) : (
              <Button
                size="small"
                onClick={() => onOpenSettings('roles')}
                sx={{ borderRadius: 999, textTransform: 'none', fontWeight: 800 }}
              >
                去创建第一位角色
              </Button>
            )}
          </Box>

          {/* 无线条悬浮输入框 + 嵌套发送圆钮 */}
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              pl: 2,
              pr: 0.75,
              py: 0.65,
              borderRadius: '18px',
              bgcolor: colorMixVar('--studio-primary', 6),
              transition: `background-color 220ms ${HOME_EASE}, box-shadow 220ms ${HOME_EASE}`,
              '&:hover': {
                bgcolor: colorMixVar('--studio-primary', 9),
              },
              '&:focus-within': {
                bgcolor: 'var(--studio-field-focus)',
                boxShadow: 'var(--studio-focus)',
              },
            }}
          >
            <InputBase
              value={promptText}
              onChange={(event) => setPromptText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.shiftKey || (event.nativeEvent as any)?.isComposing) return
                event.preventDefault()
                submitPrompt()
              }}
              disabled={!effectiveRoleId}
              placeholder={
                effectiveRoleId
                  ? `向「${effectiveRoleName}」直接发一句话，按 Enter 立刻开启新对话…`
                  : '先创建角色即可在这里一键开启新对话…'
              }
              inputProps={{ 'aria-label': '快速开始新对话' }}
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: 14.5,
                fontWeight: 500,
                color: 'text.primary',
                '& input::placeholder': {
                  color: 'text.secondary',
                  opacity: 0.82,
                },
              }}
            />
            <Tooltip title={canSendPrompt ? `发给 ${effectiveRoleName} 并立即开聊` : '输入内容后发送'}>
              <span>
                <IconButton
                  aria-label="发送并开启新对话"
                  disabled={!canSendPrompt}
                  onClick={submitPrompt}
                  sx={{
                    width: 38,
                    height: 38,
                    borderRadius: '50%',
                    bgcolor: canSendPrompt ? 'var(--studio-primary)' : colorMixVar('--studio-primary', 10),
                    color: canSendPrompt ? 'var(--studio-button-text)' : 'text.disabled',
                    transition: `transform 240ms ${HOME_EASE}, background-color 220ms ${HOME_EASE}`,
                    '&:hover': canSendPrompt
                      ? {
                          bgcolor: 'var(--studio-primary-hover)',
                          transform: 'translateY(-1.5px) scale(1.05)',
                        }
                      : undefined,
                    '&:active': { transform: 'scale(0.95)' },
                    ...HOME_REDUCED_MOTION_SX,
                  }}
                >
                  <ArrowUpwardRoundedIcon sx={{ fontSize: 19 }} />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </Box>
      </Box>
    </Box>
  )
})

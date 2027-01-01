import * as React from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import {
  aggregateHomeActivity,
  collectAllEntitySessionScopes,
  collectHomeDaySessions,
  collectMissingEntitySessionScopes,
  type HomeDaySessionEntry,
  type HomeHeatmapCell,
} from '../../domain/homeActivity'
import { formatHomeDate } from '../../domain/homeAmbience'
import { shapeSvgPath } from '../../domain/homeShapes'
import { refreshScopes } from '../../domain/uiRefreshScope'
import { TOPBAR_H } from '../appConstants'
import { HeatmapDaySessionsDialog } from '../dialogs/HeatmapDaySessionsDialog'
import { useScopedUiVersions } from '../hooks/useScopedUiVersion'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { HomeActivityHeatmap } from './home/HomeActivityHeatmap'
import { HomeKineticMosaic, resolveHomeFlatTones } from './home/HomeShapes'
import {
  HOME_EMPHASIZED,
  HOME_KEYFRAMES_SX,
  HOME_KF,
  HOME_REDUCED_MOTION_SX,
  handleStageParallaxLeave,
  handleStageParallaxMove,
  homeMorphKeyframeName,
} from './home/homeMotion'

export type HomeSurfaceProps = {
  visible: boolean
  transparentChatBg: boolean
  controller?: any
  onOpenRoleSession?: (roleId: string, chatId: string) => void
  onOpenWorkspaceSession?: (workspaceId: string, roleId: string, chatId: string) => void
}

const NOOP_CONTROLLER = {
  getState: () => ({ data: null }),
  getScopeVer: () => 0,
  subscribeScope: () => () => {},
}

export const HomeSurface = React.memo(function HomeSurface(props: HomeSurfaceProps) {
  const { visible, transparentChatBg, controller, onOpenRoleSession, onOpenWorkspaceSession } = props
  // 隐藏态彻底卸载：聊天流式输出期间零 DOM 节点、零范围订阅、零唤醒。
  if (!visible) return null
  return (
    <HomeSurfaceActive
      transparentChatBg={transparentChatBg}
      controller={controller || NOOP_CONTROLLER}
      onOpenRoleSession={onOpenRoleSession}
      onOpenWorkspaceSession={onOpenWorkspaceSession}
    />
  )
})

const HOME_BASE_SCOPES: readonly string[] = [
  refreshScopes.appData(),
  refreshScopes.entities('roles'),
  refreshScopes.entities('workspaces'),
  refreshScopes.navigation(),
]

const HomeSurfaceActive = React.memo(function HomeSurfaceActive(props: {
  transparentChatBg: boolean
  controller: any
  onOpenRoleSession?: (roleId: string, chatId: string) => void
  onOpenWorkspaceSession?: (workspaceId: string, roleId: string, chatId: string) => void
}) {
  const { transparentChatBg, controller, onOpenRoleSession, onOpenWorkspaceSession } = props
  const isDark = useTheme().palette.mode === 'dark'
  const [phase, setPhase] = React.useState(0)
  const [dayDialogOpen, setDayDialogOpen] = React.useState(false)
  const [selectedDayCell, setSelectedDayCell] = React.useState<HomeHeatmapCell | null>(null)
  const onCyclePhase = React.useCallback(() => {
    setPhase((prev) => (prev + 1) % 4)
  }, [])
  const onSelectHeatmapDay = React.useCallback((cell: HomeHeatmapCell) => {
    setSelectedDayCell(cell)
    setDayDialogOpen(true)
  }, [])
  const onCloseDayDialog = React.useCallback(() => {
    setDayDialogOpen(false)
  }, [])
  const onSelectDaySession = React.useCallback(
    (entry: HomeDaySessionEntry) => {
      setDayDialogOpen(false)
      if (entry.targetKind === 'workspace') {
        onOpenWorkspaceSession?.(entry.workspaceId, entry.roleId, entry.chatId)
      } else {
        onOpenRoleSession?.(entry.roleId, entry.chatId)
      }
    },
    [onOpenRoleSession, onOpenWorkspaceSession],
  )

  // 先订阅基础实体目录，再动态订阅全部角色与工作区会话列表及当前活跃会话，确保发新消息返回主页即时刷新
  const baseVer = useScopedUiVersions(controller, HOME_BASE_SCOPES)

  const s = controller.getState?.() || {}
  const data = s.data
  const roles = Array.isArray(data?.roles) ? data.roles : []
  const workspaces = Array.isArray(data?.workspaces) ? data.workspaces : []

  const dynamicScopes = React.useMemo(() => {
    const entityScopes = collectAllEntitySessionScopes(roles, workspaces).map((sc) =>
      refreshScopes.chatList(sc.kind, sc.targetId),
    )
    const activeChat = typeof controller.activeChat === 'function' ? controller.activeChat() : null
    const activeRole = typeof controller.activeRole === 'function' ? controller.activeRole() : null
    const activeChatId = String(activeChat?.id || '').trim()
    const targetKind = String(s?.draft?.activeTargetKind || data?.ui?.activeTargetKind || 'role').trim()
    const wsId = String(s?.draft?.activeWorkspaceId || data?.ui?.activeWorkspaceId || '').trim()
    const roleId = String(activeRole?.id || s?.draft?.activeRoleId || data?.ui?.activeRoleId || '').trim()
    if (activeChatId && roleId) {
      if (targetKind === 'workspace' && wsId) {
        entityScopes.push(refreshScopes.session('workspace', `${wsId}::${roleId}`, activeChatId))
      } else {
        entityScopes.push(refreshScopes.session('role', roleId, activeChatId))
      }
    }
    return entityScopes
  }, [baseVer, controller, data, roles, workspaces, s?.draft])

  const listVer = useScopedUiVersions(controller, dynamicScopes)

  // 通过回调 ref 按需单次批量预热尚未加载的角色与工作区会话索引（零 useEffect、零定时器）
  const hydratedKeysRef = React.useRef<Set<string>>(new Set())
  const ensureScopesHydrated = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || typeof controller?.actions?.hydrateSessionIndexScopes !== 'function') return
      const missing = collectMissingEntitySessionScopes(data, roles, workspaces).filter((sc) => {
        const key = `${sc.kind}:${sc.targetId}`
        if (hydratedKeysRef.current.has(key)) return false
        hydratedKeysRef.current.add(key)
        return true
      })
      if (missing.length > 0) {
        void controller.actions.hydrateSessionIndexScopes(missing)
      }
    },
    [controller, data, roles, workspaces],
  )

  const now = React.useMemo(() => new Date(), [baseVer, listVer])
  const date = React.useMemo(() => formatHomeDate(now), [now])
  const activity = React.useMemo(
    () => aggregateHomeActivity(data, roles, workspaces, now),
    [baseVer, listVer, data, roles, workspaces, now],
  )
  const selectedDayEntries = React.useMemo(
    () =>
      selectedDayCell ? collectHomeDaySessions(data, roles, workspaces, selectedDayCell.dateKey) : [],
    [selectedDayCell, baseVer, listVer, data, roles, workspaces],
  )
  const tones = React.useMemo(() => resolveHomeFlatTones(isDark, transparentChatBg), [isDark, transparentChatBg])

  const cardBg =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-paper) 56%, transparent)'
      : 'var(--studio-paper)'
  const artCardBg =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-primary) 12%, color-mix(in srgb, var(--studio-paper) 48%, transparent))'
      : `color-mix(in srgb, var(--studio-primary) ${isDark ? 9 : 5}%, var(--studio-paper))`
  const statWellBg =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-text-primary) 7%, transparent)'
      : isDark
        ? 'color-mix(in srgb, var(--studio-text-primary) 5%, var(--studio-paper))'
        : 'color-mix(in srgb, var(--studio-primary) 6%, var(--studio-canvas))'

  const scopeSummaryText =
    activity.workspaceCount > 0
      ? `已汇总 ${activity.roleCount} 个角色与 ${activity.workspaceCount} 个工作区的对话记录`
      : activity.roleCount > 0
        ? `已汇总 ${activity.roleCount} 个角色的对话记录`
        : '连接后自动汇总全部角色与工作区的每日对话消息'

  const stats = [
    { label: '年度消息', value: activity.yearMessages.toLocaleString('en-US'), unit: '条' },
    { label: '活跃天数', value: activity.activeDays.toLocaleString('en-US'), unit: '天' },
    { label: '最长连续', value: activity.longestStreak.toLocaleString('en-US'), unit: '天' },
    { label: '累计会话', value: activity.totalSessions.toLocaleString('en-US'), unit: '个' },
  ] as const

  return (
    <Box
      ref={ensureScopesHydrated}
      data-home-surface="1"
      sx={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        ...HOME_KEYFRAMES_SX,
      }}
    >
      <Box
        data-home-stage="1"
        onPointerMove={handleStageParallaxMove}
        onPointerLeave={handleStageParallaxLeave}
        sx={{
          position: 'absolute',
          inset: 0,
          containerType: 'inline-size',
          overflowY: 'auto',
          overflowX: 'hidden',
          bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-canvas)',
          pt: `${TOPBAR_H + 12}px`,
          pb: 4,
          px: { xs: 2.5, sm: 3.5, md: 5 },
          display: 'flex',
          flexDirection: 'column',
          ...customScrollbarHiddenSx,
        }}
      >
        <Box
          sx={{
            width: '100%',
            maxWidth: 980,
            m: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: { xs: 2, md: 2.5 },
          }}
        >
          {/* 上半区：按舞台真实可用宽度（@container）自适应双栏或单栏，不被侧边栏挤压 */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr',
              '@container (min-width: 740px)': {
                gridTemplateColumns: 'minmax(0, 1.24fr) minmax(280px, 0.76fr)',
              },
              gap: { xs: 2, md: 2.5 },
              alignItems: 'stretch',
            }}
          >
            <Box
              data-home-overview="1"
              sx={{
                containerType: 'inline-size',
                borderRadius: '28px',
                bgcolor: cardBg,
                p: { xs: 2.75, md: 3.5 },
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                animation: `${HOME_KF.enter} 720ms ${HOME_EMPHASIZED} 40ms both`,
                ...HOME_REDUCED_MOTION_SX,
              }}
            >
              <Box>
                <Box
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 1,
                    px: 1.5,
                    py: 0.6,
                    borderRadius: '999px',
                    bgcolor: tones.primaryTray,
                  }}
                >
                  <Box
                    component="svg"
                    aria-hidden="true"
                    viewBox="0 0 100 100"
                    sx={{ width: 13, height: 13, display: 'block', flexShrink: 0 }}
                  >
                    <Box
                      component="path"
                      d={shapeSvgPath('clover')}
                      sx={{
                        fill: tones.primaryBold,
                        animation: `${homeMorphKeyframeName('emblemOuter')} 8s linear infinite`,
                        ...HOME_REDUCED_MOTION_SX,
                      }}
                    />
                  </Box>
                  <Typography
                    component="span"
                    sx={{
                      fontSize: '12px',
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                      color: 'var(--studio-text-primary)',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {date.yearWeekTag}
                  </Typography>
                </Box>

                <Typography
                  component="div"
                  data-home-date="1"
                  sx={{
                    mt: 2,
                    fontSize: 'clamp(1.65rem, 2.5vw, 2.2rem)',
                    fontWeight: 700,
                    letterSpacing: '-0.025em',
                    lineHeight: 1.18,
                    color: 'var(--studio-text-primary)',
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {date.headline}
                </Typography>

                <Typography
                  component="div"
                  sx={{
                    mt: 0.85,
                    fontSize: '13px',
                    lineHeight: 1.5,
                    color: 'var(--studio-text-secondary)',
                  }}
                >
                  {scopeSummaryText}
                </Typography>
              </Box>

              <Box
                sx={{
                  mt: 3,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  '@container (min-width: 440px)': {
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  },
                  gap: 1.25,
                }}
              >
                {stats.map((item) => (
                  <Box
                    key={item.label}
                    data-home-stat={item.label}
                    sx={{
                      borderRadius: '18px',
                      bgcolor: statWellBg,
                      px: 1.75,
                      py: 1.4,
                    }}
                  >
                    <Typography
                      component="div"
                      sx={{
                        fontSize: '12px',
                        fontWeight: 500,
                        color: 'var(--studio-text-secondary)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.label}
                    </Typography>
                    <Box sx={{ mt: 0.6, display: 'flex', alignItems: 'baseline', gap: 0.5 }}>
                      <Typography
                        component="span"
                        sx={{
                          fontSize: '1.35rem',
                          fontWeight: 700,
                          lineHeight: 1.1,
                          letterSpacing: '-0.02em',
                          color: 'var(--studio-text-primary)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {item.value}
                      </Typography>
                      <Typography
                        component="span"
                        sx={{
                          fontSize: '11.5px',
                          color: 'var(--studio-text-secondary)',
                        }}
                      >
                        {item.unit}
                      </Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>

            <Box
              data-home-art-card="1"
              sx={{
                borderRadius: '28px',
                bgcolor: artCardBg,
                p: { xs: 2.5, md: 3 },
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: `${HOME_KF.enter} 750ms ${HOME_EMPHASIZED} 90ms both`,
                ...HOME_REDUCED_MOTION_SX,
              }}
            >
              <HomeKineticMosaic
                phase={phase}
                onCyclePhase={onCyclePhase}
                transparentChatBg={transparentChatBg}
              />
            </Box>
          </Box>

          {/* 下半区：Git 风格最近一年 52 周真实对话消息热力图 */}
          <HomeActivityHeatmap
            activity={activity}
            transparentChatBg={transparentChatBg}
            activeDateKey={dayDialogOpen && selectedDayCell ? selectedDayCell.dateKey : ''}
            onSelectDay={onSelectHeatmapDay}
          />
        </Box>
      </Box>

      {selectedDayCell ? (
        <HeatmapDaySessionsDialog
          open={dayDialogOpen}
          cell={selectedDayCell}
          entries={selectedDayEntries}
          onClose={onCloseDayDialog}
          onSelectSession={onSelectDaySession}
        />
      ) : null}
    </Box>
  )
})

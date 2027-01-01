import * as React from 'react'
import { Box, Typography, useTheme } from '@mui/material'
import {
  HOME_HEATMAP_WEEKS,
  type HomeActivityReport,
  type HomeHeatmapCell,
  type HomeHeatmapLevel,
} from '../../../domain/homeActivity'
import { customScrollbarHiddenSx } from '../../scroll/customScrollbars'
import {
  HOME_COLOR_EASE,
  HOME_EMPHASIZED,
  HOME_KF,
  HOME_REDUCED_MOTION_SX,
  HOME_TACTILE_SPRING,
} from './homeMotion'

export type HomeActivityHeatmapProps = {
  activity: HomeActivityReport
  transparentChatBg: boolean
}

const HEATMAP_LEVELS: readonly HomeHeatmapLevel[] = [0, 1, 2, 3, 4]

const WEEKDAY_AXIS: readonly { row: number; label: string }[] = [
  { row: 1, label: '周一' },
  { row: 3, label: '周三' },
  { row: 5, label: '周五' },
  { row: 7, label: '周日' },
]

/**
 * 五档 100% 纯色扁平热力色阶（零渐变、零阴影）：
 * 全部从当前主题主色与纸面底色按阶梯混合派生，浅色与深色主题自动切换。
 */
export function resolveHeatmapLevelTones(isDark: boolean, transparentChatBg: boolean): Record<HomeHeatmapLevel, string> {
  const emptyCell = isDark
    ? transparentChatBg
      ? 'color-mix(in srgb, var(--studio-text-primary) 10%, transparent)'
      : 'color-mix(in srgb, var(--studio-text-primary) 7%, var(--studio-paper))'
    : 'color-mix(in srgb, var(--studio-primary) 7%, var(--studio-canvas))'

  return {
    0: emptyCell,
    1: `color-mix(in srgb, var(--studio-primary) ${isDark ? 28 : 24}%, var(--studio-paper))`,
    2: `color-mix(in srgb, var(--studio-primary) ${isDark ? 50 : 46}%, var(--studio-paper))`,
    3: `color-mix(in srgb, var(--studio-primary) ${isDark ? 74 : 70}%, var(--studio-paper))`,
    4: 'var(--studio-primary)',
  }
}

export const HomeActivityHeatmap = React.memo(function HomeActivityHeatmap(props: HomeActivityHeatmapProps) {
  const { activity, transparentChatBg } = props
  const isDark = useTheme().palette.mode === 'dark'
  const levelTones = React.useMemo(
    () => resolveHeatmapLevelTones(isDark, transparentChatBg),
    [isDark, transparentChatBg],
  )
  const [hoveredCell, setHoveredCell] = React.useState<HomeHeatmapCell | null>(null)
  const [pinnedDateKey, setPinnedDateKey] = React.useState<string>('')

  const pinnedCell = React.useMemo(() => {
    if (!pinnedDateKey) return null
    for (const week of activity.weeks) {
      for (const day of week.days) {
        if (day.dateKey === pinnedDateKey) return day
      }
    }
    return null
  }, [activity.weeks, pinnedDateKey])

  const inspectedCell = hoveredCell || pinnedCell
  const cardBg =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-paper) 56%, transparent)'
      : 'var(--studio-paper)'
  const badgeBg =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-primary) 22%, transparent)'
      : 'color-mix(in srgb, var(--studio-primary) 13%, var(--studio-paper))'

  return (
    <Box
      data-home-heatmap="1"
      sx={{
        width: '100%',
        borderRadius: '28px',
        bgcolor: cardBg,
        px: { xs: 2.25, md: 3.25 },
        py: { xs: 2.25, md: 2.75 },
        animation: `${HOME_KF.enter} 780ms ${HOME_EMPHASIZED} 140ms both`,
        ...HOME_REDUCED_MOTION_SX,
      }}
    >
      {/* 顶部标题栏：年度总消息数 + 悬停/锁定单日详情 + 五档纯色图例 */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.5,
          mb: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25, minWidth: 0 }}>
          <Typography
            component="div"
            sx={{
              fontSize: '15px',
              fontWeight: 700,
              letterSpacing: '-0.01em',
              color: 'var(--studio-text-primary)',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            {`过去一年共 ${activity.yearMessages.toLocaleString('en-US')} 条对话消息`}
          </Typography>

          <Box
            data-heatmap-readout="1"
            sx={{
              px: 1.25,
              py: 0.4,
              borderRadius: '999px',
              bgcolor: inspectedCell ? badgeBg : 'transparent',
              transition: `background-color 220ms ${HOME_COLOR_EASE}`,
            }}
          >
            <Typography
              component="span"
              sx={{
                display: 'block',
                fontSize: '12.5px',
                fontWeight: inspectedCell ? 600 : 500,
                color: inspectedCell ? 'var(--studio-text-primary)' : 'var(--studio-text-secondary)',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {inspectedCell
                ? `${inspectedCell.displayDate}（${inspectedCell.weekday}） · ${
                    inspectedCell.count > 0
                      ? `${inspectedCell.count.toLocaleString('en-US')} 条对话消息`
                      : '无对话消息'
                  }`
                : `当前连续活跃 ${activity.currentStreak} 天`}
            </Typography>
          </Box>
        </Box>

        <Box
          aria-hidden="true"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            flexShrink: 0,
            color: 'var(--studio-text-secondary)',
          }}
        >
          <Typography component="span" sx={{ fontSize: '11.5px', mr: 0.25 }}>
            少
          </Typography>
          {HEATMAP_LEVELS.map((lv) => (
            <Box
              key={lv}
              data-heatmap-legend={String(lv)}
              sx={{
                width: 11,
                height: 11,
                borderRadius: '3px',
                bgcolor: levelTones[lv],
              }}
            />
          ))}
          <Typography component="span" sx={{ fontSize: '11.5px', ml: 0.25 }}>
            多
          </Typography>
        </Box>
      </Box>

      {/* 53 周 × 7 天 Git 风格贡献矩阵（随容器宽度自适应格子间距，极窄窗口自动滚至最新周） */}
      <Box
        ref={(el: HTMLDivElement | null) => {
          if (el && el.scrollWidth > el.clientWidth) {
            el.scrollLeft = el.scrollWidth
          }
        }}
        sx={{
          width: '100%',
          containerType: 'inline-size',
          overflowX: 'auto',
          overflowY: 'hidden',
          ...customScrollbarHiddenSx,
        }}
      >
        <Box
          onMouseLeave={() => setHoveredCell(null)}
          sx={{
            minWidth: 480,
            display: 'grid',
            gridTemplateColumns: '28px minmax(0, 1fr)',
            columnGap: 1,
            rowGap: 0.5,
            alignItems: 'stretch',
          }}
        >
          {/* 左上角空白占位 + 顶部月份刻度 */}
          <Box />
          <Box
            aria-hidden="true"
            sx={{
              display: 'grid',
              gridTemplateColumns: `repeat(${HOME_HEATMAP_WEEKS}, minmax(0, 1fr))`,
              columnGap: 'clamp(2px, 0.38cqw, 3.5px)',
              height: 18,
              alignItems: 'end',
            }}
          >
            {activity.monthLabels.map((item) => {
              const nearRightEdge = item.colIndex >= HOME_HEATMAP_WEEKS - 2
              return (
                <Typography
                  key={`${item.colIndex}-${item.label}`}
                  component="span"
                  sx={{
                    gridColumn: nearRightEdge
                      ? `${Math.max(1, HOME_HEATMAP_WEEKS - 2)} / ${HOME_HEATMAP_WEEKS + 1}`
                      : `${item.colIndex + 1} / span 3`,
                    justifySelf: nearRightEdge ? 'end' : 'start',
                    fontSize: '11px',
                    lineHeight: 1.2,
                    fontWeight: 500,
                    color: 'var(--studio-text-secondary)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.label}
                </Typography>
              )
            })}
          </Box>

          {/* 左侧星期刻度 */}
          <Box
            aria-hidden="true"
            sx={{
              display: 'grid',
              gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
              rowGap: 'clamp(2px, 0.38cqw, 3.5px)',
              alignItems: 'center',
            }}
          >
            {WEEKDAY_AXIS.map((item) => (
              <Typography
                key={item.row}
                component="span"
                sx={{
                  gridRow: String(item.row),
                  fontSize: '10.5px',
                  lineHeight: 1,
                  color: 'var(--studio-text-secondary)',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.label}
              </Typography>
            ))}
          </Box>

          {/* 53 列 × 7 行按周纵向填充的纯色格子 */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: `repeat(${HOME_HEATMAP_WEEKS}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
              gridAutoFlow: 'column',
              gap: 'clamp(2px, 0.38cqw, 3.5px)',
            }}
          >
            {activity.weeks.flatMap((week) =>
              week.days.map((cell) => {
                const isPinned = pinnedDateKey === cell.dateKey
                const tooltipText = cell.isFuture
                  ? ''
                  : `${cell.displayDate}（${cell.weekday}）：${cell.count} 条对话消息`

                return (
                  <Box
                    key={cell.dateKey}
                    data-heatmap-day={cell.dateKey}
                    data-heatmap-count={String(cell.count)}
                    data-heatmap-level={String(cell.level)}
                    data-heatmap-today={cell.isToday ? '1' : undefined}
                    title={tooltipText || undefined}
                    onMouseOver={cell.isFuture ? undefined : () => setHoveredCell(cell)}
                    onClick={
                      cell.isFuture
                        ? undefined
                        : () => setPinnedDateKey((prev) => (prev === cell.dateKey ? '' : cell.dateKey))
                    }
                    sx={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: 'clamp(2px, 0.36cqw, 3.5px)',
                      bgcolor: levelTones[cell.level],
                      opacity: cell.isFuture ? 0.22 : 1,
                      cursor: cell.isFuture ? 'default' : 'pointer',
                      transform: isPinned ? 'scale(1.16)' : 'scale(1)',
                      boxShadow: isPinned
                        ? '0 0 0 2px var(--studio-secondary)'
                        : cell.isToday
                          ? 'inset 0 0 0 1.5px var(--studio-secondary)'
                          : 'none',
                      transition: `transform 180ms ${HOME_TACTILE_SPRING}, background-color 260ms ${HOME_COLOR_EASE}`,
                      '&:hover': cell.isFuture
                        ? undefined
                        : {
                            transform: 'scale(1.22)',
                            zIndex: 2,
                          },
                      ...HOME_REDUCED_MOTION_SX,
                    }}
                  />
                )
              }),
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  )
})

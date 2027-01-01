import * as React from 'react'
import { Box, Typography } from '@mui/material'
import { formatHomeDate } from '../../domain/homeAmbience'
import { TOPBAR_H } from '../appConstants'
import { HOME_FLAT_TONES, HomeKineticMosaic } from './home/HomeShapes'
import {
  HOME_EMPHASIZED,
  HOME_KEYFRAMES_SX,
  HOME_KF,
  HOME_REDUCED_MOTION_SX,
  handleStageParallaxLeave,
  handleStageParallaxMove,
} from './home/homeMotion'

export type HomeSurfaceProps = {
  visible: boolean
  transparentChatBg: boolean
}

// 纯观赏主页（Material 3 Expressive 纯色微雕取向）：
// - 100% 纯色扁平色调（严格零渐变、零阴影、零分割线），与客户端无线条纯色主题完全同源；
// - 摒弃巨型色块与巨型标题，以精巧的 4×3 Material 几何形变微雕居中呼吸，四周保留充沛留白；
// - 仅附一行极克制的小号等宽日期事实铭牌；
// - 隐藏态直接卸载，不订阅任何业务范围，不放任何工作型按钮或输入框。
export const HomeSurface = React.memo(function HomeSurface(props: HomeSurfaceProps) {
  const { visible, transparentChatBg } = props
  const [phase, setPhase] = React.useState(0)
  const date = React.useMemo(() => formatHomeDate(new Date()), [visible])
  const onCyclePhase = React.useCallback(() => {
    setPhase((prev) => (prev + 1) % 4)
  }, [])

  if (!visible) return null

  return (
    <Box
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
          overflow: 'hidden',
          bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-canvas)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          pt: `${TOPBAR_H}px`,
          pb: 3,
          px: 3,
        }}
      >
        <HomeKineticMosaic
          phase={phase}
          onCyclePhase={onCyclePhase}
          transparentChatBg={transparentChatBg}
        />

        <Box
          data-home-date="1"
          sx={{
            mt: 3.5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 1.25,
            whiteSpace: 'nowrap',
            color: 'color-mix(in srgb, var(--studio-text-secondary) 72%, transparent)',
            animation: `${HOME_KF.enter} 820ms ${HOME_EMPHASIZED} 260ms both`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <Typography
            component="span"
            sx={{
              fontSize: '12.5px',
              fontWeight: 500,
              letterSpacing: '0.14em',
              lineHeight: 1,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {date.dateStamp}
          </Typography>
          <Box
            aria-hidden="true"
            sx={{
              width: 5,
              height: 5,
              borderRadius: '999px',
              bgcolor: HOME_FLAT_TONES.primaryBold,
              flexShrink: 0,
            }}
          />
          <Typography
            component="span"
            sx={{
              fontSize: '12.5px',
              fontWeight: 500,
              letterSpacing: '0.12em',
              lineHeight: 1,
            }}
          >
            {date.weekday}
          </Typography>
        </Box>
      </Box>
    </Box>
  )
})

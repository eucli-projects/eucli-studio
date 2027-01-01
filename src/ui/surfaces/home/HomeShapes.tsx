import * as React from 'react'
import { Box, useTheme } from '@mui/material'
import { shapeSvgPath } from '../../../domain/homeShapes'
import {
  HOME_COLOR_EASE,
  HOME_EMPHASIZED,
  HOME_KF,
  HOME_MORPH_SEQUENCES,
  HOME_REDUCED_MOTION_SX,
  HOME_TACTILE_SPRING,
  homeMorphKeyframeName,
  homeParallaxSx,
  type HomeMorphName,
} from './homeMotion'

const BLEND_ACCENT = 'color-mix(in srgb, var(--studio-primary) 52%, var(--studio-secondary))'

/**
 * 100% 纯色扁平 Material 3 色调阶梯（零渐变、零阴影、零描边）：
 * 全部由当前主题 CSS 变量混合派生，深浅色主题与透明壁纸模式均柔和通透。
 */
export function resolveHomeFlatTones(isDark: boolean, transparentChatBg: boolean) {
  const trayBase =
    isDark && transparentChatBg
      ? 'color-mix(in srgb, var(--studio-paper) 52%, transparent)'
      : 'var(--studio-paper)'
  const pearl = isDark
    ? 'color-mix(in srgb, var(--studio-primary) 26%, var(--studio-text-primary))'
    : 'var(--studio-paper)'

  return {
    primaryBold: isDark
      ? 'color-mix(in srgb, var(--studio-primary) 76%, var(--studio-paper))'
      : 'color-mix(in srgb, var(--studio-primary) 78%, var(--studio-paper))',
    primaryMid: isDark
      ? 'color-mix(in srgb, var(--studio-primary) 42%, var(--studio-paper))'
      : 'color-mix(in srgb, var(--studio-primary) 36%, var(--studio-paper))',
    primaryTray: transparentChatBg
      ? 'color-mix(in srgb, var(--studio-primary) 18%, transparent)'
      : `color-mix(in srgb, var(--studio-primary) ${isDark ? 20 : 15}%, var(--studio-paper))`,
    secondaryBold: isDark
      ? 'color-mix(in srgb, var(--studio-secondary) 72%, var(--studio-paper))'
      : 'color-mix(in srgb, var(--studio-secondary) 70%, var(--studio-paper))',
    secondaryMid: isDark
      ? 'color-mix(in srgb, var(--studio-secondary) 40%, var(--studio-paper))'
      : 'color-mix(in srgb, var(--studio-secondary) 32%, var(--studio-paper))',
    secondaryTray: transparentChatBg
      ? 'color-mix(in srgb, var(--studio-secondary) 18%, transparent)'
      : `color-mix(in srgb, var(--studio-secondary) ${isDark ? 20 : 16}%, var(--studio-paper))`,
    blendBold: `color-mix(in srgb, ${BLEND_ACCENT} ${isDark ? 64 : 58}%, var(--studio-paper))`,
    neutralTray: isDark
      ? `color-mix(in srgb, var(--studio-text-primary) 8%, ${trayBase})`
      : `color-mix(in srgb, var(--studio-primary) 4%, ${trayBase})`,
    paperPearl: pearl,
    eyeCutout: transparentChatBg ? pearl : isDark ? pearl : 'var(--studio-canvas)',
  }
}

export const HOME_FLAT_TONES = resolveHomeFlatTones(false, false)

type PaletteScheme = {
  emblemOuter: string
  emblemInner: string
  shuttleTray: string
  shuttleToken: string
  shuttleDot: string
  bloomOuter: string
  duetTray: string
  duetTop: string
  duetBottom: string
  archFill: string
  waveTray: string
  waveA: string
  waveB: string
  waveC: string
}

function buildPalettePhases(tones: ReturnType<typeof resolveHomeFlatTones>): readonly PaletteScheme[] {
  return [
    {
      emblemOuter: tones.primaryMid,
      emblemInner: tones.primaryBold,
      shuttleTray: tones.secondaryTray,
      shuttleToken: tones.secondaryBold,
      shuttleDot: tones.secondaryMid,
      bloomOuter: tones.blendBold,
      duetTray: tones.primaryTray,
      duetTop: tones.primaryBold,
      duetBottom: tones.primaryMid,
      archFill: tones.secondaryBold,
      waveTray: tones.neutralTray,
      waveA: tones.primaryMid,
      waveB: tones.primaryBold,
      waveC: tones.blendBold,
    },
    {
      emblemOuter: tones.secondaryMid,
      emblemInner: tones.secondaryBold,
      shuttleTray: tones.primaryTray,
      shuttleToken: tones.primaryBold,
      shuttleDot: tones.primaryMid,
      bloomOuter: tones.primaryBold,
      duetTray: tones.secondaryTray,
      duetTop: tones.blendBold,
      duetBottom: tones.secondaryMid,
      archFill: tones.blendBold,
      waveTray: tones.neutralTray,
      waveA: tones.secondaryBold,
      waveB: tones.blendBold,
      waveC: tones.primaryMid,
    },
    {
      emblemOuter: tones.primaryTray,
      emblemInner: tones.blendBold,
      shuttleTray: tones.neutralTray,
      shuttleToken: tones.primaryBold,
      shuttleDot: tones.secondaryMid,
      bloomOuter: tones.secondaryBold,
      duetTray: tones.primaryTray,
      duetTop: tones.secondaryBold,
      duetBottom: tones.primaryMid,
      archFill: tones.primaryBold,
      waveTray: tones.secondaryTray,
      waveA: tones.blendBold,
      waveB: tones.primaryBold,
      waveC: tones.secondaryMid,
    },
    {
      emblemOuter: tones.primaryMid,
      emblemInner: tones.secondaryBold,
      shuttleTray: tones.primaryTray,
      shuttleToken: tones.blendBold,
      shuttleDot: tones.primaryMid,
      bloomOuter: tones.primaryMid,
      duetTray: tones.neutralTray,
      duetTop: tones.primaryBold,
      duetBottom: tones.secondaryMid,
      archFill: tones.primaryBold,
      waveTray: tones.primaryTray,
      waveA: tones.primaryBold,
      waveB: tones.secondaryBold,
      waveC: tones.primaryMid,
    },
  ]
}

type SvgMorphLayerProps = {
  morph: HomeMorphName
  fill: string
  morphSeconds: number
  morphDelayMs?: number
  colorDelayMs?: number
  spinSeconds?: number
  spinReverse?: boolean
  rockSeconds?: number
  sx?: Record<string, unknown>
}

/** 单个 C1 连续三次贝塞尔 SVG 形变矢量层（100% 纯色填充）。 */
const SvgMorphLayer = React.memo(function SvgMorphLayer(props: SvgMorphLayerProps) {
  const {
    morph,
    fill,
    morphSeconds,
    morphDelayMs = 0,
    colorDelayMs = 0,
    spinSeconds,
    spinReverse = false,
    rockSeconds,
    sx,
  } = props
  const initialD = shapeSvgPath(HOME_MORPH_SEQUENCES[morph][0])

  const motionAnimation = spinSeconds
    ? `${HOME_KF.spin} ${spinSeconds}s linear infinite${spinReverse ? ' reverse' : ''}`
    : rockSeconds
      ? `${HOME_KF.rock} ${rockSeconds}s ease-in-out infinite`
      : 'none'

  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        animation: motionAnimation,
        ...HOME_REDUCED_MOTION_SX,
        ...sx,
      }}
    >
      <Box
        component="svg"
        viewBox="0 0 100 100"
        sx={{
          width: '100%',
          height: '100%',
          display: 'block',
          overflow: 'visible',
        }}
      >
        <Box
          component="path"
          data-home-shape={morph}
          d={initialD}
          sx={{
            fill,
            transition: `fill 620ms ${HOME_COLOR_EASE} ${colorDelayMs}ms`,
            animation: `${homeMorphKeyframeName(morph)} ${morphSeconds}s linear ${morphDelayMs}ms infinite`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        />
      </Box>
    </Box>
  )
})

function tileInteractiveSx(enterDelayMs: number) {
  return {
    position: 'relative',
    minWidth: 0,
    minHeight: 0,
    animation: `${HOME_KF.enter} 760ms ${HOME_EMPHASIZED} ${enterDelayMs}ms both`,
    transition: `transform 540ms ${HOME_TACTILE_SPRING}, background-color 620ms ${HOME_COLOR_EASE}`,
    '&:hover': { transform: 'scale(1.05)' },
    '&:active': { transform: 'scale(0.96)' },
    ...HOME_REDUCED_MOTION_SX,
  } as const
}

export type HomeKineticMosaicProps = {
  phase: number
  onCyclePhase: () => void
  transparentChatBg: boolean
}

/**
 * 4×3 瑞士网格互锁的 Material 3 Expressive 动态几何微雕（6 单元 = 12 格，零空洞）：
 * 整体控制在精致的掌心画幅，周围留出充沛空白；点击任意处触发错峰色调与弹簧姿态涟漪。
 */
export const HomeKineticMosaic = React.memo(function HomeKineticMosaic(props: HomeKineticMosaicProps) {
  const { phase, onCyclePhase, transparentChatBg } = props
  const isDark = useTheme().palette.mode === 'dark'
  const tones = React.useMemo(() => resolveHomeFlatTones(isDark, transparentChatBg), [isDark, transparentChatBg])
  const phases = React.useMemo(() => buildPalettePhases(tones), [tones])
  const scheme = phases[phase % phases.length]

  return (
    <Box
      data-home-mosaic="1"
      data-home-phase={String(phase)}
      aria-hidden="true"
      onClick={onCyclePhase}
      sx={{
        width: 'clamp(276px, 25vw, 348px)',
        aspectRatio: '4 / 3',
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
        gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
        gap: { xs: '11px', sm: '14px' },
        cursor: 'pointer',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        ...homeParallaxSx(6, 5),
      }}
    >
      {/* 单元 1（2×2）：双层同心反相形变徽章 + 镂空几何瞳孔 */}
      <Box
        data-home-tile="emblem"
        sx={{
          gridColumn: '1 / span 2',
          gridRow: '1 / span 2',
          ...tileInteractiveSx(40),
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: '4%',
            transform: `rotate(${phase * 45}deg)`,
            transition: `transform 680ms ${HOME_TACTILE_SPRING}`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <SvgMorphLayer
            morph="emblemOuter"
            fill={scheme.emblemOuter}
            morphSeconds={13.6}
            spinSeconds={68}
            colorDelayMs={0}
          />
          <SvgMorphLayer
            morph="emblemInner"
            fill={scheme.emblemInner}
            morphSeconds={9.4}
            spinSeconds={44}
            spinReverse
            colorDelayMs={40}
            sx={{ inset: '24%' }}
          />
          <SvgMorphLayer
            morph="emblemEye"
            fill={tones.eyeCutout}
            morphSeconds={7.2}
            spinSeconds={28}
            colorDelayMs={70}
            sx={{ inset: '41%' }}
          />
        </Box>
      </Box>

      {/* 单元 2（2×1）：Material 跑道胶囊滑梭（滑块沿同心圆弧端帽来回弹性滑行并形变） */}
      <Box
        data-home-tile="shuttle"
        sx={{
          gridColumn: '3 / span 2',
          gridRow: '1 / span 1',
          borderRadius: '999px',
          bgcolor: scheme.shuttleTray,
          p: '13%',
          ...tileInteractiveSx(100),
        }}
      >
        <Box
          sx={{
            position: 'relative',
            width: '100%',
            height: '100%',
            containerType: 'inline-size',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: '14%',
              pointerEvents: 'none',
            }}
          >
            <Box
              sx={{
                width: 6,
                height: 6,
                borderRadius: '999px',
                bgcolor: scheme.shuttleDot,
                transition: `background-color 620ms ${HOME_COLOR_EASE} 80ms`,
              }}
            />
            <Box
              sx={{
                width: 6,
                height: 6,
                borderRadius: '999px',
                bgcolor: scheme.shuttleDot,
                transition: `background-color 620ms ${HOME_COLOR_EASE} 110ms`,
              }}
            />
          </Box>

          <Box
            sx={{
              position: 'relative',
              height: '100%',
              aspectRatio: '1 / 1',
              animation: `${HOME_KF.shuttle} 7.6s linear infinite`,
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            <SvgMorphLayer
              morph="shuttle"
              fill={scheme.shuttleToken}
              morphSeconds={7.6}
              spinSeconds={24}
              colorDelayMs={60}
            />
            <Box
              sx={{
                position: 'absolute',
                inset: '38%',
                borderRadius: '999px',
                bgcolor: scheme.shuttleTray,
                transition: `background-color 620ms ${HOME_COLOR_EASE} 60ms`,
              }}
            />
          </Box>
        </Box>
      </Box>

      {/* 单元 3（1×1）：独立悬浮花瓣宝石 */}
      <Box
        data-home-tile="bloom"
        sx={{
          gridColumn: '3 / span 1',
          gridRow: '2 / span 1',
          ...tileInteractiveSx(160),
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: '7%',
            transform: `rotate(${phase * -30}deg)`,
            transition: `transform 680ms ${HOME_TACTILE_SPRING} 60ms`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <SvgMorphLayer
            morph="bloom"
            fill={scheme.bloomOuter}
            morphSeconds={10.2}
            spinSeconds={38}
            spinReverse
            colorDelayMs={90}
          />
          <SvgMorphLayer
            morph="bloomCore"
            fill={tones.paperPearl}
            morphSeconds={6.8}
            spinSeconds={20}
            colorDelayMs={110}
            sx={{ inset: '36%' }}
          />
        </Box>
      </Box>

      {/* 单元 4（1×2）：竖向对称胶囊（上下双子形变粒子反相呼吸平衡） */}
      <Box
        data-home-tile="duet"
        sx={{
          gridColumn: '4 / span 1',
          gridRow: '2 / span 2',
          borderRadius: '999px',
          bgcolor: scheme.duetTray,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          py: '18%',
          ...tileInteractiveSx(210),
        }}
      >
        <Box
          sx={{
            position: 'relative',
            width: '66%',
            aspectRatio: '1 / 1',
            animation: `${HOME_KF.duet} 6.4s ease-in-out infinite`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <SvgMorphLayer
            morph="duetTop"
            fill={scheme.duetTop}
            morphSeconds={8.8}
            spinSeconds={32}
            colorDelayMs={120}
          />
        </Box>
        <Box
          sx={{
            position: 'relative',
            width: '66%',
            aspectRatio: '1 / 1',
            animation: `${HOME_KF.duet} 6.4s ease-in-out -3.2s infinite`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <SvgMorphLayer
            morph="duetBottom"
            fill={scheme.duetBottom}
            morphSeconds={8.8}
            morphDelayMs={-2200}
            spinSeconds={32}
            spinReverse
            colorDelayMs={150}
          />
        </Box>
      </Box>

      {/* 单元 5（1×1）：建筑拱门与悬浮珠点（保持正向端庄微摆） */}
      <Box
        data-home-tile="arch"
        sx={{
          gridColumn: '1 / span 1',
          gridRow: '3 / span 1',
          ...tileInteractiveSx(260),
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: '7%',
            transform: `scale(${phase % 2 === 1 ? 0.94 : 1})`,
            transition: `transform 680ms ${HOME_TACTILE_SPRING} 110ms`,
            ...HOME_REDUCED_MOTION_SX,
          }}
        >
          <SvgMorphLayer
            morph="arch"
            fill={scheme.archFill}
            morphSeconds={11.6}
            rockSeconds={7.2}
            colorDelayMs={160}
          />
          <Box
            sx={{
              position: 'absolute',
              left: '39%',
              top: '27%',
              width: '22%',
              height: '22%',
              borderRadius: '999px',
              bgcolor: tones.paperPearl,
            }}
          />
        </Box>
      </Box>

      {/* 单元 6（2×1）：三音节错相形变律动胶囊 */}
      <Box
        data-home-tile="wave"
        sx={{
          gridColumn: '2 / span 2',
          gridRow: '3 / span 1',
          borderRadius: '999px',
          bgcolor: scheme.waveTray,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-evenly',
          px: '9%',
          ...tileInteractiveSx(310),
        }}
      >
        {(
          [
            { morph: 'waveA', fill: scheme.waveA, delayMs: 0 },
            { morph: 'waveB', fill: scheme.waveB, delayMs: -1100 },
            { morph: 'waveC', fill: scheme.waveC, delayMs: -2200 },
          ] as const
        ).map((item, idx) => (
          <Box
            key={item.morph}
            sx={{
              position: 'relative',
              width: '23%',
              aspectRatio: '1 / 1',
              animation: `${HOME_KF.bob} 3.6s ease-in-out ${idx * -900}ms infinite`,
              ...HOME_REDUCED_MOTION_SX,
            }}
          >
            <SvgMorphLayer
              morph={item.morph}
              fill={item.fill}
              morphSeconds={8.4}
              morphDelayMs={item.delayMs}
              spinSeconds={28}
              spinReverse={idx === 1}
              colorDelayMs={180 + idx * 35}
            />
          </Box>
        ))}
      </Box>
    </Box>
  )
})

import type * as React from 'react'
import { buildSvgMorphKeyframes, HOME_SPRING_EASE, type HomeShapeName } from '../../../domain/homeShapes'

// 主页动效原语（Material 3 Expressive 纯色几何取向）：
// - 矢量轮廓形变走 SVG `<path>` 的 CSS `d: path(...)` 三次贝塞尔插值 + 弹簧曲线；
// - 位移、自转、呼吸仅操作 GPU 合成属性（transform / opacity），绝不触发布局重排；
// - 关键帧直接挂在主页根节点 sx，不引额外动画库、不加 useEffect、不起定时器；
// - 指针微视差只改写舞台 CSS 变量，零 React 重渲染，完整遵守 prefers-reduced-motion。

/** Material 3 emphasized decelerate：入场与柔和过渡用。 */
export const HOME_EMPHASIZED = 'cubic-bezier(0.05, 0.7, 0.1, 1)'
/** 细腻触感弹簧：悬停与点击姿态切换用。 */
export const HOME_TACTILE_SPRING = 'cubic-bezier(0.34, 1.46, 0.64, 1)'
/** 色调平滑过渡缓动。 */
export const HOME_COLOR_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

export const HOME_MORPH_SEQUENCES = {
  emblemOuter: ['clover', 'squircle', 'flower', 'cookie'],
  emblemInner: ['squircle', 'circle', 'diamond', 'clover'],
  emblemEye: ['circle', 'diamond', 'squircle'],
  shuttle: ['circle', 'flower', 'squircle', 'clover'],
  bloom: ['flower', 'diamond', 'cookie', 'circle'],
  bloomCore: ['circle', 'squircle', 'diamond'],
  duetTop: ['clover', 'circle', 'squircle', 'flower'],
  duetBottom: ['circle', 'squircle', 'flower', 'clover'],
  arch: ['arch', 'squircle', 'pill', 'clover'],
  waveA: ['circle', 'squircle', 'clover', 'flower'],
  waveB: ['squircle', 'clover', 'flower', 'circle'],
  waveC: ['clover', 'flower', 'circle', 'squircle'],
} as const satisfies Record<string, readonly HomeShapeName[]>

export type HomeMorphName = keyof typeof HOME_MORPH_SEQUENCES

export function homeMorphKeyframeName(name: HomeMorphName): string {
  return `fw-home-morph-${name}`
}

export const HOME_KF = {
  spin: 'fw-home-spin',
  rock: 'fw-home-rock',
  shuttle: 'fw-home-shuttle',
  duet: 'fw-home-duet',
  bob: 'fw-home-bob',
  enter: 'fw-home-enter',
} as const

function morphKeyframesSx(): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const name of Object.keys(HOME_MORPH_SEQUENCES) as HomeMorphName[]) {
    out[`@keyframes ${homeMorphKeyframeName(name)}`] = buildSvgMorphKeyframes(HOME_MORPH_SEQUENCES[name])
  }
  return out
}

export const HOME_KEYFRAMES_SX = {
  ...morphKeyframesSx(),
  [`@keyframes ${HOME_KF.spin}`]: {
    '0%': { transform: 'rotate(0deg)' },
    '100%': { transform: 'rotate(360deg)' },
  },
  [`@keyframes ${HOME_KF.rock}`]: {
    '0%, 100%': { transform: 'rotate(-3.5deg)' },
    '50%': { transform: 'rotate(3.5deg)' },
  },
  [`@keyframes ${HOME_KF.shuttle}`]: {
    '0%, 14%': {
      transform: 'translate3d(0, 0, 0)',
      animationTimingFunction: HOME_SPRING_EASE,
    },
    '50%, 64%': {
      transform: 'translate3d(calc(100cqw - 100%), 0, 0)',
      animationTimingFunction: HOME_SPRING_EASE,
    },
    '100%': {
      transform: 'translate3d(0, 0, 0)',
    },
  },
  [`@keyframes ${HOME_KF.duet}`]: {
    '0%, 100%': {
      transform: 'translate3d(0, 2px, 0) scale(0.82)',
    },
    '50%': {
      transform: 'translate3d(0, -2px, 0) scale(1.06)',
    },
  },
  [`@keyframes ${HOME_KF.bob}`]: {
    '0%, 100%': { transform: 'translate3d(0, 3px, 0) scale(0.94)' },
    '50%': { transform: 'translate3d(0, -3px, 0) scale(1.05)' },
  },
  [`@keyframes ${HOME_KF.enter}`]: {
    '0%': { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.9)' },
    '100%': { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
  },
} as const

export const HOME_REDUCED_MOTION_SX = {
  '@media (prefers-reduced-motion: reduce)': {
    animation: 'none !important',
    transition: 'none !important',
  },
} as const

/** 克制微视差：最大偏移控制在数像素之内，营造沉静精致的空间呼吸感。 */
export function homeParallaxSx(depthX: number, depthY: number) {
  return {
    transform: `translate3d(calc(var(--mx, 0) * ${depthX}px), calc(var(--my, 0) * ${depthY}px), 0)`,
    transition: `transform 1100ms ${HOME_EMPHASIZED}`,
    willChange: 'transform',
    ...HOME_REDUCED_MOTION_SX,
  }
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(-1, Math.min(1, value))
}

export function handleStageParallaxMove(event: React.PointerEvent<HTMLElement>) {
  const el = event.currentTarget
  const width = window.innerWidth || 1
  const height = window.innerHeight || 1
  el.style.setProperty('--mx', clampUnit((event.clientX / width) * 2 - 1).toFixed(3))
  el.style.setProperty('--my', clampUnit((event.clientY / height) * 2 - 1).toFixed(3))
}

export function handleStageParallaxLeave(event: React.PointerEvent<HTMLElement>) {
  event.currentTarget.style.setProperty('--mx', '0')
  event.currentTarget.style.setProperty('--my', '0')
}

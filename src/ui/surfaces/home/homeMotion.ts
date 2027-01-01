import * as React from 'react'
import { colorMixVar } from '../../colorThemeStyles'

// 主页专用动效原语：
// - 全部基于 GPU 合成属性（transform / opacity），绝不动画布局属性；
// - 统一采用自定义弹簧感三次贝塞尔曲线，禁止生硬 linear / ease-in-out；
// - 完整遵守 prefers-reduced-motion；
// - 指针光斑直接写入当前元素 CSS 自定义变量，零 React 重渲染、零 effect、零定时器；
// - Keyframes 直接通过 MUI sx 声明，不额外直导 @emotion/react 实例。

export const HOME_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

export const HOME_STAGE_RISE_NAME = 'fw-home-stage-rise'
export const HOME_ORB_PRIMARY_NAME = 'fw-home-orb-primary'
export const HOME_ORB_SECONDARY_NAME = 'fw-home-orb-secondary'
export const HOME_PULSE_HALO_NAME = 'fw-home-pulse-halo'

export const HOME_KEYFRAMES_SX = {
  [`@keyframes ${HOME_STAGE_RISE_NAME}`]: {
    '0%': {
      opacity: 0,
      transform: 'translate3d(0, 18px, 0) scale(0.986)',
    },
    '100%': {
      opacity: 1,
      transform: 'translate3d(0, 0, 0) scale(1)',
    },
  },
  [`@keyframes ${HOME_ORB_PRIMARY_NAME}`]: {
    '0%': { transform: 'translate3d(0, 0, 0) scale(1)' },
    '33%': { transform: 'translate3d(34px, -22px, 0) scale(1.06)' },
    '66%': { transform: 'translate3d(-18px, 26px, 0) scale(0.96)' },
    '100%': { transform: 'translate3d(0, 0, 0) scale(1)' },
  },
  [`@keyframes ${HOME_ORB_SECONDARY_NAME}`]: {
    '0%': { transform: 'translate3d(0, 0, 0) scale(1)' },
    '40%': { transform: 'translate3d(-32px, 24px, 0) scale(1.07)' },
    '75%': { transform: 'translate3d(24px, -18px, 0) scale(0.95)' },
    '100%': { transform: 'translate3d(0, 0, 0) scale(1)' },
  },
  [`@keyframes ${HOME_PULSE_HALO_NAME}`]: {
    '0%': { transform: 'scale(0.92)', opacity: 0.72 },
    '75%': { transform: 'scale(2.35)', opacity: 0 },
    '100%': { transform: 'scale(2.35)', opacity: 0 },
  },
} as const

export const HOME_REDUCED_MOTION_SX = {
  '@media (prefers-reduced-motion: reduce)': {
    animation: 'none !important',
    transition: 'none !important',
  },
} as const

/** 交错入场动画样式：以固定节拍串联整个主页的视觉出现顺序。 */
export function homeEntranceSx(delayMs: number) {
  return {
    animation: `${HOME_STAGE_RISE_NAME} 620ms ${HOME_EASE} ${delayMs}ms both`,
    ...HOME_REDUCED_MOTION_SX,
  }
}

/** 指针实时光斑写入：绕过 React 状态树，120fps 顺滑响应。 */
export function handleSpotlightPointerMove(event: React.PointerEvent<HTMLElement>) {
  const el = event.currentTarget
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  el.style.setProperty('--spot-x', `${Math.round(event.clientX - rect.left)}px`)
  el.style.setProperty('--spot-y', `${Math.round(event.clientY - rect.top)}px`)
  el.style.setProperty('--spot-opacity', '1')
}

export function handleSpotlightPointerLeave(event: React.PointerEvent<HTMLElement>) {
  event.currentTarget.style.setProperty('--spot-opacity', '0')
}

/**
 * 无线条双层倒角外壳（Double-Bezel Outer Shell）：
 * 以柔和底色差与同心大圆角建立“托盘”质感，全程零 border / outline。
 */
export function doubleBezelOuterSx(tone: 'neutral' | 'primary' | 'secondary' = 'neutral') {
  const bg =
    tone === 'primary'
      ? colorMixVar('--studio-primary', 8)
      : tone === 'secondary'
        ? colorMixVar('--studio-secondary', 8)
        : colorMixVar('--studio-paper', 56)

  return {
    p: '6px',
    borderRadius: '28px',
    bgcolor: bg,
    display: 'flex',
    flexDirection: 'column' as const,
    minWidth: 0,
    minHeight: 0,
    transition: `transform 320ms ${HOME_EASE}, background-color 260ms ${HOME_EASE}`,
    ...HOME_REDUCED_MOTION_SX,
  }
}

/**
 * 无线条双层倒角内核（Double-Bezel Inner Core）：
 * 与外壳严格同心（28px - 6px = 22px），叠加主题色柔影与悬停指针微光。
 */
export function doubleBezelInnerSx(tone: 'paper' | 'tinted' = 'paper') {
  return {
    position: 'relative' as const,
    overflow: 'hidden' as const,
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    borderRadius: '22px',
    bgcolor: tone === 'tinted' ? colorMixVar('--studio-paper', 90) : 'var(--studio-paper)',
    boxShadow: `0 18px 44px -28px ${colorMixVar('--studio-primary', 32)}, var(--studio-shadow-soft)`,
    display: 'flex',
    flexDirection: 'column' as const,
    '&::before': {
      content: '""',
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      opacity: 'var(--spot-opacity, 0)',
      transition: `opacity 280ms ${HOME_EASE}`,
      background: `radial-gradient(380px circle at var(--spot-x, 50%) var(--spot-y, 50%), ${colorMixVar('--studio-primary', 11)}, transparent 68%)`,
    },
    '& > *': {
      position: 'relative',
      zIndex: 1,
    },
  }
}

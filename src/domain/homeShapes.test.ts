import { describe, expect, it } from 'vitest'
import {
  HOME_SHAPES,
  HOME_SHAPE_SEGMENTS,
  buildSvgMorphKeyframes,
  shapeCssPath,
  shapeSvgPath,
  type HomeShapeName,
} from './homeShapes'

function parseCubicSvgPath(d: string) {
  const trimmed = d.trim()
  expect(trimmed.startsWith('M ')).toBe(true)
  expect(trimmed.endsWith(' Z')).toBe(true)
  const body = trimmed.slice(2, -2)
  const parts = body.split(' C ')
  const start = parts[0].split(' ').map(Number)
  const cubics = parts.slice(1).map((seg) => seg.split(' ').map(Number))
  return { start, cubics }
}

describe('Material 3 Expressive 矢量三次贝塞尔形状几何（homeShapes）', () => {
  const names = Object.keys(HOME_SHAPES) as HomeShapeName[]

  it('包含完整的 Material 几何语汇，且每个形状输出完全一致的三次贝塞尔段数以支持平滑 CSS path 形变', () => {
    expect(names).toEqual(
      expect.arrayContaining(['circle', 'squircle', 'diamond', 'clover', 'flower', 'cookie', 'pill', 'arch']),
    )

    for (const name of names) {
      const d = shapeSvgPath(name)
      const { start, cubics } = parseCubicSvgPath(d)
      expect(start.length).toBe(2)
      expect(cubics.length).toBe(HOME_SHAPE_SEGMENTS)

      for (const value of start) {
        expect(Number.isFinite(value)).toBe(true)
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(100)
      }
      for (const nums of cubics) {
        expect(nums.length).toBe(6)
        for (const value of nums) {
          expect(Number.isFinite(value)).toBe(true)
          expect(value).toBeGreaterThanOrEqual(0)
          expect(value).toBeLessThanOrEqual(100)
        }
      }

      // 闭合一致性：最后一段终点精确回到起点
      const last = cubics[cubics.length - 1]
      expect(last[4]).toBeCloseTo(start[0], 2)
      expect(last[5]).toBeCloseTo(start[1], 2)
      expect(shapeCssPath(name)).toBe(`path("${d}")`)
    }
  })

  it('不同几何形状轮廓互不相同，且缓存输出幂等稳定', () => {
    const paths = names.map((name) => shapeSvgPath(name))
    expect(new Set(paths).size).toBe(names.length)
    expect(shapeSvgPath('arch')).toBe(shapeSvgPath('arch'))
    expect(shapeSvgPath('clover')).not.toBe(shapeSvgPath('flower'))
  })

  it('无缝形变关键帧首尾严格闭环，每拍停留后按弹簧缓动曲线过渡', () => {
    const frames = buildSvgMorphKeyframes(['clover', 'squircle', 'flower', 'circle'])
    const keys = Object.keys(frames)
    expect(keys[0]).toBe('0%')
    expect(keys[keys.length - 1]).toBe('100%')
    expect(frames['0%'].d).toBe(frames['100%'].d)
    expect(frames['0%'].d).toBe(shapeCssPath('clover'))

    // 4 段 × (起点 + 停留终点) + 100% 闭环 = 9 帧
    expect(keys.length).toBe(9)
    const springBeats = Object.values(frames).filter((frame) => Boolean(frame.animationTimingFunction))
    expect(springBeats.length).toBe(4)
    expect(() => buildSvgMorphKeyframes([])).toThrow()
  })
})

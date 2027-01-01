// Material 3 Expressive 矢量几何：
// 所有形状统一按等角参数采样，再经周期性 Catmull-Rom 转 C1 连续三次贝塞尔样条，
// 输出段数严格一致的 `M ... C ... Z` 矢量路径，使任意两个形状之间可通过 CSS `d: path(...)`
// 进行零折角、零扭转的丝滑弹簧形变。

export type HomeShapeSpec =
  | { kind: 'superellipse'; power: number; rotateDeg: number; scaleX: number; scaleY: number }
  | { kind: 'petal'; lobes: number; depth: number; sharpness: number; rotateDeg: number }
  | { kind: 'arch'; topPower: number; bottomPower: number }

export const HOME_SHAPES = {
  circle: { kind: 'superellipse', power: 2, rotateDeg: 0, scaleX: 1, scaleY: 1 },
  squircle: { kind: 'superellipse', power: 4.3, rotateDeg: 0, scaleX: 1, scaleY: 1 },
  diamond: { kind: 'superellipse', power: 3.1, rotateDeg: 45, scaleX: 1, scaleY: 1 },
  pill: { kind: 'superellipse', power: 3.8, rotateDeg: 0, scaleX: 1, scaleY: 0.72 },
  clover: { kind: 'petal', lobes: 4, depth: 0.28, sharpness: 1.45, rotateDeg: 45 },
  flower: { kind: 'petal', lobes: 8, depth: 0.155, sharpness: 1.35, rotateDeg: 22.5 },
  cookie: { kind: 'petal', lobes: 12, depth: 0.082, sharpness: 1.25, rotateDeg: 0 },
  arch: { kind: 'arch', topPower: 2, bottomPower: 5.2 },
} as const satisfies Record<string, HomeShapeSpec>

export type HomeShapeName = keyof typeof HOME_SHAPES

export const HOME_SHAPE_SEGMENTS = 48

/** Material 3 Expressive 轻回弹缓动曲线。 */
export const HOME_SPRING_EASE = 'cubic-bezier(0.34, 1.38, 0.64, 1)'

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function superellipseRadius(theta: number, power: number): number {
  const c = Math.abs(Math.cos(theta)) ** power
  const s = Math.abs(Math.sin(theta)) ** power
  return (c + s) ** (-1 / power)
}

function sampleRawPoint(spec: HomeShapeSpec, theta: number): [number, number] {
  if (spec.kind === 'superellipse') {
    const local = theta - (spec.rotateDeg * Math.PI) / 180
    const r = superellipseRadius(local, spec.power)
    return [r * Math.cos(theta) * spec.scaleX, r * Math.sin(theta) * spec.scaleY]
  }
  if (spec.kind === 'petal') {
    const local = theta - (spec.rotateDeg * Math.PI) / 180
    const valley = Math.max(0, 0.5 - 0.5 * Math.cos(spec.lobes * local))
    const r = 1 - spec.depth * valley ** spec.sharpness
    return [r * Math.cos(theta), r * Math.sin(theta)]
  }
  // 建筑拱形：上半圆穹顶（power=2）与下半圆角方底座（power=5.2）在赤道处切线连续过渡
  const blend = smoothstep(-0.08, 0.28, Math.sin(theta))
  const power = spec.topPower + (spec.bottomPower - spec.topPower) * blend
  const r = superellipseRadius(theta, power)
  return [r * Math.cos(theta), r * Math.sin(theta)]
}

function fmt(value: number): string {
  const clamped = Math.max(0, Math.min(100, value))
  return (Math.round(clamped * 100) / 100).toFixed(2)
}

const svgPathCache = new Map<string, string>()

export function shapeSvgPath(name: HomeShapeName, segments: number = HOME_SHAPE_SEGMENTS): string {
  const key = `${name}:${segments}`
  const cached = svgPathCache.get(key)
  if (cached) return cached

  const spec: HomeShapeSpec = HOME_SHAPES[name]
  const rawPoints: Array<[number, number]> = []
  let maxAxis = 0
  let maxHypot = 0
  for (let index = 0; index < segments; index += 1) {
    // 统一从 12 点钟方向顺时针等角采样，确保不同轮廓插值时对应控制点不扭转
    const theta = -Math.PI / 2 + (index / segments) * Math.PI * 2
    const pt = sampleRawPoint(spec, theta)
    rawPoints.push(pt)
    maxAxis = Math.max(maxAxis, Math.abs(pt[0]), Math.abs(pt[1]))
    maxHypot = Math.max(maxHypot, Math.hypot(pt[0], pt[1]))
  }

  // 自转形状按外接圆半径为主做等视觉面积归一，保证任意旋转角度都不会越出网格边界；
  // 正向建筑拱形按轴向包络归一，保持底座与网格基线齐平。
  const normExtent = spec.kind === 'arch' ? maxAxis : 0.25 * maxAxis + 0.75 * maxHypot
  const safeExtent = normExtent || 1
  const halfBox = 45.5
  const pts: Array<[number, number]> = rawPoints.map(([px, py]) => [
    50 + (px / safeExtent) * halfBox,
    50 + (py / safeExtent) * halfBox,
  ])

  const cubics: string[] = []
  for (let index = 0; index < segments; index += 1) {
    const p0 = pts[(index - 1 + segments) % segments]
    const p1 = pts[index]
    const p2 = pts[(index + 1) % segments]
    const p3 = pts[(index + 2) % segments]
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = p1[1] + (p2[1] - p0[1]) / 6
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = p2[1] - (p3[1] - p1[1]) / 6
    cubics.push(`C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2[0])} ${fmt(p2[1])}`)
  }

  const d = `M ${fmt(pts[0][0])} ${fmt(pts[0][1])} ${cubics.join(' ')} Z`
  svgPathCache.set(key, d)
  return d
}

export function shapeCssPath(name: HomeShapeName, segments: number = HOME_SHAPE_SEGMENTS): string {
  return `path("${shapeSvgPath(name, segments)}")`
}

export type SvgMorphKeyframe = {
  d: string
  animationTimingFunction?: string
}

function pct(value: number): string {
  return `${Math.round(value * 1000) / 1000}%`
}

/**
 * 生成无缝循环的 SVG 矢量形变关键帧：
 * 每拍先保持 holdRatio 的静止展示，再以弹簧曲线过渡到下一形态，最终闭环回到起始形态。
 */
export function buildSvgMorphKeyframes(
  sequence: readonly HomeShapeName[],
  holdRatio = 0.44,
): Record<string, SvgMorphKeyframe> {
  if (!sequence.length) throw new Error('形变序列至少需要一个形状')
  const segment = 100 / sequence.length
  const frames: Record<string, SvgMorphKeyframe> = {}
  sequence.forEach((name, index) => {
    const start = index * segment
    const holdEnd = start + segment * holdRatio
    const cssPath = shapeCssPath(name)
    frames[pct(start)] = { d: cssPath }
    frames[pct(holdEnd)] = { d: cssPath, animationTimingFunction: HOME_SPRING_EASE }
  })
  frames['100%'] = { d: shapeCssPath(sequence[0]) }
  return frames
}

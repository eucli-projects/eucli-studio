// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { formatHomeDate } from '../../domain/homeAmbience'
import { createStudioMuiTheme } from '../colorThemeStyles'
import { HomeSurface } from './HomeSurface'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function collectInjectedCssText(): string {
  return Array.from(document.head.querySelectorAll('style'))
    .map((el) => el.textContent || '')
    .join('\n')
}

describe('纯色精致 Material 动态几何主页（HomeSurface）', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) {
      void act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  function mount(visible: boolean, transparentChatBg = false) {
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))
    act(() => {
      root.render(
        <ThemeProvider theme={theme}>
          <HomeSurface visible={visible} transparentChatBg={transparentChatBg} />
        </ThemeProvider>,
      )
    })
  }

  it('隐藏态下完全不渲染（不在会话视图留下任何动画节点）', () => {
    mount(false)
    expect(host!.querySelector('[data-home-surface="1"]')).toBeNull()
  })

  it('呈现精致小巧的 6 单元 Material 几何形变构图与克制单行日期铭牌，无巨型标题且无任何工作入口', () => {
    mount(true)

    const surface = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(surface).toBeTruthy()
    expect(surface.querySelector('[data-home-stage="1"]')).toBeTruthy()

    // 6 个精巧互锁的 Material 3 动态几何模块，全部为三次贝塞尔矢量路径，无背景巨型色块
    const mosaic = surface.querySelector('[data-home-mosaic="1"]') as HTMLElement
    expect(mosaic).toBeTruthy()
    expect(mosaic.getAttribute('data-home-phase')).toBe('0')

    const tiles = Array.from(mosaic.querySelectorAll('[data-home-tile]'))
    expect(tiles.map((el) => el.getAttribute('data-home-tile'))).toEqual([
      'emblem',
      'shuttle',
      'bloom',
      'duet',
      'arch',
      'wave',
    ])

    const morphPaths = Array.from(mosaic.querySelectorAll('path[data-home-shape]')) as SVGPathElement[]
    expect(morphPaths.length).toBeGreaterThanOrEqual(9)
    for (const pathEl of morphPaths) {
      expect(pathEl.getAttribute('d')?.startsWith('M ')).toBe(true)
      expect(pathEl.closest('[aria-hidden="true"]')).toBeTruthy()
    }

    // 严禁巨型大字标题（h1 / h2），仅保留单行不换行小号日期事实铭牌
    expect(surface.querySelector('h1, h2, h3')).toBeNull()
    const dateEl = surface.querySelector('[data-home-date="1"]') as HTMLElement
    expect(dateEl).toBeTruthy()
    expect(window.getComputedStyle(dateEl).whiteSpace).toBe('nowrap')

    const date = formatHomeDate(new Date())
    expect((surface.textContent || '').replace(/\s+/g, '')).toBe(
      `${date.dateStamp}${date.weekday}`.replace(/\s+/g, ''),
    )

    // 严禁任何工作型按钮或输入框
    expect(surface.querySelectorAll('button, input, textarea, [role="button"]').length).toBe(0)
  })

  it('严格零渐变契约：DOM 行内样式、SVG 定义与注入的 CSS 样式表中均不得出现任何渐变', () => {
    mount(true)
    const surface = host!.querySelector('[data-home-surface="1"]') as HTMLElement
    expect(surface).toBeTruthy()

    expect(surface.querySelector('linearGradient, radialGradient')).toBeNull()
    expect(/gradient\s*\(/i.test(surface.innerHTML)).toBe(false)

    // 检查为 HomeSurface 注入的样式规则不含任何 linear-gradient / radial-gradient / conic-gradient
    const homeStyles = Array.from(document.head.querySelectorAll('style'))
      .map((el) => el.textContent || '')
      .filter((css) => css.includes('fw-home-') || css.includes('data-home-'))
      .join('\n')
    expect(/gradient\s*\(/i.test(homeStyles)).toBe(false)
    expect(/gradient\s*\(/i.test(collectInjectedCssText())).toBe(false)
  })

  it('点击几何构图触发纯声明式色调与姿态编排涟漪切换，指针移动仅写视差变量不重渲染', () => {
    mount(true)
    const stage = host!.querySelector('[data-home-stage="1"]') as HTMLElement
    const mosaic = host!.querySelector('[data-home-mosaic="1"]') as HTMLElement
    expect(mosaic.getAttribute('data-home-phase')).toBe('0')

    act(() => {
      mosaic.click()
    })
    expect(mosaic.getAttribute('data-home-phase')).toBe('1')

    act(() => {
      mosaic.click()
    })
    expect(mosaic.getAttribute('data-home-phase')).toBe('2')

    act(() => {
      stage.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, clientX: window.innerWidth, clientY: 0 }),
      )
    })
    expect(stage.style.getPropertyValue('--mx')).toBe('1.000')
    expect(stage.style.getPropertyValue('--my')).toBe('-1.000')
  })
})

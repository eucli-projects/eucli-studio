// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../domain/colorTheme'
import { createStudioMuiTheme } from '../colorThemeStyles'
import { SIDEBAR_TABS_VARIANT_OPTIONS } from '../../domain/sidebarTabs'
import { SidebarTabsHeader } from './SidebarTabsHeader'
import { resolveTabSx, resolveThumbSx } from './sidebarTabsSx'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const noop = () => {}

describe('侧边栏页签栏', () => {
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

  function renderHeader(element: React.ReactElement) {
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))
    act(() => {
      root.render(<ThemeProvider theme={theme}>{element}</ThemeProvider>)
    })
  }

  it('按页签表铺开，当前值落在选中态', () => {
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]}
        value="a"
        onChange={noop}
      />,
    )

    const tabs = Array.from(host!.querySelectorAll('[role="tab"]'))
    expect(tabs.map((it) => it.textContent)).toEqual(['甲', '乙'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs[1].getAttribute('aria-selected')).toBe('false')
    expect(host!.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('测试页签')
  })

  it('点另一个页签把值回传给调用方', () => {
    const seen: string[] = []
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]}
        value="a"
        onChange={(next) => seen.push(next)}
      />,
    )

    act(() => {
      ;(host!.querySelectorAll('[role="tab"]')[1] as HTMLElement).click()
    })
    expect(seen).toEqual(['b'])
  })

  it('左侧附加控件排在页签前面', () => {
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '甲' }]}
        value="a"
        onChange={noop}
        leading={<button aria-label="附加动作" />}
      />,
    )

    const leading = host!.querySelector('[aria-label="附加动作"]') as HTMLElement
    const tablist = host!.querySelector('[role="tablist"]') as HTMLElement
    expect(leading).toBeTruthy()
    expect(leading.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('左右方向键循环切换，Home 与 End 直接到两端', () => {
    const seen: string[] = []
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }, { value: 'c', label: '丙' }]}
        value="a"
        onChange={(next) => seen.push(next)}
      />,
    )

    const first = host!.querySelectorAll('[role="tab"]')[0] as HTMLElement
    act(() => {
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })

    expect(seen).toEqual(['b', 'c', 'c', 'a'])
  })

  it('只有选中的页签进入键盘焦点顺序', () => {
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]}
        value="b"
        onChange={noop}
      />,
    )

    expect(Array.from(host!.querySelectorAll('[role="tab"]')).map((it) => it.getAttribute('tabindex'))).toEqual([
      '-1',
      '0',
    ])
  })

  it.each(SIDEBAR_TABS_VARIANT_OPTIONS.map((option) => option.value))(
    '样式 %s 下仍能点、仍带选中标记',
    (variant) => {
      const seen: string[] = []
      renderHeader(
        <SidebarTabsHeader
          ariaLabel="测试页签"
          tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]}
          value="a"
          onChange={(next) => seen.push(next)}
          variant={variant}
        />,
      )

      const tabs = Array.from(host!.querySelectorAll('[role="tab"]'))
      expect(tabs).toHaveLength(2)
      expect(tabs[0].getAttribute('aria-selected')).toBe('true')
      expect(tabs[1].getAttribute('aria-selected')).toBe('false')

      act(() => {
        ;(tabs[1] as HTMLElement).click()
      })
      expect(seen).toEqual(['b'])
    },
  )

  it('全部页签样式均不把主题色令牌误写在 background 简写上，且圆点指示不被裁剪', () => {
    const paletteTokenRe = /^(primary|secondary|error|warning|info|success|text|background|action|divider)\./
    const assertNoInvalidBackgroundToken = (obj: unknown, path: string) => {
      if (!obj || typeof obj !== 'object') return
      for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
        if (key === 'background' && typeof value === 'string') {
          expect(paletteTokenRe.test(value), `${path}.${key}=${value}`).toBe(false)
        }
        if (value && typeof value === 'object') {
          assertNoInvalidBackgroundToken(value, `${path}.${key}`)
        }
      }
    }

    for (const option of SIDEBAR_TABS_VARIANT_OPTIONS) {
      assertNoInvalidBackgroundToken(resolveTabSx(option.value, true), `${option.value}.selected`)
      assertNoInvalidBackgroundToken(resolveTabSx(option.value, false), `${option.value}.idle`)
      assertNoInvalidBackgroundToken(resolveThumbSx(option.value), `${option.value}.thumb`)
    }

    const dotSelected = resolveTabSx('dot', true) as Record<string, any>
    expect(dotSelected['&::after']?.bgcolor).toBe('primary.main')
    expect(Number(dotSelected['&::after']?.bottom)).toBeGreaterThanOrEqual(0)
  })

  it('真实挂载到主题后，Emotion 编译出的样式表不含未解析主题色且各指示色真实生效', () => {
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))
    const primaryHex = String(theme.palette.primary.main).trim().toLowerCase()
    const hexMatch = primaryHex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
    const primaryCandidates = hexMatch
      ? [
          primaryHex,
          `rgb(${parseInt(hexMatch[1], 16)}, ${parseInt(hexMatch[2], 16)}, ${parseInt(hexMatch[3], 16)})`,
        ]
      : [primaryHex]
    const matchesPrimary = (css: string) => {
      const normalized = css.toLowerCase()
      return primaryCandidates.some((token) => normalized.includes(token))
    }

    const collectAllCssRules = (): string[] => {
      const rules: string[] = []
      for (const sheet of Array.from(document.styleSheets)) {
        try {
          for (const rule of Array.from(sheet.cssRules || [])) {
            rules.push(rule.cssText)
          }
        } catch {
          // 忽略跨源样式表
        }
      }
      for (const style of Array.from(document.head.querySelectorAll('style'))) {
        if (style.textContent?.trim()) rules.push(style.textContent)
      }
      return rules
    }

    const cssForElement = (el: Element | null, allRules: readonly string[]): string[] => {
      if (!el) return []
      const classes = Array.from(el.classList).filter((cls) => cls.length > 0)
      return allRules.filter((rule) => classes.some((cls) => rule.includes(`.${cls}`)))
    }

    const leakedTokenRe =
      /(?:background|border|outline|color)\s*:[^;]*(?:primary|secondary|text|background|action)\.(?:main|primary|secondary|paper)/i

    for (const option of SIDEBAR_TABS_VARIANT_OPTIONS) {
      const variant = option.value
      act(() => {
        root.render(
          <ThemeProvider theme={theme}>
            <SidebarTabsHeader
              ariaLabel="测试页签"
              tabs={[{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]}
              value="a"
              onChange={noop}
              variant={variant}
            />
          </ThemeProvider>,
        )
      })

      const allRules = collectAllCssRules()
      const leaked = allRules.filter((rule) => leakedTokenRe.test(rule))
      expect(leaked, `变体 ${variant} 泄漏了未解析的主题色令牌`).toEqual([])

      const selectedTab = host!.querySelector('[role="tab"][aria-selected="true"]')
      const selectedCss = cssForElement(selectedTab, allRules)

      if (variant === 'dot') {
        const afterRules = selectedCss.filter((rule) => rule.includes('::after'))
        expect(afterRules.length, 'dot 变体缺少 ::after 规则').toBeGreaterThan(0)
        expect(
          afterRules.some((rule) => /background-color\s*:/.test(rule) && matchesPrimary(rule)),
          `dot 变体 ::after 未解析为主题主色：${afterRules.join('\n')}`,
        ).toBe(true)
        expect(afterRules.some((rule) => /bottom\s*:\s*-1px/.test(rule))).toBe(false)
      }

      if (variant === 'rail' || variant === 'fill') {
        const beforeRules = selectedCss.filter((rule) => rule.includes('::before'))
        expect(beforeRules.length, `${variant} 变体缺少 ::before 规则`).toBeGreaterThan(0)
        expect(
          beforeRules.some((rule) => /background-color\s*:/.test(rule) && matchesPrimary(rule)),
          `${variant} 变体 ::before 未解析为主题主色：${beforeRules.join('\n')}`,
        ).toBe(true)
      }

      if (variant === 'pill' || variant === 'underline') {
        const thumb = host!.querySelector('[role="tablist"] [aria-hidden="true"]')
        expect(thumb, `${variant} 变体缺少滑块元素`).toBeTruthy()
        const thumbCss = cssForElement(thumb, allRules)
        expect(
          thumbCss.some((rule) => /background-color\s*:/.test(rule) && matchesPrimary(rule)),
          `${variant} 变体滑块未解析为主题主色：${thumbCss.join('\n')}`,
        ).toBe(true)
      }

      if (variant === 'soft') {
        expect(
          selectedCss.some((rule) => /background-color\s*:\s*color-mix\(/i.test(rule)),
          `soft 变体选中态未编译出非透明底色：${selectedCss.join('\n')}`,
        ).toBe(true)
      }
    }
  })
})

// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS_NAVIGATION_VALUES } from '../../domain/settingsNavigation'
import { SETTINGS_NAVIGATION_ITEMS, SETTINGS_NAV_ITEM_MIN_HEIGHT } from './settingsNavigation'
import { SETTINGS_NAVIGATION_ICONS } from './settingsNavigationIcons'
import { SettingsPageLayout } from './SettingsPageLayout'
import { SettingsSurface } from './SettingsSurfaces'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('SettingsPageLayout 左侧导航栏', () => {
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

  it('为所有设置分类登记了专属图标，并取消独立拖拽模式开关', () => {
    expect(Object.keys(SETTINGS_NAVIGATION_ICONS).sort()).toEqual([...SETTINGS_NAVIGATION_VALUES].sort())

    const onChange = vi.fn()
    const onNavOrderChange = vi.fn()

    act(() => {
      root.render(
        <SettingsPageLayout
          topbarHeight={40}
          value="hotkeys"
          onChange={onChange}
          navOrder={undefined}
          onNavOrderChange={onNavOrderChange}
          panels={SETTINGS_NAVIGATION_ITEMS.map((item) => ({ value: item.value, content: <div>{item.label}</div> }))}
        />,
      )
    })

    // 不再存在「进入拖拽排序」模式按钮或独立拖拽手柄
    expect(host!.querySelector('button[aria-label*="进入拖拽排序"]')).toBeNull()
    expect(host!.querySelector('button[aria-label*="拖拽排序"]')).toBeNull()

    // 条目最小高度按原 31px 扩展至 1.2 倍以上（38px）
    expect(SETTINGS_NAV_ITEM_MIN_HEIGHT).toBeGreaterThanOrEqual(37)

    // 每个条目均自带左侧图标且默认处于可直接拖拽状态（aria-roledescription="sortable"）
    for (const item of SETTINGS_NAVIGATION_ITEMS) {
      const btn = host!.querySelector(`button[data-settings-nav-item="${item.value}"]`) as HTMLButtonElement | null
      expect(btn, `缺少导航按钮 ${item.value}`).not.toBeNull()
      expect(btn!.getAttribute('aria-roledescription')).toBe('sortable')
      expect(btn!.getAttribute('aria-disabled')).toBe('false')

      const icon = btn!.querySelector(`[data-settings-nav-icon="${item.value}"]`)
      expect(icon, `缺少左侧图标 ${item.value}`).not.toBeNull()
      expect(btn!.firstElementChild).toBe(icon)
    }

    // 正常点击仍可直接切换分区
    const appearanceBtn = host!.querySelector('button[data-settings-nav-item="appearance"]') as HTMLButtonElement
    act(() => appearanceBtn.click())
    expect(onChange).toHaveBeenCalledWith('appearance')
  })

  it('右侧外框统一承担圆角与外阴影，内部 SettingsSurface 退化为无阴影承托（独立场景不受影响）', () => {
    act(() => {
      root.render(
        <>
          <SettingsPageLayout
            topbarHeight={40}
            value="tools"
            onChange={() => {}}
            navOrder={undefined}
            onNavOrderChange={() => {}}
            panels={[{ value: 'tools', content: <SettingsSurface>面板内容</SettingsSurface> }]}
          />
          <SettingsSurface>独立弹窗卡片</SettingsSurface>
        </>,
      )
    })

    const shell = host!.querySelector('[data-settings-content-shell="1"]') as HTMLElement | null
    expect(shell).not.toBeNull()
    const hostedSurface = shell!.querySelector('[data-settings-surface-hosted="1"]') as HTMLElement | null
    expect(hostedSurface).not.toBeNull()
    expect(hostedSurface!.textContent).toContain('面板内容')

    const standaloneSurface = host!.querySelector('[data-settings-surface-hosted="0"]') as HTMLElement | null
    expect(standaloneSurface).not.toBeNull()
    expect(standaloneSurface!.textContent).toContain('独立弹窗卡片')
  })
})

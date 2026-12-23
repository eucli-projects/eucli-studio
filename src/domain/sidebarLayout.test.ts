import { describe, expect, it } from 'vitest'
import {
  SIDEBAR_LAYOUT_SETTING_KEY,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  applySidebarPanelSide,
  applySidebarTabsVariant,
  applySidebarWidth,
  migrateSidebarLayout,
  normalizeSidebarLayout,
  panelsOnSidebarSide,
  resolveSidebarLayout,
} from './sidebarLayout'

describe('侧边栏槽位布局与旧版迁移', () => {
  it('缺失或非法数据回落到默认：左右双槽位默认宽度，工作桌面与收藏夹均默认靠左', () => {
    const expected = {
      left: { width: SIDEBAR_WIDTH_DEFAULT, tabsVariant: 'soft' },
      right: { width: SIDEBAR_WIDTH_DEFAULT, tabsVariant: 'soft' },
      panels: { desk: 'left', favorites: 'left' },
    }
    expect(normalizeSidebarLayout(null)).toEqual(expected)
    expect(normalizeSidebarLayout({ side: 'middle', width: 'abc' })).toEqual(expected)
  })

  it('宽度夹在上下限之间并取整', () => {
    expect(normalizeSidebarLayout({ left: { width: 10 } }).left.width).toBe(SIDEBAR_WIDTH_MIN)
    expect(normalizeSidebarLayout({ right: { width: 9999 } }).right.width).toBe(SIDEBAR_WIDTH_MAX)
    expect(normalizeSidebarLayout({ left: { width: 260.6 } }).left).toEqual({
      width: 261,
      tabsVariant: 'soft',
    })
  })

  it('旧版已发布双栏 { a, b } 平滑迁移：按各自所在左右侧原样继承宽度与页签样式，模块默认放 left', () => {
    const settings = {
      [SIDEBAR_LAYOUT_SETTING_KEY]: {
        a: { side: 'left', width: 290, tabsVariant: 'pill' },
        b: { side: 'right', width: 320, tabsVariant: 'dot' },
      },
    }
    expect(resolveSidebarLayout(settings)).toEqual({
      left: { width: 290, tabsVariant: 'pill' },
      right: { width: 320, tabsVariant: 'dot' },
      panels: { desk: 'left', favorites: 'left' },
    })
  })

  it('旧版已发布双栏 { a, b } 曾左右对调时，迁移同样按实际所在侧继承', () => {
    const settings = {
      [SIDEBAR_LAYOUT_SETTING_KEY]: {
        a: { side: 'right', width: 290, tabsVariant: 'pill' },
        b: { side: 'left', width: 320, tabsVariant: 'dot' },
      },
    }
    expect(resolveSidebarLayout(settings)).toEqual({
      left: { width: 320, tabsVariant: 'dot' },
      right: { width: 290, tabsVariant: 'pill' },
      panels: { desk: 'left', favorites: 'left' },
    })
  })

  it('新版槽位结构原样保留用户的左右模块分配，不会被重置回默认', () => {
    const settings = {
      [SIDEBAR_LAYOUT_SETTING_KEY]: {
        left: { width: 300, tabsVariant: 'soft' },
        right: { width: 280, tabsVariant: 'pill' },
        panels: { desk: 'right', favorites: 'left' },
      },
    }
    const layout = resolveSidebarLayout(settings)
    expect(layout.panels).toEqual({ desk: 'right', favorites: 'left' })
    expect(panelsOnSidebarSide(layout, 'left')).toEqual(['favorites'])
    expect(panelsOnSidebarSide(layout, 'right')).toEqual(['desk'])
  })

  it('可自由分配任一模块到左或右侧，空槽位返回空列表', () => {
    const base = normalizeSidebarLayout(null)
    expect(panelsOnSidebarSide(base, 'left')).toEqual(['desk', 'favorites'])
    expect(panelsOnSidebarSide(base, 'right')).toEqual([])

    const split = applySidebarPanelSide(base, 'favorites', 'right')
    expect(panelsOnSidebarSide(split, 'left')).toEqual(['desk'])
    expect(panelsOnSidebarSide(split, 'right')).toEqual(['favorites'])

    const bothRight = applySidebarPanelSide(split, 'desk', 'right')
    expect(panelsOnSidebarSide(bothRight, 'left')).toEqual([])
    expect(panelsOnSidebarSide(bothRight, 'right')).toEqual(['desk', 'favorites'])
  })

  it('顶部样式与宽度按左右槽位独立保存，互不影响', () => {
    const base = normalizeSidebarLayout(null)
    const widened = applySidebarWidth(base, 'right', 420)
    expect(widened.right.width).toBe(420)
    expect(widened.left.width).toBe(SIDEBAR_WIDTH_DEFAULT)

    const styled = applySidebarTabsVariant(widened, 'left', 'pill')
    expect(styled.left.tabsVariant).toBe('pill')
    expect(styled.right.tabsVariant).toBe('soft')
    expect(applySidebarTabsVariant(styled, 'right', 'nope').right.tabsVariant).toBe('soft')
  })

  it('更早期的 uiMode 迁移到新键并删除旧键', () => {
    const settings: any = {
      uiMode: {
        role: { sidebarSide: 'right', sidebarWidth: 340 },
        workspace: { sidebarSide: 'left', sidebarWidth: 280 },
      },
    }
    const layout = migrateSidebarLayout(settings)
    expect(layout.left.width).toBe(340)
    expect(layout.panels).toEqual({ desk: 'left', favorites: 'left' })
    expect(settings[SIDEBAR_LAYOUT_SETTING_KEY]).toEqual(layout)
    expect('uiMode' in settings).toBe(false)
  })

  it('migrateSidebarLayout 会把旧双栏 { a, b } 原地改写为新版槽位结构，后续重启不再重复迁移', () => {
    const settings: any = {
      [SIDEBAR_LAYOUT_SETTING_KEY]: {
        a: { side: 'left', width: 300, tabsVariant: 'pill' },
        b: { side: 'right', width: 260, tabsVariant: 'dot' },
      },
      uiMode: { role: { sidebarSide: 'right', sidebarWidth: 500 } },
    }
    const migrated = migrateSidebarLayout(settings)
    expect(migrated).toEqual({
      left: { width: 300, tabsVariant: 'pill' },
      right: { width: 260, tabsVariant: 'dot' },
      panels: { desk: 'left', favorites: 'left' },
    })
    expect('uiMode' in settings).toBe(false)

    // 迁移后用户再把工作桌面放回右侧，下一次启动保持右侧不被覆写。
    settings[SIDEBAR_LAYOUT_SETTING_KEY] = applySidebarPanelSide(migrated, 'desk', 'right')
    const afterRestart = migrateSidebarLayout(settings)
    expect(afterRestart.panels.desk).toBe('right')
  })
})

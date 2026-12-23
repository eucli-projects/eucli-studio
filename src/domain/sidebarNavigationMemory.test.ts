import { beforeEach, describe, expect, it } from 'vitest'
import {
  getSidebarNavigationMemory,
  getSidebarSlotTab,
  resetSidebarNavigationMemory,
  setSidebarSlotTab,
} from './sidebarNavigationMemory'

describe('侧边栏槽位页签记忆', () => {
  beforeEach(() => {
    resetSidebarNavigationMemory()
  })

  it('左右槽位各自独立记住当前选中的页签', () => {
    setSidebarSlotTab('left', 'favorites')
    setSidebarSlotTab('right', 'desk')

    expect(getSidebarSlotTab('left', ['desk', 'favorites'])).toBe('favorites')
    expect(getSidebarSlotTab('right', ['desk', 'favorites'])).toBe('desk')
  })

  it('已记住的页签不在该侧可用列表时自动回落到首个可用模块，空槽位返回 null', () => {
    setSidebarSlotTab('left', 'favorites')
    expect(getSidebarSlotTab('left', ['desk'])).toBe('desk')
    expect(getSidebarSlotTab('right', [])).toBeNull()
  })

  it('重置后恢复默认页签', () => {
    setSidebarSlotTab('left', 'favorites')
    resetSidebarNavigationMemory()
    expect(getSidebarNavigationMemory()).toEqual({
      slotTab: { left: 'desk', right: 'desk' },
    })
  })
})

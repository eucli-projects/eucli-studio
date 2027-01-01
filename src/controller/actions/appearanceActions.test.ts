import { describe, expect, it, vi } from 'vitest'
import { createAppearanceActions } from './appearanceActions'

function setup(settings: Record<string, any> = {}) {
  const state: any = { data: { settings }, draft: {} }
  const emit = vi.fn()
  const saveMeta = vi.fn(async () => {})
  const actions = createAppearanceActions({
    state,
    emit,
    saveMeta,
    currentRenderSafetyPolicy: () => 'original',
  })
  return { state, emit, saveMeta, actions }
}

describe('外观通知地址', () => {
  it('外观设置变化走 settings 地址，不触发全局广播', () => {
    const state: any = { data: { settings: {} }, draft: {} }
    const emit = vi.fn()
    const emitScope = vi.fn()
    const actions = createAppearanceActions({
      state,
      emit,
      emitScope,
      saveMeta: vi.fn(async () => {}),
      currentRenderSafetyPolicy: () => 'original',
    })

    actions.setChatFontSize(18, false)
    actions.setSidebarWidth('left', 320)

    expect(emitScope.mock.calls.map((call) => call[0])).toEqual(['settings', 'settings'])
    expect(emit).not.toHaveBeenCalled()
  })
})

describe('消息屏外跳过开关', () => {
  it('切换后立即更新设置并持久化', () => {
    const { state, emit, saveMeta, actions } = setup()

    actions.setMessageOffscreenSkipEnabled(false)
    expect(state.data.settings.messageOffscreenSkipEnabled).toBe(false)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(saveMeta).toHaveBeenCalledTimes(1)

    actions.setMessageOffscreenSkipEnabled(true)
    expect(state.data.settings.messageOffscreenSkipEnabled).toBe(true)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(saveMeta).toHaveBeenCalledTimes(2)
  })
})

describe('模型按钮显示供应商开关', () => {
  it('切换后立即更新设置并持久化', () => {
    const { state, emit, saveMeta, actions } = setup()

    actions.setComposerModelShowProvider(true)
    expect(state.data.settings.composerModelShowProvider).toBe(true)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(saveMeta).toHaveBeenCalledTimes(1)

    actions.setComposerModelShowProvider(false)
    expect(state.data.settings.composerModelShowProvider).toBe(false)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(saveMeta).toHaveBeenCalledTimes(2)
  })
})

describe('侧边栏槽位布局动作', () => {
  it('自由分配模块到左侧或右侧并落盘', () => {
    const { state, saveMeta, actions } = setup()

    actions.setSidebarPanelSide('favorites', 'right')

    expect(state.data.settings.sidebarLayout).toEqual({
      left: { width: 260, tabsVariant: 'soft' },
      right: { width: 260, tabsVariant: 'soft' },
      panels: { desk: 'left', favorites: 'right' },
    })
    expect(saveMeta).toHaveBeenCalledTimes(1)
  })

  it('宽度按左右槽位分别保存', () => {
    const { state, actions } = setup()

    actions.setSidebarWidth('right', 380)

    expect(state.data.settings.sidebarLayout.right.width).toBe(380)
    expect(state.data.settings.sidebarLayout.left.width).toBe(260)
  })

  it('两侧的顶部样式各存一份', () => {
    const { state, actions } = setup()

    actions.setSidebarTabsVariant('left', 'pill')
    actions.setSidebarTabsVariant('right', 'dot')

    expect(state.data.settings.sidebarLayout.left.tabsVariant).toBe('pill')
    expect(state.data.settings.sidebarLayout.right.tabsVariant).toBe('dot')
  })
})

describe('输入区按钮布局动作', () => {
  it('勾选迁移会落盘并按区域重新排列', () => {
    const { state, saveMeta, actions } = setup()

    actions.setComposerToolOnToolbar('image-picker', false)
    const layout = state.data.settings.composerToolsLayout
    expect(layout.inline).not.toContain('image-picker')
    expect(layout.menu).toContain('image-picker')
    expect(saveMeta).toHaveBeenCalledTimes(1)

    actions.setComposerToolOnToolbar('image-picker', true)
    expect(state.data.settings.composerToolsLayout.inline).toContain('image-picker')
    expect(saveMeta).toHaveBeenCalledTimes(2)
  })

  it('区域内拖拽换位会落盘', () => {
    const { state, saveMeta, actions } = setup()

    actions.moveComposerToolWithinArea('stream-toggle', 'image-picker')

    const inline = state.data.settings.composerToolsLayout.inline
    expect(inline[0]).toBe('stream-toggle')
    expect(inline[1]).toBe('image-picker')
    expect(saveMeta).toHaveBeenCalledTimes(1)
  })

  it('跨区域拖拽不改动布局', () => {
    const { state, actions } = setup()
    actions.setComposerToolOnToolbar('clean-reasoning', false)
    const before = JSON.parse(JSON.stringify(state.data.settings.composerToolsLayout))

    actions.moveComposerToolWithinArea('image-picker', 'clean-reasoning')

    expect(state.data.settings.composerToolsLayout).toEqual(before)
  })
})

describe('条目悬停图标开关', () => {
  it('工作桌面与收藏夹各存一份', () => {
    const { state, saveMeta, actions } = setup()
    const settings = state.data.settings as any

    actions.setFavoriteHoverRoleIcon(false)
    expect(settings.favoriteHoverShowsRoleIcon).toBe(false)
    expect(settings.deskHoverShowsRoleIcon).toBeUndefined()

    actions.setDeskHoverRoleIcon(false)
    expect(settings.deskHoverShowsRoleIcon).toBe(false)
    expect(saveMeta).toHaveBeenCalledTimes(2)
  })

  it('再次打开时写成明确的开', () => {
    const { state, actions } = setup({ favoriteHoverShowsRoleIcon: false })

    actions.setFavoriteHoverRoleIcon(true)

    expect(state.data.settings.favoriteHoverShowsRoleIcon).toBe(true)
  })
})

describe('快捷键动作', () => {
  it('写入角色与工作区快捷键并持久化', () => {
    const { state, saveMeta, emit, actions } = setup()

    const r1 = actions.setHotkeyBinding('openRolesModal', 'alt+r')
    const r2 = actions.setHotkeyBinding('openWorkspacesModal', 'alt+w')

    expect(r1).toMatchObject({ ok: true, hotkey: 'Alt+R' })
    expect(r2).toMatchObject({ ok: true, hotkey: 'Alt+W' })
    expect(state.data.settings.hotkeys).toEqual({
      openRolesModal: 'Alt+R',
      openWorkspacesModal: 'Alt+W',
      toggleBranchTreeModal: '',
    })
    expect(saveMeta).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it('冲突时拒绝写入并提示占用来源', () => {
    const state: any = { data: { settings: { hotkeys: { openRolesModal: 'Alt+R' } } }, draft: {} }
    const emit = vi.fn()
    const saveMeta = vi.fn(async () => {})
    const showToast = vi.fn()
    const actions = createAppearanceActions({
      state,
      emit,
      saveMeta,
      showToast,
      currentRenderSafetyPolicy: () => 'original',
    })

    const res = actions.setHotkeyBinding('openWorkspacesModal', 'alt+r')
    expect(res).toEqual({ ok: false, hotkey: 'Alt+R', conflictActionId: 'openRolesModal' })
    expect(state.data.settings.hotkeys.openWorkspacesModal).toBeUndefined()
    expect(saveMeta).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('打开角色模态窗'), { kind: 'error' })
  })

  it('设置与清空分支树快捷键时同步更新旧字段并兼容旧入口', () => {
    const { state, actions } = setup({ branchTree: { modalHotkey: 'Ctrl+B' } })

    actions.setHotkeyBinding('toggleBranchTreeModal', 'alt+t')
    expect(state.data.settings.hotkeys.toggleBranchTreeModal).toBe('Alt+T')
    expect(state.data.settings.branchTree.modalHotkey).toBe('Alt+T')

    actions.setBranchTreeModalHotkey('')
    expect(state.data.settings.hotkeys.toggleBranchTreeModal).toBe('')
    expect(state.data.settings.branchTree.modalHotkey).toBe('')
  })
})

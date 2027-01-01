// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppearanceActions } from '../../controller/actions/appearanceActions'
import { createUiCore } from '../uiCore'
import { HotkeysSettingsPanel } from './HotkeysSettingsPanel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function createHarness(initialSettings: Record<string, any> = {}) {
  const uiCore = createUiCore()
  const state: any = {
    loading: false,
    data: { settings: initialSettings },
    draft: {},
  }
  const showToast = vi.fn()
  const saveMeta = vi.fn(async () => {})
  const actions = createAppearanceActions({
    state,
    emit: () => uiCore.emitScope('settings'),
    emitScope: uiCore.emitScope,
    saveMeta,
    showToast,
    currentRenderSafetyPolicy: () => 'original',
  })

  const controller = {
    getState: () => state,
    actions,
    capabilities: { ui: { showToast } },
  }

  return { state, controller, showToast, saveMeta }
}

describe('HotkeysSettingsPanel', () => {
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

  it('展示角色、工作区与分支树三项并兼容旧版 branchTree.modalHotkey 展示', () => {
    const { state, controller } = createHarness({
      branchTree: { modalHotkey: 'Ctrl+B' },
    })

    act(() => {
      root.render(<HotkeysSettingsPanel controller={controller} loading={false} data={state.data} active />)
    })

    const rolesRow = host!.querySelector('[data-hotkey-action="openRolesModal"]')!
    const wsRow = host!.querySelector('[data-hotkey-action="openWorkspacesModal"]')!
    const treeRow = host!.querySelector('[data-hotkey-action="toggleBranchTreeModal"]')!

    expect(rolesRow.textContent).toContain('打开角色模态窗')
    expect(rolesRow.textContent).toContain('未设置')
    expect(wsRow.textContent).toContain('打开工作区模态窗')
    expect(wsRow.textContent).toContain('未设置')
    expect(treeRow.textContent).toContain('打开分支树模态窗')
    expect(treeRow.textContent).toContain('Ctrl+B')
  })

  it('支持录制组合键、拒绝无主修饰键、拒绝重复冲突键，并支持 Esc 取消与清除', () => {
    const { state, controller, showToast } = createHarness()

    const rerender = (active = true) => {
      act(() => {
        root.render(<HotkeysSettingsPanel controller={controller} loading={false} data={state.data} active={active} />)
      })
    }

    rerender(true)

    const recordRolesBtn = host!.querySelector('button[aria-label="录制打开角色模态窗快捷键"]') as HTMLButtonElement
    act(() => recordRolesBtn.click())

    // 裸键无修饰键 -> 拒绝并保持录制态
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }))
    })
    expect(state.data.settings.hotkeys).toBeUndefined()
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Ctrl / Alt / Meta'), { kind: 'error' })

    // Alt+R -> 成功绑定
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', altKey: true, bubbles: true, cancelable: true }))
    })
    rerender(true)
    expect(state.data.settings.hotkeys.openRolesModal).toBe('Alt+R')
    expect(host!.querySelector('[data-hotkey-action="openRolesModal"]')!.textContent).toContain('Alt+R')

    // 给工作区绑定相同的 Alt+R -> 冲突提示并拒绝
    const recordWsBtn = host!.querySelector('button[aria-label="录制打开工作区模态窗快捷键"]') as HTMLButtonElement
    act(() => recordWsBtn.click())
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', altKey: true, bubbles: true, cancelable: true }))
    })
    rerender(true)
    expect(state.data.settings.hotkeys.openWorkspacesModal).toBe('')
    expect(host!.querySelector('[data-hotkey-action="openWorkspacesModal"]')!.textContent).toContain('已被「打开角色模态窗」占用')

    // Esc 取消录制
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    rerender(true)
    expect(host!.querySelector('button[aria-label="录制打开工作区模态窗快捷键"]')).not.toBeNull()

    // 点击清除角色快捷键
    const clearRolesBtn = host!.querySelector('button[aria-label="清除打开角色模态窗快捷键"]') as HTMLButtonElement
    act(() => clearRolesBtn.click())
    rerender(true)
    expect(state.data.settings.hotkeys.openRolesModal).toBe('')
  })

  it('切离分类（active=false）时立即停止录制并释放全局键盘监听', () => {
    const { state, controller } = createHarness()

    act(() => {
      root.render(<HotkeysSettingsPanel controller={controller} loading={false} data={state.data} active />)
    })

    const recordRolesBtn = host!.querySelector('button[aria-label="录制打开角色模态窗快捷键"]') as HTMLButtonElement
    act(() => recordRolesBtn.click())

    // 切离分类
    act(() => {
      root.render(<HotkeysSettingsPanel controller={controller} loading={false} data={state.data} active={false} />)
    })

    // 此时按键不应被劫持或写入快捷键
    const ev = new KeyboardEvent('keydown', { key: 'r', altKey: true, bubbles: true, cancelable: true })
    act(() => {
      window.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(false)
    expect(state.data.settings.hotkeys).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import {
  HOTKEY_ACTION_DEFINITIONS,
  HOTKEY_ACTION_IDS,
  applyHotkeyBinding,
  createDefaultHotkeyBindings,
  findHotkeyConflict,
  hasMainHotkeyModifier,
  hotkeyActionDefinition,
  hotkeyFromKeyEvent,
  isHotkeyActionId,
  matchHotkeyAction,
  normalizeHotkeyBindings,
  normalizeHotkeyString,
  resolveHotkeyBindings,
} from './hotkeys'

describe('normalizeHotkeyString & hotkeyFromKeyEvent', () => {
  it('规范化修饰键顺序并把单字符键转为大写', () => {
    expect(normalizeHotkeyString('shift + ctrl + r')).toBe('Ctrl+Shift+R')
    expect(normalizeHotkeyString('cmd + alt + k')).toBe('Alt+Meta+K')
    expect(normalizeHotkeyString('  f2  ')).toBe('f2')
    expect(normalizeHotkeyString('')).toBe('')
    expect(normalizeHotkeyString('Ctrl+Alt')).toBe('')
  })

  it('从键盘事件提取标准快捷键并忽略纯修饰键', () => {
    expect(hotkeyFromKeyEvent({ key: 'Control', ctrlKey: true })).toBe('')
    expect(hotkeyFromKeyEvent({ key: 'Alt', altKey: true })).toBe('')
    expect(hotkeyFromKeyEvent({ key: 'r', altKey: true })).toBe('Alt+R')
    expect(hotkeyFromKeyEvent({ key: ' ', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+Space')
    expect(hotkeyFromKeyEvent({ key: 'ArrowUp', altKey: true })).toBe('Alt+ArrowUp')
  })

  it('判定主修饰键（Ctrl / Alt / Meta）', () => {
    expect(hasMainHotkeyModifier({ key: 'r', altKey: true })).toBe(true)
    expect(hasMainHotkeyModifier({ key: 'r', ctrlKey: true })).toBe(true)
    expect(hasMainHotkeyModifier({ key: 'r', metaKey: true })).toBe(true)
    expect(hasMainHotkeyModifier({ key: 'r', shiftKey: true })).toBe(false)
    expect(hasMainHotkeyModifier({ key: 'r' })).toBe(false)
  })
})

describe('normalizeHotkeyBindings & 旧版兼容', () => {
  it('默认全部为空字符串且无硬编码默认热键', () => {
    expect(normalizeHotkeyBindings(undefined)).toEqual(createDefaultHotkeyBindings())
    expect(resolveHotkeyBindings({})).toEqual({
      openRolesModal: '',
      openWorkspacesModal: '',
      toggleBranchTreeModal: '',
    })
  })

  it('旧版 branchTree.modalHotkey 在未配置新版 hotkeys 时自动迁移生效', () => {
    const resolved = resolveHotkeyBindings({
      branchTree: { modalHotkey: ' ctrl + b ' },
    })
    expect(resolved).toEqual({
      openRolesModal: '',
      openWorkspacesModal: '',
      toggleBranchTreeModal: 'Ctrl+B',
    })
  })

  it('新版显式清空 toggleBranchTreeModal 为空字符串时不再复活旧值', () => {
    const resolved = resolveHotkeyBindings({
      branchTree: { modalHotkey: 'Ctrl+B' },
      hotkeys: { toggleBranchTreeModal: '' },
    })
    expect(resolved.toggleBranchTreeModal).toBe('')
  })

  it('新版覆盖 toggleBranchTreeModal 时优先采用新版值', () => {
    const resolved = resolveHotkeyBindings({
      branchTree: { modalHotkey: 'Ctrl+B' },
      hotkeys: { openRolesModal: 'alt+r', toggleBranchTreeModal: 'alt+t' },
    })
    expect(resolved).toEqual({
      openRolesModal: 'Alt+R',
      openWorkspacesModal: '',
      toggleBranchTreeModal: 'Alt+T',
    })
  })
})

describe('冲突检测与动作匹配', () => {
  it('拒绝把已被其他动作占用的快捷键重复绑定', () => {
    const base = normalizeHotkeyBindings({
      openRolesModal: 'Alt+R',
      openWorkspacesModal: 'Alt+W',
    })

    expect(findHotkeyConflict(base, 'openWorkspacesModal', 'alt+r')).toBe('openRolesModal')
    expect(findHotkeyConflict(base, 'openRolesModal', 'alt+r')).toBeNull()
    expect(findHotkeyConflict(base, 'openWorkspacesModal', '')).toBeNull()

    const rejected = applyHotkeyBinding(base, 'toggleBranchTreeModal', 'alt+w')
    expect(rejected).toEqual({
      ok: false,
      hotkey: 'Alt+W',
      conflictActionId: 'openWorkspacesModal',
    })
  })

  it('允许绑定无冲突键或清空当前动作', () => {
    const base = normalizeHotkeyBindings({ openRolesModal: 'Alt+R' })

    const bound = applyHotkeyBinding(base, 'openWorkspacesModal', 'alt+w')
    expect(bound).toEqual({
      ok: true,
      hotkey: 'Alt+W',
      bindings: {
        openRolesModal: 'Alt+R',
        openWorkspacesModal: 'Alt+W',
        toggleBranchTreeModal: '',
      },
    })

    const cleared = applyHotkeyBinding(bound.ok ? bound.bindings : base, 'openRolesModal', '')
    expect(cleared).toEqual({
      ok: true,
      hotkey: '',
      bindings: {
        openRolesModal: '',
        openWorkspacesModal: 'Alt+W',
        toggleBranchTreeModal: '',
      },
    })
  })

  it('按规范化快捷键精确匹配已注册动作', () => {
    const bindings = normalizeHotkeyBindings({
      openRolesModal: 'Alt+R',
      openWorkspacesModal: 'Alt+W',
      toggleBranchTreeModal: 'Ctrl+Shift+B',
    })

    expect(matchHotkeyAction(bindings, 'alt+r')).toBe('openRolesModal')
    expect(matchHotkeyAction(bindings, 'Alt+W')).toBe('openWorkspacesModal')
    expect(matchHotkeyAction(bindings, 'shift+ctrl+b')).toBe('toggleBranchTreeModal')
    expect(matchHotkeyAction(bindings, 'Alt+Q')).toBeNull()
    expect(matchHotkeyAction(bindings, '')).toBeNull()
  })

  it('动作注册表覆盖所有动作 id 且具备名称与说明', () => {
    expect(HOTKEY_ACTION_DEFINITIONS.map((d) => d.id)).toEqual([...HOTKEY_ACTION_IDS])
    for (const id of HOTKEY_ACTION_IDS) {
      expect(isHotkeyActionId(id)).toBe(true)
      const def = hotkeyActionDefinition(id)
      expect(def.label.length).toBeGreaterThan(0)
      expect(def.description.length).toBeGreaterThan(0)
    }
    expect(isHotkeyActionId('unknown')).toBe(false)
  })
})

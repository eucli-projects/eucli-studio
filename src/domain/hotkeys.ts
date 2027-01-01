// 客户端快捷键单一事实源：
// - 统一登记全部可绑定全局动作（id / 分组 / 名称 / 说明），未来新增快捷键只需在此追加，
//   动作调度映射表按同一份联合类型约束，漏接会直接编译失败。
// - 统一处理按键字符串规范化、冲突检测、动作匹配与旧版 `branchTree.modalHotkey` 读旧兼容。

export const HOTKEYS_SETTING_KEY = 'hotkeys'

export const HOTKEY_MAX_LENGTH = 80

export const HOTKEY_ACTION_IDS = [
  'openRolesModal',
  'openWorkspacesModal',
  'toggleBranchTreeModal',
] as const

export type HotkeyActionId = (typeof HOTKEY_ACTION_IDS)[number]

export type HotkeyActionGroup = 'navigation' | 'session'

export type HotkeyActionDefinition = {
  id: HotkeyActionId
  group: HotkeyActionGroup
  label: string
  description: string
}

export const HOTKEY_GROUP_ORDER: readonly HotkeyActionGroup[] = ['navigation', 'session']

export const HOTKEY_GROUP_LABELS: Record<HotkeyActionGroup, string> = {
  navigation: '顶部栏与浏览',
  session: '会话视图',
}

export const HOTKEY_ACTION_DEFINITIONS: readonly HotkeyActionDefinition[] = [
  {
    id: 'openRolesModal',
    group: 'navigation',
    label: '打开角色模态窗',
    description: '打开或收起顶部栏「角色」浏览模态窗',
  },
  {
    id: 'openWorkspacesModal',
    group: 'navigation',
    label: '打开工作区模态窗',
    description: '打开或收起顶部栏「工作区」浏览模态窗',
  },
  {
    id: 'toggleBranchTreeModal',
    group: 'session',
    label: '打开分支树模态窗',
    description: '以悬浮模态窗打开或关闭当前会话的分支树',
  },
]

export type HotkeyBindings = Record<HotkeyActionId, string>

export type HotkeyKeyEventLike = {
  key?: unknown
  ctrlKey?: unknown
  altKey?: unknown
  shiftKey?: unknown
  metaKey?: unknown
}

export type ApplyHotkeyBindingResult =
  | { ok: true; hotkey: string; bindings: HotkeyBindings }
  | { ok: false; hotkey: string; conflictActionId: HotkeyActionId }

const HOTKEY_ACTION_ID_SET: ReadonlySet<string> = new Set(HOTKEY_ACTION_IDS)

const HOTKEY_ACTION_DEFINITION_BY_ID: Record<HotkeyActionId, HotkeyActionDefinition> = Object.fromEntries(
  HOTKEY_ACTION_DEFINITIONS.map((def) => [def.id, def]),
) as Record<HotkeyActionId, HotkeyActionDefinition>

export function isHotkeyActionId(value: unknown): value is HotkeyActionId {
  return typeof value === 'string' && HOTKEY_ACTION_ID_SET.has(value)
}

export function hotkeyActionDefinition(id: HotkeyActionId): HotkeyActionDefinition {
  return HOTKEY_ACTION_DEFINITION_BY_ID[id]
}

export function createDefaultHotkeyBindings(): HotkeyBindings {
  return {
    openRolesModal: '',
    openWorkspacesModal: '',
    toggleBranchTreeModal: '',
  }
}

export function normalizeHotkeyString(raw: unknown): string {
  const s0 = typeof raw === 'string' ? raw : String(raw ?? '')
  const s = s0.trim().slice(0, HOTKEY_MAX_LENGTH)
  if (!s) return ''
  const parts = s
    .split('+')
    .map((x) => String(x || '').trim())
    .filter((x) => !!x)

  const modSet = new Set<string>()
  let key = ''
  for (const p0 of parts) {
    const p = p0.toLowerCase()
    if (p === 'ctrl' || p === 'control') modSet.add('Ctrl')
    else if (p === 'alt' || p === 'option') modSet.add('Alt')
    else if (p === 'shift') modSet.add('Shift')
    else if (p === 'meta' || p === 'cmd' || p === 'command' || p === 'win') modSet.add('Meta')
    else key = p0
  }

  const k0 = String(key || '').trim()
  if (!k0) return ''
  const k1 = k0.length === 1 ? k0.toUpperCase() : k0

  const mods = ['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) => modSet.has(m))
  return [...mods, k1].join('+').slice(0, HOTKEY_MAX_LENGTH)
}

export function hasMainHotkeyModifier(e: HotkeyKeyEventLike): boolean {
  return !!(e?.ctrlKey || e?.altKey || e?.metaKey)
}

export function hotkeyFromKeyEvent(e: HotkeyKeyEventLike): string {
  const rawKey = String(e?.key ?? '')
  const k0 = rawKey === ' ' ? ' ' : rawKey.trim()
  if (!k0) return ''
  const lower = k0.toLowerCase()
  if (lower === 'control' || lower === 'shift' || lower === 'alt' || lower === 'meta') return ''

  const mods: string[] = []
  if (e?.ctrlKey) mods.push('Ctrl')
  if (e?.altKey) mods.push('Alt')
  if (e?.shiftKey) mods.push('Shift')
  if (e?.metaKey) mods.push('Meta')

  const key =
    k0 === ' '
      ? 'Space'
      : k0.length === 1
        ? k0.toUpperCase()
        : k0.startsWith('Arrow')
          ? k0
          : k0[0].toUpperCase() + k0.slice(1)
  return normalizeHotkeyString([...mods, key].join('+'))
}

// 归一化快捷键绑定表：
// 旧版分支树快捷键存放在 `settings.branchTree.modalHotkey`；
// 仅当新版 `hotkeys.toggleBranchTreeModal` 尚未写入（undefined）时读取旧字段兜底，
// 若用户已在新版里显式清空为空字符串 `''`，不得把旧值重新复活。
export function normalizeHotkeyBindings(
  rawHotkeys: unknown,
  legacy?: { branchTreeModalHotkey?: unknown },
): HotkeyBindings {
  const source = rawHotkeys && typeof rawHotkeys === 'object' && !Array.isArray(rawHotkeys)
    ? (rawHotkeys as Record<string, unknown>)
    : null
  const out = createDefaultHotkeyBindings()

  for (const id of HOTKEY_ACTION_IDS) {
    const rawValue = source ? source[id] : undefined
    if (typeof rawValue === 'string') {
      out[id] = normalizeHotkeyString(rawValue)
      continue
    }
    if (id === 'toggleBranchTreeModal' && legacy?.branchTreeModalHotkey !== undefined) {
      out[id] = normalizeHotkeyString(legacy.branchTreeModalHotkey)
    }
  }

  return out
}

export function resolveHotkeyBindings(settings: unknown): HotkeyBindings {
  const box = settings && typeof settings === 'object' && !Array.isArray(settings)
    ? (settings as Record<string, any>)
    : null
  return normalizeHotkeyBindings(box?.[HOTKEYS_SETTING_KEY], {
    branchTreeModalHotkey: box?.branchTree?.modalHotkey,
  })
}

export function findHotkeyConflict(
  bindings: HotkeyBindings,
  actionId: HotkeyActionId,
  rawHotkey: unknown,
): HotkeyActionId | null {
  const normalized = normalizeHotkeyString(rawHotkey)
  if (!normalized) return null
  for (const id of HOTKEY_ACTION_IDS) {
    if (id === actionId) continue
    if (bindings[id] && bindings[id] === normalized) return id
  }
  return null
}

export function applyHotkeyBinding(
  bindings: HotkeyBindings,
  actionId: HotkeyActionId,
  rawHotkey: unknown,
): ApplyHotkeyBindingResult {
  const normalized = normalizeHotkeyString(rawHotkey)
  const conflictActionId = findHotkeyConflict(bindings, actionId, normalized)
  if (conflictActionId) {
    return { ok: false, hotkey: normalized, conflictActionId }
  }
  return {
    ok: true,
    hotkey: normalized,
    bindings: {
      ...bindings,
      [actionId]: normalized,
    },
  }
}

export function matchHotkeyAction(bindings: HotkeyBindings, rawHotkey: unknown): HotkeyActionId | null {
  const normalized = normalizeHotkeyString(rawHotkey)
  if (!normalized) return null
  for (const id of HOTKEY_ACTION_IDS) {
    if (bindings[id] && bindings[id] === normalized) return id
  }
  return null
}

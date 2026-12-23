import { SIDEBAR_TABS_VARIANT_DEFAULT, normalizeSidebarTabsVariant, type SidebarTabsVariant } from './sidebarTabs'

// 侧边栏布局：客户端保留左、右两个物理侧边栏槽位（left / right）。
// 每个槽位独立保存宽度与顶部页签样式；各个侧边栏模块（工作桌面、会话收藏夹，及未来可扩展的新模块）
// 通过 panels 映射自由分配到 left 或 right。某个槽位没有分配任何模块时，界面自动隐藏不占空间。
//
// 兼容迁移：
//   - 新版结构：{ left, right, panels }
//   - 已发布旧版双栏结构：{ a, b }（按旧配置各自实际所在的左右侧原样继承宽度与页签样式到
//     left / right，默认 a 靠左、b 靠右；并将工作桌面与会话收藏夹默认分配到 left）
//   - 更早期扁平结构 / uiMode：宽度与样式带到 left，right 使用默认值。

export type SidebarSide = 'left' | 'right'
export type SidebarPanelId = 'desk' | 'favorites'

export type SidebarPanelDefinition = {
  id: SidebarPanelId
  label: string
  defaultSide: SidebarSide
}

// 侧边栏模块注册表：未来新增侧边栏系统只需在这里登记并挂载对应面板即可，
// 布局归一化、设置页分配行与两侧槽位渲染会自动跟上。
export const SIDEBAR_PANEL_DEFINITIONS: readonly SidebarPanelDefinition[] = [
  { id: 'desk', label: '工作桌面', defaultSide: 'left' },
  { id: 'favorites', label: '会话收藏夹', defaultSide: 'left' },
]

export type SidebarSlotConfig = {
  width: number
  tabsVariant: SidebarTabsVariant
}

export type SidebarLayout = {
  left: SidebarSlotConfig
  right: SidebarSlotConfig
  panels: Record<SidebarPanelId, SidebarSide>
}

export const SIDEBAR_LAYOUT_SETTING_KEY = 'sidebarLayout'
export const SIDEBAR_SIDES: readonly SidebarSide[] = ['left', 'right']
export const SIDEBAR_WIDTH_MIN = 200
export const SIDEBAR_WIDTH_MAX = 560
export const SIDEBAR_WIDTH_DEFAULT = 260

const PANEL_ID_SET = new Set<string>(SIDEBAR_PANEL_DEFINITIONS.map((def) => def.id))

export function isSidebarSide(raw: unknown): raw is SidebarSide {
  return raw === 'left' || raw === 'right'
}

export function isSidebarPanelId(raw: unknown): raw is SidebarPanelId {
  return typeof raw === 'string' && PANEL_ID_SET.has(raw)
}

export function normalizeSidebarSide(raw: unknown, fallback: SidebarSide = 'left'): SidebarSide {
  const value = String(raw ?? '').trim()
  if (value === 'right') return 'right'
  if (value === 'left') return 'left'
  return fallback
}

export function normalizeSidebarWidth(raw: unknown): number {
  const n = Number(raw)
  if (!isFinite(n)) return SIDEBAR_WIDTH_DEFAULT
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(n)))
}

export function defaultSidebarSlotConfig(): SidebarSlotConfig {
  return {
    width: SIDEBAR_WIDTH_DEFAULT,
    tabsVariant: SIDEBAR_TABS_VARIANT_DEFAULT,
  }
}

export function normalizeSidebarSlotConfig(raw: any): SidebarSlotConfig {
  const box = raw && typeof raw === 'object' ? raw : {}
  return {
    width: normalizeSidebarWidth(box.width),
    tabsVariant: normalizeSidebarTabsVariant(box.tabsVariant),
  }
}

export function defaultSidebarPanels(): Record<SidebarPanelId, SidebarSide> {
  const out = {} as Record<SidebarPanelId, SidebarSide>
  for (const def of SIDEBAR_PANEL_DEFINITIONS) out[def.id] = def.defaultSide
  return out
}

function normalizeSidebarPanels(raw: any): Record<SidebarPanelId, SidebarSide> {
  const box = raw && typeof raw === 'object' ? raw : {}
  const out = {} as Record<SidebarPanelId, SidebarSide>
  for (const def of SIDEBAR_PANEL_DEFINITIONS) {
    out[def.id] = normalizeSidebarSide(box[def.id], def.defaultSide)
  }
  return out
}

// 兼容读取：优先识别新版 { left, right, panels }；
// 其次迁移已发布旧版双栏 { a, b }（按旧配置各自实际所在的左右侧继承宽度与页签样式）；
// 其余扁平历史配置继承到 left。
export function normalizeSidebarLayout(raw: any): SidebarLayout {
  const box = raw && typeof raw === 'object' ? raw : {}
  const hasSlotSections = 'left' in box || 'right' in box || 'panels' in box
  if (hasSlotSections) {
    return {
      left: normalizeSidebarSlotConfig(box.left),
      right: normalizeSidebarSlotConfig(box.right),
      panels: normalizeSidebarPanels(box.panels),
    }
  }

  const hasLegacyDualSections = 'a' in box || 'b' in box
  if (hasLegacyDualSections) {
    const aSide = box.a && typeof box.a === 'object' ? String(box.a.side ?? '').trim() : ''
    const bSide = box.b && typeof box.b === 'object' ? String(box.b.side ?? '').trim() : ''
    const swapped = aSide === 'right' || (aSide !== 'left' && bSide === 'left')
    const leftSource = swapped ? box.b : box.a
    const rightSource = swapped ? box.a : box.b
    return {
      left: normalizeSidebarSlotConfig(leftSource),
      right: normalizeSidebarSlotConfig(rightSource),
      panels: defaultSidebarPanels(),
    }
  }

  return {
    left: normalizeSidebarSlotConfig(box),
    right: defaultSidebarSlotConfig(),
    panels: defaultSidebarPanels(),
  }
}

export function resolveSidebarLayout(settings: any): SidebarLayout {
  const box = settings && typeof settings === 'object' ? settings : {}
  return normalizeSidebarLayout(box[SIDEBAR_LAYOUT_SETTING_KEY])
}

// 查询某一侧当前分配到的全部模块（按注册表顺序稳定输出）。
export function panelsOnSidebarSide(layout: SidebarLayout, side: SidebarSide): SidebarPanelId[] {
  const target = normalizeSidebarSide(side)
  return SIDEBAR_PANEL_DEFINITIONS.filter((def) => layout.panels[def.id] === target).map((def) => def.id)
}

// 把某个侧边栏模块分配到左或右侧槽位；模块之间互不约束，可同侧也可分居两侧。
export function applySidebarPanelSide(
  layout: SidebarLayout,
  panelId: unknown,
  side: SidebarSide,
): SidebarLayout {
  if (!isSidebarPanelId(panelId)) return layout
  const target = normalizeSidebarSide(side)
  if (layout.panels[panelId] === target) return layout
  return {
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: target,
    },
  }
}

// 宽度只作用于目标槽位，左右两侧互不影响。
export function applySidebarWidth(layout: SidebarLayout, side: SidebarSide, width: number): SidebarLayout {
  const target = normalizeSidebarSide(side)
  return {
    ...layout,
    [target]: { ...layout[target], width: normalizeSidebarWidth(width) },
  }
}

// 顶部切换栏样式：左右两侧各存一份，互不影响。
export function applySidebarTabsVariant(
  layout: SidebarLayout,
  side: SidebarSide,
  variant: unknown,
): SidebarLayout {
  const target = normalizeSidebarSide(side)
  return {
    ...layout,
    [target]: { ...layout[target], tabsVariant: normalizeSidebarTabsVariant(variant) },
  }
}

function legacyConfigToLayout(config: any) {
  if (!config || typeof config !== 'object') return null
  return {
    width: config.width ?? config.sidebarWidth,
    tabsVariant: config.tabsVariant,
  }
}

// 启动归一化时调用：自动把旧版双栏（{ a, b }）或更早的 uiMode 平滑迁移到新版槽位结构，
// 写入新键后清除旧键，之后所有读写只认新结构。
export function migrateSidebarLayout(settings: any): SidebarLayout {
  const box = settings && typeof settings === 'object' ? settings : {}
  const legacy = box.uiMode && typeof box.uiMode === 'object' ? box.uiMode : null
  const source =
    box[SIDEBAR_LAYOUT_SETTING_KEY] ??
    legacyConfigToLayout(legacy?.role) ??
    legacyConfigToLayout(legacy?.workspace)
  const next = normalizeSidebarLayout(source)
  box[SIDEBAR_LAYOUT_SETTING_KEY] = next
  if (legacy) delete box.uiMode
  return next
}

import { isSidebarPanelId, type SidebarPanelId, type SidebarSide } from './sidebarLayout'

export type DeskSidebarTab = SidebarPanelId

export type SidebarNavigationMemory = {
  slotTab: Record<SidebarSide, SidebarPanelId>
}

function createMemory(): SidebarNavigationMemory {
  return {
    slotTab: {
      left: 'desk',
      right: 'desk',
    },
  }
}

let memory = createMemory()

export function getSidebarNavigationMemory(): SidebarNavigationMemory {
  return memory
}

export function resetSidebarNavigationMemory(): void {
  memory = createMemory()
}

export function getSidebarSlotTab(
  side: SidebarSide,
  available: readonly SidebarPanelId[],
): SidebarPanelId | null {
  if (!available.length) return null
  const saved = memory.slotTab[side]
  if (available.includes(saved)) return saved
  return available[0]
}

export function setSidebarSlotTab(side: SidebarSide, tab: SidebarPanelId): void {
  if (!isSidebarPanelId(tab)) return
  memory.slotTab[side] = tab
}

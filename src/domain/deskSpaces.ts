// 多工作桌面容器领域模型：把「单张桌面原子清单（DeskBoard）」包装成有序集合（SessionDesks）。
//
// 核心边界（根系涌现）：
//   - 单张桌面内部全部规则（会话/分组混排、拖拽、分组折叠与解散、草稿统一树）仍留在 desks.ts 与 deskUnified.ts；
//   - 本模块只负责桌面集合级职责：新建/改名/换色/重排/删除护栏、按桌面路由修改、跨桌面搬运与全桌面清理；
//   - 业务层只认新版 { desks: DeskSpace[] }，历史单桌面结构由 eucli-box 数据迁移 1.1.0 -> 1.2.0 一次性升级。

import { now, uid } from '../core/utils'
import {
  DESK_GROUP_DEFAULT_COLOR,
  DESK_GROUP_PRESET_COLORS,
  addDeskRef,
  deskAllRefs,
  deskChatKey,
  normalizeDeskColor,
  normalizeDeskItems,
  removeDeskRef,
  removeDeskRefsByChatId,
  removeDeskRefsForTarget,
  type DeskBoard,
  type DeskChatRef,
  type DeskGroup,
  type DeskItem,
} from './desks'
import type { DeskDraft, DeskDraftPlacement } from './deskDrafts'

export const DEFAULT_DESK_ID = 'desk-default'
export const DEFAULT_DESK_NAME = '默认桌面'
export const ACTIVE_DESK_UI_KEY = 'activeDeskId'
export const DESK_NAME_MAX = 60
export const DESK_MAX_COUNT = 100

export type DeskSpace = DeskBoard & {
  id: string
  name: string
  color: string
  createdAt: number
  updatedAt: number
}

export type SessionDesks = {
  desks: DeskSpace[]
}

export type DeskSpaceDeletePlan = {
  deskId: string
  deskName: string
  /** 会从桌面移除的正式会话条数（不删除原会话）。 */
  leavingChats: number
  /** 会一并丢弃的未发送临时草稿条数。 */
  leavingDrafts: number
  totalLeaving: number
  /** 是否允许删除：至少保留 1 张桌面。 */
  canDelete: boolean
  /** 删除后相邻回落的目标桌面 ID。 */
  nextActiveDeskId: string
}

export function sanitizeDeskName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[/\\\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  return cleaned.length > DESK_NAME_MAX ? cleaned.slice(0, DESK_NAME_MAX).trim() : cleaned
}

export function defaultDeskSpace(stamp = 1): DeskSpace {
  const ts = Number.isFinite(stamp) && stamp > 0 ? Math.floor(stamp) : 1
  return {
    id: DEFAULT_DESK_ID,
    name: DEFAULT_DESK_NAME,
    color: '',
    items: [],
    createdAt: ts,
    updatedAt: ts,
  }
}

export function defaultSessionDesks(): SessionDesks {
  return { desks: [defaultDeskSpace()] }
}

/** 归一化多工作桌面集合：只认新版 desks 数组；非法或为空时保底返回 1 张默认桌面。 */
export function normalizeSessionDesks(raw: unknown): SessionDesks {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {}
  const rawDesks = Array.isArray(src.desks) ? src.desks : []
  const seenDesks = new Set<string>()
  const seenGroups = new Set<string>()
  const desks: DeskSpace[] = []

  for (const item of rawDesks) {
    if (!item || typeof item !== 'object') continue
    if (desks.length >= DESK_MAX_COUNT) break
    const id = String((item as any).id || '').trim() || uid('desk')
    if (seenDesks.has(id)) continue
    seenDesks.add(id)

    const name = sanitizeDeskName((item as any).name) || DEFAULT_DESK_NAME
    const color = normalizeDeskColor((item as any).color)
    const createdAt = Number((item as any).createdAt || 0) || now()
    const updatedAt = Number((item as any).updatedAt || 0) || createdAt
    const items = Array.isArray((item as any).items) ? normalizeDeskItems((item as any).items, seenGroups) : []

    desks.push({ id, name, color, items, createdAt, updatedAt })
  }

  if (!desks.length) return defaultSessionDesks()
  return { desks }
}

export function findDeskSpace(desks: SessionDesks | null | undefined, deskId: unknown): DeskSpace | null {
  const id = String(deskId || '').trim()
  if (!id || !desks?.desks?.length) return null
  return desks.desks.find((desk) => desk.id === id) || null
}

/** 解析当前激活的桌面 ID：偏好命中则用偏好，否则确定性回落到第一张桌面。 */
export function resolveActiveDeskId(desks: SessionDesks | null | undefined, preferredDeskId: unknown): string {
  const list = desks?.desks || []
  if (!list.length) return DEFAULT_DESK_ID
  const preferred = String(preferredDeskId || '').trim()
  if (preferred && list.some((desk) => desk.id === preferred)) return preferred
  return list[0].id
}

export function activeDeskSpace(desks: SessionDesks | null | undefined, preferredDeskId: unknown): DeskSpace {
  const normalized = desks?.desks?.length ? desks : defaultSessionDesks()
  const activeId = resolveActiveDeskId(normalized, preferredDeskId)
  return findDeskSpace(normalized, activeId) || normalized.desks[0]
}

/** 按桌面 ID 路由单张桌面纯运算；若目标桌面条目无变化，返回原引用。 */
export function updateDeskItems(
  desks: SessionDesks,
  deskId: unknown,
  updater: (board: DeskBoard) => DeskBoard,
): SessionDesks {
  const id = String(deskId || '').trim()
  const index = desks.desks.findIndex((desk) => desk.id === id)
  if (index < 0) return desks
  const target = desks.desks[index]
  const nextBoard = updater(target)
  if (nextBoard === target || nextBoard.items === target.items) return desks
  const nextDesks = desks.desks.slice()
  nextDesks[index] = { ...target, items: nextBoard.items, updatedAt: now() }
  return { desks: nextDesks }
}

function resolveNewDeskName(desired: string | undefined, existing: readonly DeskSpace[]): string {
  const sanitized = sanitizeDeskName(desired)
  if (sanitized) return sanitized
  const used = new Set(existing.map((desk) => desk.name))
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `桌面 ${i}`
    if (!used.has(candidate)) return candidate
  }
  return '新桌面'
}

function nextDeskColor(existing: readonly DeskSpace[]): string {
  const used = new Set(existing.map((desk) => desk.color).filter(Boolean))
  for (const color of DESK_GROUP_PRESET_COLORS) {
    if (!used.has(color)) return color
  }
  return DESK_GROUP_PRESET_COLORS[existing.length % DESK_GROUP_PRESET_COLORS.length] || DESK_GROUP_DEFAULT_COLOR
}

export function createDeskSpace(
  desks: SessionDesks,
  input: { name?: string; color?: string } = {},
): { desks: SessionDesks; created: DeskSpace } {
  const stamp = now()
  const created: DeskSpace = {
    id: uid('desk'),
    name: resolveNewDeskName(input.name, desks.desks),
    color: normalizeDeskColor(input.color) || nextDeskColor(desks.desks),
    items: [],
    createdAt: stamp,
    updatedAt: stamp,
  }
  return { desks: { desks: [...desks.desks, created] }, created }
}

export function updateDeskSpace(
  desks: SessionDesks,
  deskId: unknown,
  patch: { name?: string; color?: string },
): SessionDesks {
  const id = String(deskId || '').trim()
  if (!id) return desks
  let touched = false
  const nextDesks = desks.desks.map((desk) => {
    if (desk.id !== id) return desk
    const next: DeskSpace = { ...desk }
    if (typeof patch.name === 'string') {
      const sanitized = sanitizeDeskName(patch.name)
      if (sanitized && sanitized !== desk.name) {
        next.name = sanitized
        touched = true
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      const color = normalizeDeskColor(patch.color)
      if (color !== desk.color) {
        next.color = color
        touched = true
      }
    }
    if (!touched) return desk
    next.updatedAt = now()
    return next
  })
  return touched ? { desks: nextDesks } : desks
}

export function reorderDeskSpaces(desks: SessionDesks, activeDeskId: unknown, overDeskId: unknown): SessionDesks {
  const fromId = String(activeDeskId || '').trim()
  const toId = String(overDeskId || '').trim()
  if (!fromId || !toId || fromId === toId) return desks
  const from = desks.desks.findIndex((desk) => desk.id === fromId)
  const to = desks.desks.findIndex((desk) => desk.id === toId)
  if (from < 0 || to < 0 || from === to) return desks
  const next = desks.desks.slice()
  const [moved] = next.splice(from, 1)
  if (!moved) return desks
  next.splice(to, 0, moved)
  return { desks: next }
}

/** 统计某张桌面上的全部可见条目数（顶层会话 + 分组内会话 + 归属该桌面的草稿）。 */
export function deskSpaceItemCount(desk: DeskSpace, drafts: readonly DeskDraft[]): number {
  const chatCount = deskAllRefs(desk).length
  const draftCount = drafts.filter((draft) => String(draft.deskId || DEFAULT_DESK_ID) === desk.id).length
  return chatCount + draftCount
}

/** 计算删除某张桌面的精确后果与删除后的相邻落点桌面，由领域层统一裁决。 */
export function planDeskSpaceDelete(
  desks: SessionDesks | null | undefined,
  drafts: readonly DeskDraft[],
  deskId: unknown,
): DeskSpaceDeletePlan | null {
  const id = String(deskId || '').trim()
  if (!id || !desks?.desks?.length) return null
  const index = desks.desks.findIndex((desk) => desk.id === id)
  if (index < 0) return null
  const target = desks.desks[index]
  const leavingChats = deskAllRefs(target).length
  const leavingDrafts = drafts.filter((draft) => String(draft.deskId || DEFAULT_DESK_ID) === target.id).length
  const canDelete = desks.desks.length > 1
  const fallback = desks.desks[index - 1] || desks.desks[index + 1] || target
  return {
    deskId: target.id,
    deskName: target.name,
    leavingChats,
    leavingDrafts,
    totalLeaving: leavingChats + leavingDrafts,
    canDelete,
    nextActiveDeskId: fallback.id,
  }
}

export function removeDeskSpace(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  deskId: unknown,
): {
  desks: SessionDesks
  changed: boolean
  nextActiveDeskId: string
  removedDraftIds: string[]
} {
  const plan = planDeskSpaceDelete(desks, drafts, deskId)
  if (!plan || !plan.canDelete) {
    return {
      desks,
      changed: false,
      nextActiveDeskId: resolveActiveDeskId(desks, deskId),
      removedDraftIds: [],
    }
  }
  const removedDraftIds = drafts
    .filter((draft) => String(draft.deskId || DEFAULT_DESK_ID) === plan.deskId)
    .map((draft) => draft.pendingChatId)
  return {
    desks: { desks: desks.desks.filter((desk) => desk.id !== plan.deskId) },
    changed: true,
    nextActiveDeskId: plan.nextActiveDeskId,
    removedDraftIds,
  }
}

/** 把一条会话从源桌面移到目标桌面末尾；目标桌面已有该会话时拒绝并保持源桌面不变。 */
export function moveChatRefBetweenDesks(
  desks: SessionDesks,
  fromDeskId: unknown,
  toDeskId: unknown,
  ref: DeskChatRef,
): { desks: SessionDesks; moved: boolean; alreadyInTarget: boolean } {
  const fromId = String(fromDeskId || '').trim()
  const toId = String(toDeskId || '').trim()
  if (!fromId || !toId || fromId === toId) {
    return { desks, moved: false, alreadyInTarget: false }
  }
  const source = findDeskSpace(desks, fromId)
  const target = findDeskSpace(desks, toId)
  if (!source || !target) return { desks, moved: false, alreadyInTarget: false }

  const key = deskChatKey(ref)
  if (!key) return { desks, moved: false, alreadyInTarget: false }
  if (deskAllRefs(target).some((entry) => deskChatKey(entry) === key)) {
    return { desks, moved: false, alreadyInTarget: true }
  }

  const nextSource = removeDeskRef(source, ref)
  if (nextSource === source) return { desks, moved: false, alreadyInTarget: false }

  const addedTarget = addDeskRef(target, ref)
  if (!addedTarget.added) return { desks, moved: false, alreadyInTarget: true }

  const stamp = now()
  const nextDesks = desks.desks.map((desk) => {
    if (desk.id === fromId) return { ...desk, items: nextSource.items, updatedAt: stamp }
    if (desk.id === toId) return { ...desk, items: addedTarget.desks.items, updatedAt: stamp }
    return desk
  })
  return { desks: { desks: nextDesks }, moved: true, alreadyInTarget: false }
}

/**
 * 把整个分组连同组内正式会话与临时草稿一起搬到目标桌面末尾。
 * 若组内存在目标桌面已收录的重复会话，自动去重跳过以守住单桌面唯一约束，并回报跳过数量。
 */
export function moveGroupBetweenDesks(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  fromDeskId: unknown,
  toDeskId: unknown,
  groupId: unknown,
): {
  desks: SessionDesks
  moved: boolean
  skippedDuplicateChats: number
  draftPlacements: DeskDraftPlacement[]
} {
  const fromId = String(fromDeskId || '').trim()
  const toId = String(toDeskId || '').trim()
  const gid = String(groupId || '').trim()
  if (!fromId || !toId || !gid || fromId === toId) {
    return { desks, moved: false, skippedDuplicateChats: 0, draftPlacements: [] }
  }
  const source = findDeskSpace(desks, fromId)
  const target = findDeskSpace(desks, toId)
  if (!source || !target) return { desks, moved: false, skippedDuplicateChats: 0, draftPlacements: [] }

  const groupIndex = source.items.findIndex((item) => item.type === 'group' && item.group.id === gid)
  if (groupIndex < 0) return { desks, moved: false, skippedDuplicateChats: 0, draftPlacements: [] }
  const movingItem = source.items[groupIndex]
  if (movingItem.type !== 'group') return { desks, moved: false, skippedDuplicateChats: 0, draftPlacements: [] }

  const targetKeys = new Set(deskAllRefs(target).map((entry) => deskChatKey(entry)))
  const keptChats: DeskChatRef[] = []
  let skippedDuplicateChats = 0
  for (const chat of movingItem.group.chats) {
    const key = deskChatKey(chat)
    if (key && targetKeys.has(key)) {
      skippedDuplicateChats += 1
      continue
    }
    keptChats.push(chat)
  }

  const stamp = now()
  const nextGroup: DeskGroup = {
    ...movingItem.group,
    chats: keptChats,
    updatedAt: stamp,
  }
  const nextSourceItems: DeskItem[] = source.items.filter((_, idx) => idx !== groupIndex)
  const nextTargetItems: DeskItem[] = [...target.items, { type: 'group', group: nextGroup }]

  const draftPlacements: DeskDraftPlacement[] = drafts
    .filter((draft) => String(draft.deskId || DEFAULT_DESK_ID) === fromId && String(draft.groupId || '') === gid)
    .map((draft) => ({
      pendingChatId: draft.pendingChatId,
      deskId: toId,
      groupId: gid,
      order: draft.order,
    }))

  const nextDesks = desks.desks.map((desk) => {
    if (desk.id === fromId) return { ...desk, items: nextSourceItems, updatedAt: stamp }
    if (desk.id === toId) return { ...desk, items: nextTargetItems, updatedAt: stamp }
    return desk
  })

  return {
    desks: { desks: nextDesks },
    moved: true,
    skippedDuplicateChats,
    draftPlacements,
  }
}

/** 汇总全部桌面上的会话引用（含分组内成员）。 */
export function allDesksChatRefs(desks: SessionDesks | null | undefined): DeskChatRef[] {
  const out: DeskChatRef[] = []
  for (const desk of desks?.desks || []) {
    out.push(...deskAllRefs(desk))
  }
  return out
}

/** 删除原会话时横扫所有桌面清理引用；若没有任何桌面变化则返回原对象。 */
export function removeChatByIdAcrossDesks(desks: SessionDesks, chatId: unknown): SessionDesks {
  let touched = false
  const stamp = now()
  const nextDesks = desks.desks.map((desk) => {
    const nextBoard = removeDeskRefsByChatId(desk, chatId)
    if (nextBoard === desk) return desk
    touched = true
    return { ...desk, items: nextBoard.items, updatedAt: stamp }
  })
  return touched ? { desks: nextDesks } : desks
}

/** 删除角色或工作区时横扫所有桌面清理引用；若没有任何桌面变化则返回原对象。 */
export function removeTargetAcrossDesks(
  desks: SessionDesks,
  targetKind: unknown,
  targetId: unknown,
): SessionDesks {
  let touched = false
  const stamp = now()
  const nextDesks = desks.desks.map((desk) => {
    const nextBoard = removeDeskRefsForTarget(desk, targetKind, targetId)
    if (nextBoard === desk) return desk
    touched = true
    return { ...desk, items: nextBoard.items, updatedAt: stamp }
  })
  return touched ? { desks: nextDesks } : desks
}

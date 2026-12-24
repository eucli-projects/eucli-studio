// 工作桌面的「临时条目」：新建未发送的会话先在这里挂一条内存记录。
// 它只活在当前客户端进程里——后端根本还没有这条会话，写不进去也不该写。
// 每条草稿显式记住自己归属的桌面（deskId）：切去别的桌面时隐藏，切回原桌面恢复；
// 会话真实建立（发送后拿到 chatId）时，按它所属桌面与此刻占的位置（含分组）原位转成正式引用写进后端，
// 即使期间用户已经切去别的桌面也不会串台。

import { resolveDeskTargetMeta, type DeskTargetMeta } from './desks'

export type DeskDraftTargetKind = 'role' | 'workspace'

const FALLBACK_DESK_ID = 'desk-default'

export type DeskDraft = {
  /** 草稿会话的客户端 id（draft-chat-…），用于和真实会话对应。 */
  pendingChatId: string
  /** 归属的工作桌面 id。 */
  deskId: string
  targetKind: DeskDraftTargetKind
  targetId: string
  roleId: string
  title: string
  addedAt: number
  /** 所在分组 id；空串表示在顶层。 */
  groupId: string
  /** 在所属容器（顶层或该分组内）合并序列里的位置索引。 */
  order: number
}

export type DeskDraftPlacement = {
  pendingChatId: string
  deskId?: string
  groupId: string
  order: number
}

let drafts: DeskDraft[] = []
let version = 0
const listeners = new Set<() => void>()

function bump() {
  version += 1
  for (const listener of listeners) listener()
}

export function subscribeDeskDrafts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getDeskDraftsVersion(): number {
  return version
}

export function getDeskDrafts(): DeskDraft[] {
  return drafts.map((draft) => ({ ...draft }))
}

export function getDeskDraftsForDesk(deskId: unknown): DeskDraft[] {
  const target = String(deskId || '').trim() || FALLBACK_DESK_ID
  return drafts.filter((draft) => draft.deskId === target).map((draft) => ({ ...draft }))
}

export function findDeskDraftByPending(pendingChatId: unknown): DeskDraft | null {
  const id = String(pendingChatId || '').trim()
  if (!id) return null
  const found = drafts.find((draft) => draft.pendingChatId === id)
  return found ? { ...found } : null
}

export function addDeskDraft(input: {
  pendingChatId: string
  deskId?: string
  targetKind: DeskDraftTargetKind
  targetId: string
  roleId?: string
  title?: string
  groupId?: string
  order?: number
}): DeskDraft | null {
  const pendingChatId = String(input.pendingChatId || '').trim()
  const targetId = String(input.targetId || '').trim()
  if (!pendingChatId || !targetId) return null
  if (drafts.some((draft) => draft.pendingChatId === pendingChatId)) return findDeskDraftByPending(pendingChatId)

  const kind: DeskDraftTargetKind = input.targetKind === 'workspace' ? 'workspace' : 'role'
  const roleId = kind === 'workspace' ? String(input.roleId || '').trim() : ''
  if (kind === 'workspace' && !roleId) return null

  const deskId = String(input.deskId || '').trim() || FALLBACK_DESK_ID
  const groupId = String(input.groupId || '').trim()
  const sameDeskCount = drafts.filter((draft) => draft.deskId === deskId).length
  const order =
    typeof input.order === 'number' && Number.isFinite(input.order) && input.order >= 0
      ? Math.floor(input.order)
      : sameDeskCount

  const draft: DeskDraft = {
    pendingChatId,
    deskId,
    targetKind: kind,
    targetId,
    roleId,
    title: String(input.title || '').trim() || '新聊天',
    addedAt: Date.now(),
    groupId,
    order,
  }
  drafts = drafts.concat([draft])
  bump()
  return { ...draft }
}

/** 批量更新内存草稿的归属桌面、容器与序号（拖拽、跨桌面搬运分组、解散或转正后由统一视图回写）。 */
export function applyDeskDraftPlacements(placements: readonly DeskDraftPlacement[]): void {
  if (!drafts.length) return
  const byId = new Map<string, DeskDraftPlacement>()
  for (const item of placements) {
    const id = String(item.pendingChatId || '').trim()
    if (!id) continue
    const nextDeskId = item.deskId === undefined ? undefined : String(item.deskId || '').trim() || FALLBACK_DESK_ID
    byId.set(id, {
      pendingChatId: id,
      ...(nextDeskId === undefined ? {} : { deskId: nextDeskId }),
      groupId: String(item.groupId || '').trim(),
      order: Math.max(0, Math.floor(Number(item.order) || 0)),
    })
  }
  let changed = false
  const next = drafts.map((draft) => {
    const placement = byId.get(draft.pendingChatId)
    if (!placement) return draft
    const nextDeskId = placement.deskId ?? draft.deskId
    if (draft.deskId === nextDeskId && draft.groupId === placement.groupId && draft.order === placement.order) {
      return draft
    }
    changed = true
    return { ...draft, deskId: nextDeskId, groupId: placement.groupId, order: placement.order }
  })
  if (!changed) return
  drafts = next
  bump()
}

export function removeDeskDraft(pendingChatId: unknown): DeskDraft | null {
  const id = String(pendingChatId || '').trim()
  if (!id) return null
  const found = drafts.find((draft) => draft.pendingChatId === id) || null
  if (!found) return null
  drafts = drafts.filter((draft) => draft.pendingChatId !== id)
  bump()
  return { ...found }
}

export function removeDeskDraftsByIds(pendingChatIds: readonly string[]): DeskDraft[] {
  const drop = new Set(pendingChatIds.map((id) => String(id || '').trim()).filter(Boolean))
  if (!drop.size || !drafts.length) return []
  const removed = drafts.filter((draft) => drop.has(draft.pendingChatId)).map((draft) => ({ ...draft }))
  if (!removed.length) return []
  drafts = drafts.filter((draft) => !drop.has(draft.pendingChatId))
  bump()
  return removed
}

export function resetDeskDrafts(): void {
  if (!drafts.length) return
  drafts = []
  bump()
}

/** 草稿条目：草稿本身 + 目标信息（名字 / 头像 / 工作区图标），解析口径与正式条目同一份。 */
export type DeskDraftEntry = DeskDraft & DeskTargetMeta

/**
 * 把内存里的草稿补成可直接渲染的条目。
 * 草稿还没拿到会话，但图标与来源一样该显示出来——用的就是正式条目那份解析。
 */
export function resolveDeskDraftEntries(data: unknown, source: readonly DeskDraft[]): DeskDraftEntry[] {
  return source.map((draft) => ({ ...draft, ...resolveDeskTargetMeta(data, draft) }))
}

// 工作桌面的统一投影与换位模型：把持久化的 SessionDesks（正式会话与分组）与
// 内存态的 DeskDraft（未发送临时会话）合并成同一棵有序树。
//
// 核心性质（双射可逆）：
//   buildUnifiedDeskTree 把每条草稿按 order 升序插回所属容器（顶层或分组），
//   splitUnifiedDeskTree 把修改后的树无损拆回：
//     - 过滤草稿后的 SessionDesks（仅在正式结构真的变化时才写后端）；
//     - 每条草稿新的 (groupId, order)（写入内存草稿表）。
//   因此拖拽正式条目、拖拽临时条目、互换、拖进空组、拖出分组、解散分组、
//   临时条目发送后原位转正全部走同一套规则，不出现任何补丁分支。

import { now } from '../core/utils'
import {
  deskAllRefs,
  deskChatKey,
  deskChatRowId,
  deskGroupRowId,
  findDeskGroup,
  parseDeskRowId,
  resolveDeskEntry,
  resolveDeskTargetMeta,
  type DeskChatRef,
  type DeskEntry,
  type DeskGroup,
  type DeskGroupDisbandMode,
  type DeskGroupDisbandPlan,
  type DeskItem,
  type SessionDesks,
} from './desks'
import type { DeskDraft, DeskDraftEntry, DeskDraftPlacement } from './deskDrafts'
import { normalizeFavoriteChatRef } from './favorites'

const DESK_DRAFT_ROW_PREFIX = 'desk-draft:'
const ROOT_CONTAINER = 'root'
const GROUP_CONTAINER_PREFIX = 'grp:'

export function deskDraftRowId(pendingChatId: string): string {
  return `${DESK_DRAFT_ROW_PREFIX}${String(pendingChatId || '')}`
}

export type UnifiedDeskRowRef =
  | { kind: 'chat'; refKey: string }
  | { kind: 'group'; groupId: string }
  | { kind: 'draft'; pendingChatId: string }

export function parseUnifiedDeskRowId(value: string): UnifiedDeskRowRef | null {
  const raw = String(value || '')
  if (raw.startsWith(DESK_DRAFT_ROW_PREFIX)) {
    const pendingChatId = raw.slice(DESK_DRAFT_ROW_PREFIX.length)
    return pendingChatId ? { kind: 'draft', pendingChatId } : null
  }
  return parseDeskRowId(raw)
}

export type UnifiedDeskLeaf =
  | { kind: 'chat'; rowId: string; chat: DeskChatRef }
  | { kind: 'draft'; rowId: string; draft: DeskDraft }

export type UnifiedDeskNode =
  | UnifiedDeskLeaf
  | { kind: 'group'; rowId: string; group: DeskGroup; children: UnifiedDeskLeaf[] }

export type UnifiedDeskLeafView =
  | { kind: 'chat'; rowId: string; entry: DeskEntry }
  | { kind: 'draft'; rowId: string; draft: DeskDraftEntry }

export type UnifiedDeskRowView =
  | UnifiedDeskLeafView
  | { kind: 'group'; rowId: string; group: DeskGroup; items: UnifiedDeskLeafView[] }

function compareDraftOrder(a: DeskDraft, b: DeskDraft): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.addedAt !== b.addedAt) return a.addedAt - b.addedAt
  return a.pendingChatId.localeCompare(b.pendingChatId)
}

function insertDraftsInOrder<T>(base: T[], items: readonly { order: number; node: T }[]): T[] {
  const result = base.slice()
  for (const item of items) {
    const at = Math.max(0, Math.min(result.length, Math.floor(item.order)))
    result.splice(at, 0, item.node)
  }
  return result
}

export function buildUnifiedDeskTree(
  desks: SessionDesks | null | undefined,
  drafts: readonly DeskDraft[],
): UnifiedDeskNode[] {
  const groupIds = new Set<string>()
  for (const item of desks?.items || []) {
    if (item.type === 'group') groupIds.add(item.group.id)
  }

  const rootDrafts: DeskDraft[] = []
  const draftsByGroup = new Map<string, DeskDraft[]>()
  for (const draft of drafts) {
    const gid = String(draft.groupId || '').trim()
    if (gid && groupIds.has(gid)) {
      const bucket = draftsByGroup.get(gid) || []
      bucket.push(draft)
      draftsByGroup.set(gid, bucket)
    } else {
      rootDrafts.push(draft)
    }
  }
  rootDrafts.sort(compareDraftOrder)
  for (const bucket of draftsByGroup.values()) bucket.sort(compareDraftOrder)

  const baseRoot: UnifiedDeskNode[] = []
  for (const item of desks?.items || []) {
    if (item.type === 'chat') {
      baseRoot.push({
        kind: 'chat',
        rowId: deskChatRowId(deskChatKey(item.chat)),
        chat: item.chat,
      })
      continue
    }
    const baseChildren: UnifiedDeskLeaf[] = item.group.chats.map((chat) => ({
      kind: 'chat',
      rowId: deskChatRowId(deskChatKey(chat)),
      chat,
    }))
    const groupDrafts = draftsByGroup.get(item.group.id) || []
    const children = insertDraftsInOrder(
      baseChildren,
      groupDrafts.map((draft) => ({
        order: draft.order,
        node: { kind: 'draft' as const, rowId: deskDraftRowId(draft.pendingChatId), draft },
      })),
    )
    baseRoot.push({
      kind: 'group',
      rowId: deskGroupRowId(item.group.id),
      group: item.group,
      children,
    })
  }

  return insertDraftsInOrder(
    baseRoot,
    rootDrafts.map((draft) => ({
      order: draft.order,
      node: { kind: 'draft' as const, rowId: deskDraftRowId(draft.pendingChatId), draft },
    })),
  )
}

export function resolveUnifiedDeskRows(
  data: any,
  desks: SessionDesks | null | undefined,
  drafts: readonly DeskDraft[],
): UnifiedDeskRowView[] {
  const tree = buildUnifiedDeskTree(desks, drafts)
  const out: UnifiedDeskRowView[] = []

  const resolveLeaf = (leaf: UnifiedDeskLeaf): UnifiedDeskLeafView | null => {
    if (leaf.kind === 'draft') {
      return {
        kind: 'draft',
        rowId: leaf.rowId,
        draft: { ...leaf.draft, ...resolveDeskTargetMeta(data, leaf.draft) },
      }
    }
    const entry = resolveDeskEntry(data, leaf.chat)
    return entry ? { kind: 'chat', rowId: leaf.rowId, entry } : null
  }

  for (const node of tree) {
    if (node.kind === 'group') {
      const items: UnifiedDeskLeafView[] = []
      for (const child of node.children) {
        const view = resolveLeaf(child)
        if (view) items.push(view)
      }
      out.push({ kind: 'group', rowId: node.rowId, group: node.group, items })
      continue
    }
    const view = resolveLeaf(node)
    if (view) out.push(view)
  }
  return out
}

export function splitUnifiedDeskTree(nodes: readonly UnifiedDeskNode[]): {
  desks: SessionDesks
  draftPlacements: DeskDraftPlacement[]
} {
  const items: DeskItem[] = []
  const draftPlacements: DeskDraftPlacement[] = []

  nodes.forEach((node, rootIndex) => {
    if (node.kind === 'chat') {
      items.push({ type: 'chat', chat: node.chat })
      return
    }
    if (node.kind === 'draft') {
      draftPlacements.push({
        pendingChatId: node.draft.pendingChatId,
        groupId: '',
        order: rootIndex,
      })
      return
    }
    const chats: DeskChatRef[] = []
    node.children.forEach((child, childIndex) => {
      if (child.kind === 'chat') {
        chats.push(child.chat)
        return
      }
      draftPlacements.push({
        pendingChatId: child.draft.pendingChatId,
        groupId: node.group.id,
        order: childIndex,
      })
    })
    const prevChats = node.group.chats
    const chatsChanged =
      prevChats.length !== chats.length ||
      prevChats.some((chat, idx) => deskChatKey(chat) !== deskChatKey(chats[idx]))
    items.push({
      type: 'group',
      group: chatsChanged ? { ...node.group, chats, updatedAt: now() } : node.group,
    })
  })

  return { desks: { items }, draftPlacements }
}

/** 比较两份持久化桌面数据的条目结构与顺序是否完全相同（忽略时间戳）。 */
export function sameDeskOrder(a: SessionDesks, b: SessionDesks): boolean {
  if (a.items.length !== b.items.length) return false
  for (let i = 0; i < a.items.length; i += 1) {
    const left = a.items[i]
    const right = b.items[i]
    if (left.type !== right.type) return false
    if (left.type === 'chat' && right.type === 'chat') {
      if (deskChatKey(left.chat) !== deskChatKey(right.chat)) return false
      continue
    }
    if (left.type === 'group' && right.type === 'group') {
      if (left.group.id !== right.group.id) return false
      if (left.group.chats.length !== right.group.chats.length) return false
      for (let j = 0; j < left.group.chats.length; j += 1) {
        if (deskChatKey(left.group.chats[j]) !== deskChatKey(right.group.chats[j])) return false
      }
    }
  }
  return true
}

/** 新增临时条目时追加到顶层末尾的位置序号。 */
export function nextDeskRootAppendOrder(
  desks: SessionDesks | null | undefined,
  drafts: readonly DeskDraft[],
): number {
  return buildUnifiedDeskTree(desks, drafts).length
}

function locateInTree(nodes: readonly UnifiedDeskNode[], rowId: string): { container: string; index: number } | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]
    if (node.rowId === rowId) return { container: ROOT_CONTAINER, index: i }
    if (node.kind === 'group') {
      const idx = node.children.findIndex((child) => child.rowId === rowId)
      if (idx >= 0) return { container: `${GROUP_CONTAINER_PREFIX}${node.group.id}`, index: idx }
    }
  }
  return null
}

function extractFromTree(
  nodes: readonly UnifiedDeskNode[],
  rowId: string,
): { nodes: UnifiedDeskNode[]; moved: UnifiedDeskNode | null } {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]
    if (node.rowId === rowId) {
      const next = nodes.slice()
      const [moved] = next.splice(i, 1)
      return { nodes: next, moved: moved || null }
    }
    if (node.kind === 'group') {
      const idx = node.children.findIndex((child) => child.rowId === rowId)
      if (idx < 0) continue
      const nextChildren = node.children.slice()
      const [moved] = nextChildren.splice(idx, 1)
      const next = nodes.slice()
      next[i] = { ...node, children: nextChildren }
      return { nodes: next, moved: moved || null }
    }
  }
  return { nodes: nodes.slice(), moved: null }
}

function insertIntoTree(
  nodes: readonly UnifiedDeskNode[],
  moved: UnifiedDeskNode,
  container: string,
  index: number,
): UnifiedDeskNode[] {
  if (container === ROOT_CONTAINER) {
    const next = nodes.slice()
    const at = index < 0 ? next.length : Math.min(index, next.length)
    next.splice(at, 0, moved)
    return next
  }
  if (moved.kind === 'group') return nodes.slice()
  const groupId = container.slice(GROUP_CONTAINER_PREFIX.length)
  const atGroup = nodes.findIndex((node) => node.kind === 'group' && node.group.id === groupId)
  if (atGroup < 0) return nodes.slice()
  const target = nodes[atGroup]
  if (target.kind !== 'group') return nodes.slice()
  const nextChildren = target.children.slice()
  const at = index < 0 ? nextChildren.length : Math.min(index, nextChildren.length)
  nextChildren.splice(at, 0, moved)
  const next = nodes.slice()
  next[atGroup] = { ...target, children: nextChildren }
  return next
}

export type UnifiedDeskMoveResult = {
  changed: boolean
  desks: SessionDesks
  desksChanged: boolean
  draftPlacements: DeskDraftPlacement[]
}

/** 统一换位：顶层换位、临时条目与正式条目互换、进出分组、组内换序全走这一条路径。 */
export function moveUnifiedDeskUnit(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  activeRowId: string,
  overRowId: string,
): UnifiedDeskMoveResult {
  const fromId = String(activeRowId || '')
  const toIdRaw = String(overRowId || '')
  const noop: UnifiedDeskMoveResult = {
    changed: false,
    desks,
    desksChanged: false,
    draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
  }
  if (!fromId || !toIdRaw || fromId === toIdRaw) return noop

  const parsedActive = parseUnifiedDeskRowId(fromId)
  if (!parsedActive) return noop

  const tree = buildUnifiedDeskTree(desks, drafts)
  const fromLoc = locateInTree(tree, fromId)
  let toLoc = locateInTree(tree, toIdRaw)
  if (!fromLoc || !toLoc) return noop

  // 分组只能停在顶层：若指针压在某个组的成员上，落点提升为那个组本身。
  if (parsedActive.kind === 'group' && toLoc.container !== ROOT_CONTAINER) {
    const groupRowId = deskGroupRowId(toLoc.container.slice(GROUP_CONTAINER_PREFIX.length))
    if (groupRowId === fromId) return noop
    const groupLoc = locateInTree(tree, groupRowId)
    if (!groupLoc) return noop
    toLoc = groupLoc
  }

  if (fromLoc.container === toLoc.container && fromLoc.index === toLoc.index) return noop

  const extracted = extractFromTree(tree, fromId)
  if (!extracted.moved) return noop
  const nextTree = insertIntoTree(extracted.nodes, extracted.moved, toLoc.container, toLoc.index)
  const split = splitUnifiedDeskTree(nextTree)
  return {
    changed: true,
    desks: split.desks,
    desksChanged: !sameDeskOrder(desks, split.desks),
    draftPlacements: split.draftPlacements,
  }
}

/** 把会话或临时条目放进某个分组末尾（空分组无成员可压时靠这条落点接住）。 */
export function moveUnifiedDeskUnitToGroupEnd(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  activeRowId: string,
  groupIdRaw: unknown,
): UnifiedDeskMoveResult {
  const fromId = String(activeRowId || '')
  const groupId = String(groupIdRaw || '').trim()
  const noop: UnifiedDeskMoveResult = {
    changed: false,
    desks,
    desksChanged: false,
    draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
  }
  if (!fromId || !groupId) return noop
  const parsed = parseUnifiedDeskRowId(fromId)
  if (!parsed || parsed.kind === 'group') return noop

  const tree = buildUnifiedDeskTree(desks, drafts)
  const targetGroup = tree.find((node) => node.kind === 'group' && node.group.id === groupId)
  if (!targetGroup || targetGroup.kind !== 'group') return noop
  if (targetGroup.children.some((child) => child.rowId === fromId)) return noop

  const extracted = extractFromTree(tree, fromId)
  if (!extracted.moved || extracted.moved.kind === 'group') return noop
  const nextTree = insertIntoTree(extracted.nodes, extracted.moved, `${GROUP_CONTAINER_PREFIX}${groupId}`, -1)
  const split = splitUnifiedDeskTree(nextTree)
  return {
    changed: true,
    desks: split.desks,
    desksChanged: !sameDeskOrder(desks, split.desks),
    draftPlacements: split.draftPlacements,
  }
}

/** 临时条目原位转正：不管它在顶层还是在某个分组里，原地替换成正式会话引用。 */
export function promoteUnifiedDeskDraft(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  pendingChatIdRaw: unknown,
  rawRef: any,
): { desks: SessionDesks; added: boolean; draftPlacements: DeskDraftPlacement[] } {
  const pendingChatId = String(pendingChatIdRaw || '').trim()
  const chat = normalizeFavoriteChatRef(rawRef) as DeskChatRef | null
  if (!pendingChatId || !chat) {
    return {
      desks,
      added: false,
      draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
    }
  }
  const key = deskChatKey(chat)
  const alreadyPresent = !!key && deskAllRefs(desks).some((item) => deskChatKey(item) === key)
  const targetRowId = deskDraftRowId(pendingChatId)
  const chatNode: UnifiedDeskLeaf = { kind: 'chat', rowId: deskChatRowId(key), chat }

  const tree = buildUnifiedDeskTree(desks, drafts)
  let replaced = false
  const nextTree = tree.flatMap((node): UnifiedDeskNode[] => {
    if (node.kind === 'draft' && node.rowId === targetRowId) {
      replaced = true
      return alreadyPresent ? [] : [chatNode]
    }
    if (node.kind === 'group') {
      const nextChildren = node.children.flatMap((child): UnifiedDeskLeaf[] => {
        if (child.kind === 'draft' && child.rowId === targetRowId) {
          replaced = true
          return alreadyPresent ? [] : [chatNode]
        }
        return [child]
      })
      return [{ ...node, children: nextChildren }]
    }
    return [node]
  })

  if (!replaced && !alreadyPresent) {
    nextTree.push(chatNode)
  }

  const split = splitUnifiedDeskTree(nextTree)
  return {
    desks: split.desks,
    added: !alreadyPresent,
    draftPlacements: split.draftPlacements,
  }
}

/** 解散分组（统一版）：组内正式会话与临时条目按原顺序一并摊平到组原来的位置。 */
export function dissolveUnifiedDeskGroup(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  groupIdRaw: unknown,
): { desks: SessionDesks; changed: boolean; draftPlacements: DeskDraftPlacement[] } {
  const groupId = String(groupIdRaw || '').trim()
  const tree = buildUnifiedDeskTree(desks, drafts)
  const at = tree.findIndex((node) => node.kind === 'group' && node.group.id === groupId)
  if (at < 0) {
    return {
      desks,
      changed: false,
      draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
    }
  }
  const target = tree[at]
  if (target.kind !== 'group') {
    return {
      desks,
      changed: false,
      draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
    }
  }
  const nextTree = tree.slice()
  nextTree.splice(at, 1, ...target.children)
  const split = splitUnifiedDeskTree(nextTree)
  return { desks: split.desks, changed: true, draftPlacements: split.draftPlacements }
}

/** 预览解散 / 连成员移出时的数量：把组内临时条目也计入。 */
export function planUnifiedDeskGroupDisband(
  desks: SessionDesks | null | undefined,
  drafts: readonly DeskDraft[],
  groupIdRaw: unknown,
  mode: DeskGroupDisbandMode,
): DeskGroupDisbandPlan | null {
  const groupId = String(groupIdRaw || '').trim()
  if (!groupId) return null
  const group = findDeskGroup(desks, groupId)
  if (!group) return null
  const draftCount = drafts.filter((draft) => String(draft.groupId || '').trim() === groupId).length
  const total = group.chats.length + draftCount
  return {
    mode,
    groupId: group.id,
    groupName: group.name,
    leavingChats: mode === 'remove-with-chats' ? total : 0,
    keepingChats: mode === 'dissolve' ? total : 0,
  }
}

/** 连成员一起移出分组（统一版）：同步回报被一起移出的临时条目 id，供控制器丢弃对应草稿。 */
export function removeUnifiedDeskGroupWithChats(
  desks: SessionDesks,
  drafts: readonly DeskDraft[],
  groupIdRaw: unknown,
): {
  desks: SessionDesks
  changed: boolean
  removedDraftIds: string[]
  draftPlacements: DeskDraftPlacement[]
} {
  const groupId = String(groupIdRaw || '').trim()
  const tree = buildUnifiedDeskTree(desks, drafts)
  const at = tree.findIndex((node) => node.kind === 'group' && node.group.id === groupId)
  if (at < 0) {
    return {
      desks,
      changed: false,
      removedDraftIds: [],
      draftPlacements: drafts.map((d) => ({ pendingChatId: d.pendingChatId, groupId: d.groupId, order: d.order })),
    }
  }
  const target = tree[at]
  const removedDraftIds =
    target.kind === 'group'
      ? target.children.flatMap((child) => (child.kind === 'draft' ? [child.draft.pendingChatId] : []))
      : []
  const nextTree = tree.filter((_, index) => index !== at)
  const split = splitUnifiedDeskTree(nextTree)
  return {
    desks: split.desks,
    changed: true,
    removedDraftIds,
    draftPlacements: split.draftPlacements,
  }
}

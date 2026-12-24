import { describe, expect, it } from 'vitest'
import {
  deskChatKey,
  deskChatRowId,
  deskGroupRowId,
  normalizeDeskBoard,
  type DeskBoard,
} from './desks'
import type { DeskDraft } from './deskDrafts'
import {
  buildUnifiedDeskTree,
  deskDraftRowId,
  dissolveUnifiedDeskGroup,
  moveUnifiedDeskUnit,
  moveUnifiedDeskUnitToGroupEnd,
  nextDeskRootAppendOrder,
  planUnifiedDeskGroupDisband,
  promoteUnifiedDeskDraft,
  removeUnifiedDeskGroupWithChats,
  splitUnifiedDeskTree,
} from './deskUnified'

function chat(id: string) {
  return { targetKind: 'role' as const, targetId: 'role-a', roleId: '', chatId: id, addedAt: 1 }
}

function draft(id: string, overrides: Partial<DeskDraft> = {}): DeskDraft {
  return {
    pendingChatId: id,
    deskId: 'desk-default',
    targetKind: 'role',
    targetId: 'role-a',
    roleId: '',
    title: `草稿 ${id}`,
    addedAt: 10,
    groupId: '',
    order: 0,
    ...overrides,
  }
}

function describeTree(desks: DeskBoard, drafts: readonly DeskDraft[]): string[] {
  return buildUnifiedDeskTree(desks, drafts).map((node) => {
    if (node.kind === 'chat') return `chat:${node.chat.chatId}`
    if (node.kind === 'draft') return `draft:${node.draft.pendingChatId}`
    const members = node.children.map((c) => (c.kind === 'chat' ? `chat:${c.chat.chatId}` : `draft:${c.draft.pendingChatId}`))
    return `group:${node.group.id}[${members.join(',')}]`
  })
}

function applyPlacements(drafts: readonly DeskDraft[], placements: readonly { pendingChatId: string; groupId: string; order: number }[]) {
  const byId = new Map(placements.map((p) => [p.pendingChatId, p]))
  return drafts.map((d) => {
    const p = byId.get(d.pendingChatId)
    return p ? { ...d, groupId: p.groupId, order: p.order } : d
  })
}

describe('工作桌面统一树（正式条目、分组、临时草稿自由混排）', () => {
  it('双射往返：任意交错的正式条目、分组与多条临时草稿拆分再合并完全保序', () => {
    const desks = normalizeDeskBoard({
      items: [
        { type: 'chat', chat: chat('c1') },
        {
          type: 'group',
          group: { id: 'g1', name: '分组一', color: '', collapsed: false, chats: [chat('c2'), chat('c3')], createdAt: 1, updatedAt: 1 },
        },
        { type: 'chat', chat: chat('c4') },
      ],
    })
    const drafts = [
      draft('d1', { groupId: '', order: 0 }),
      draft('d2', { groupId: '', order: 2 }),
      draft('d3', { groupId: 'g1', order: 1 }),
      draft('d4', { groupId: '', order: 5 }),
    ]

    const before = describeTree(desks, drafts)
    expect(before).toEqual([
      'draft:d1',
      'chat:c1',
      'draft:d2',
      'group:g1[chat:c2,draft:d3,chat:c3]',
      'chat:c4',
      'draft:d4',
    ])

    const split = splitUnifiedDeskTree(buildUnifiedDeskTree(desks, drafts))
    const rebuiltDrafts = applyPlacements(drafts, split.draftPlacements)
    expect(describeTree(split.desks, rebuiltDrafts)).toEqual(before)
  })

  it('新临时条目默认追加在顶层末尾，且可自由拖到任意位置而无需改写后端', () => {
    const desks = normalizeDeskBoard({
      items: [
        { type: 'chat', chat: chat('c1') },
        { type: 'chat', chat: chat('c2') },
      ],
    })
    const d1 = draft('d1', { order: nextDeskRootAppendOrder(desks, []) })
    expect(describeTree(desks, [d1])).toEqual(['chat:c1', 'chat:c2', 'draft:d1'])

    const movedToTop = moveUnifiedDeskUnit(desks, [d1], deskDraftRowId('d1'), deskChatRowId(deskChatKey(chat('c1'))))
    expect(movedToTop.changed).toBe(true)
    expect(movedToTop.desksChanged).toBe(false)
    const draftsAfterTop = applyPlacements([d1], movedToTop.draftPlacements)
    expect(describeTree(movedToTop.desks, draftsAfterTop)).toEqual(['draft:d1', 'chat:c1', 'chat:c2'])

    const movedToMiddle = moveUnifiedDeskUnit(
      movedToTop.desks,
      draftsAfterTop,
      deskDraftRowId('d1'),
      deskChatRowId(deskChatKey(chat('c1'))),
    )
    expect(movedToMiddle.desksChanged).toBe(false)
    expect(describeTree(movedToMiddle.desks, applyPlacements(draftsAfterTop, movedToMiddle.draftPlacements))).toEqual([
      'chat:c1',
      'draft:d1',
      'chat:c2',
    ])
  })

  it('正式条目跨过临时条目换位时，同时更新持久化顺序与草稿位置', () => {
    const desks = normalizeDeskBoard({
      items: [
        { type: 'chat', chat: chat('c1') },
        { type: 'chat', chat: chat('c2') },
      ],
    })
    const drafts = [draft('d1', { order: 0 })]
    const moved = moveUnifiedDeskUnit(desks, drafts, deskChatRowId(deskChatKey(chat('c2'))), deskDraftRowId('d1'))
    expect(moved.changed).toBe(true)
    expect(moved.desksChanged).toBe(true)
    expect(describeTree(moved.desks, applyPlacements(drafts, moved.draftPlacements))).toEqual([
      'chat:c2',
      'draft:d1',
      'chat:c1',
    ])
  })

  it('临时条目可以拖进空分组、在分组内换位、拖出分组，并随分组在原位转正', () => {
    const desks = normalizeDeskBoard({
      items: [
        { type: 'chat', chat: chat('c1') },
        {
          type: 'group',
          group: { id: 'g1', name: '分组一', color: '', collapsed: false, chats: [], createdAt: 1, updatedAt: 1 },
        },
      ],
    })
    const d1 = draft('d1', { order: 2 })

    // 拖进空分组
    const intoGroup = moveUnifiedDeskUnitToGroupEnd(desks, [d1], deskDraftRowId('d1'), 'g1')
    expect(intoGroup.changed).toBe(true)
    expect(intoGroup.desksChanged).toBe(false)
    const draftsInGroup = applyPlacements([d1], intoGroup.draftPlacements)
    expect(describeTree(intoGroup.desks, draftsInGroup)).toEqual(['chat:c1', 'group:g1[draft:d1]'])

    // 在分组内发送首条消息转正 -> 留在分组 g1 内
    const promoted = promoteUnifiedDeskDraft(intoGroup.desks, draftsInGroup, 'd1', chat('real-9'))
    expect(promoted.added).toBe(true)
    expect(describeTree(promoted.desks, [])).toEqual(['chat:c1', 'group:g1[chat:real-9]'])

    // 也可以把草稿从分组拖回顶层最前
    const outOfGroup = moveUnifiedDeskUnit(
      intoGroup.desks,
      draftsInGroup,
      deskDraftRowId('d1'),
      deskChatRowId(deskChatKey(chat('c1'))),
    )
    expect(describeTree(outOfGroup.desks, applyPlacements(draftsInGroup, outOfGroup.draftPlacements))).toEqual([
      'draft:d1',
      'chat:c1',
      'group:g1[]',
    ])
  })

  it('解散分组与连成员移出分组时，组内临时条目同步摊平或一并统计移除', () => {
    const desks = normalizeDeskBoard({
      items: [
        { type: 'chat', chat: chat('c1') },
        {
          type: 'group',
          group: { id: 'g1', name: '分组一', color: '', collapsed: false, chats: [chat('c2')], createdAt: 1, updatedAt: 1 },
        },
      ],
    })
    const drafts = [draft('d1', { groupId: 'g1', order: 0 })]

    const plan = planUnifiedDeskGroupDisband(desks, drafts, 'g1', 'remove-with-chats')
    expect(plan?.leavingChats).toBe(2)

    const dissolved = dissolveUnifiedDeskGroup(desks, drafts, 'g1')
    expect(describeTree(dissolved.desks, applyPlacements(drafts, dissolved.draftPlacements))).toEqual([
      'chat:c1',
      'draft:d1',
      'chat:c2',
    ])

    const removed = removeUnifiedDeskGroupWithChats(desks, drafts, 'g1')
    expect(removed.removedDraftIds).toEqual(['d1'])
    expect(describeTree(removed.desks, [])).toEqual(['chat:c1'])

    // 分组不能被拖进另一个分组，压在草稿成员上时提升为顶层换位
    const twoGroups = normalizeDeskBoard({
      items: [
        { type: 'group', group: { id: 'g1', name: '一', color: '', collapsed: false, chats: [], createdAt: 1, updatedAt: 1 } },
        { type: 'group', group: { id: 'g2', name: '二', color: '', collapsed: false, chats: [], createdAt: 1, updatedAt: 1 } },
      ],
    })
    const dInG2 = [draft('d2', { groupId: 'g2', order: 0 })]
    const movedGroup = moveUnifiedDeskUnit(twoGroups, dInG2, deskGroupRowId('g1'), deskDraftRowId('d2'))
    expect(describeTree(movedGroup.desks, applyPlacements(dInG2, movedGroup.draftPlacements))).toEqual([
      'group:g2[draft:d2]',
      'group:g1[]',
    ])
  })
})

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DESK_ID,
  DEFAULT_DESK_NAME,
  activeDeskSpace,
  allDesksChatRefs,
  createDeskSpace,
  defaultSessionDesks,
  deskSpaceItemCount,
  moveChatRefBetweenDesks,
  moveGroupBetweenDesks,
  normalizeSessionDesks,
  planDeskSpaceDelete,
  removeChatByIdAcrossDesks,
  removeDeskSpace,
  removeTargetAcrossDesks,
  reorderDeskSpaces,
  resolveActiveDeskId,
  updateDeskItems,
  updateDeskSpace,
} from './deskSpaces'
import { addDeskRef } from './desks'
import type { DeskDraft } from './deskDrafts'

function chat(id: string, overrides: Partial<{ targetKind: 'role' | 'workspace'; targetId: string; roleId: string; addedAt: number }> = {}) {
  return {
    targetKind: overrides.targetKind ?? ('role' as const),
    targetId: overrides.targetId ?? 'role-a',
    roleId: overrides.roleId ?? '',
    chatId: id,
    addedAt: overrides.addedAt ?? 10,
  }
}

function draft(id: string, deskId: string, overrides: Partial<DeskDraft> = {}): DeskDraft {
  return {
    pendingChatId: id,
    deskId,
    targetKind: 'role',
    targetId: 'role-a',
    roleId: '',
    title: `草稿 ${id}`,
    addedAt: 20,
    groupId: '',
    order: 0,
    ...overrides,
  }
}

describe('多工作桌面容器（deskSpaces）', () => {
  it('空输入或缺失 desks 时保底生成 1 张默认桌面，且不保留旧单桌面格式兜底', () => {
    const empty = normalizeSessionDesks(null)
    expect(empty.desks).toHaveLength(1)
    expect(empty.desks[0].id).toBe(DEFAULT_DESK_ID)
    expect(empty.desks[0].name).toBe(DEFAULT_DESK_NAME)
    expect(empty.desks[0].items).toEqual([])

    // 业务层只认新版 desks 结构：传入旧单桌面 items 时不走旧格式兼容，直接回落默认空桌面。
    const fromLegacy = normalizeSessionDesks({ items: [{ type: 'chat', chat: chat('c1') }] })
    expect(fromLegacy.desks).toHaveLength(1)
    expect(fromLegacy.desks[0].items).toEqual([])
  })

  it('单桌面内严格去重，不同桌面允许同一会话共存，全局分组 ID 去重', () => {
    const normalized = normalizeSessionDesks({
      desks: [
        {
          id: 'desk-a',
          name: '开发桌面',
          color: '#2563eb',
          items: [
            { type: 'chat', chat: chat('c-shared') },
            { type: 'chat', chat: chat('c-shared') },
            {
              type: 'group',
              group: { id: 'g-1', name: '组一', color: '', collapsed: false, chats: [chat('c-1')], createdAt: 1, updatedAt: 1 },
            },
          ],
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'desk-b',
          name: '调研桌面',
          color: 'hsl(120, 58%, 58%)',
          items: [
            { type: 'chat', chat: chat('c-shared') },
            {
              type: 'group',
              group: { id: 'g-1', name: '撞ID的组', color: '', collapsed: false, chats: [chat('c-2')], createdAt: 2, updatedAt: 2 },
            },
          ],
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    })

    expect(normalized.desks).toHaveLength(2)
    expect(normalized.desks[0].items).toHaveLength(2)
    expect(normalized.desks[1].items).toHaveLength(1)
    expect(normalized.desks[1].items[0]).toMatchObject({ type: 'chat', chat: { chatId: 'c-shared' } })
  })

  it('激活桌面解析：偏好命中返回偏好，失效或为空确定性回落第一张', () => {
    const base = createDeskSpace(defaultSessionDesks(), { name: '第二桌面' }).desks
    const secondId = base.desks[1].id

    expect(resolveActiveDeskId(base, secondId)).toBe(secondId)
    expect(resolveActiveDeskId(base, 'deleted-desk')).toBe(base.desks[0].id)
    expect(resolveActiveDeskId(base, '')).toBe(base.desks[0].id)
    expect(activeDeskSpace(base, secondId).name).toBe('第二桌面')
  })

  it('新建、改名、换色、拖拽重排桌面', () => {
    const step1 = createDeskSpace(defaultSessionDesks())
    expect(step1.desks.desks).toHaveLength(2)
    expect(step1.created.name).toBe('桌面 1')
    expect(step1.created.color).not.toBe('')

    const step2 = createDeskSpace(step1.desks, { name: '专项排查', color: '#10b981' })
    expect(step2.created.name).toBe('专项排查')
    expect(step2.created.color).toBe('#10b981')

    const renamed = updateDeskSpace(step2.desks, step2.created.id, { name: '线上排查', color: '' })
    const found = renamed.desks.find((d) => d.id === step2.created.id)!
    expect(found.name).toBe('线上排查')
    expect(found.color).toBe('')

    // 把第 3 张拖到第 1 张位置
    const reordered = reorderDeskSpaces(renamed, step2.created.id, renamed.desks[0].id)
    expect(reordered.desks.map((d) => d.id)).toEqual([step2.created.id, DEFAULT_DESK_ID, step1.created.id])
  })

  it('路由单桌面运算：只替换目标桌面，未改动桌面保持原对象引用', () => {
    const { desks, created } = createDeskSpace(defaultSessionDesks(), { name: '桌面二' })
    const untouchedBefore = desks.desks[0]

    const updated = updateDeskItems(desks, created.id, (board) => addDeskRef(board, chat('c-1')).desks)
    expect(updated.desks[0]).toBe(untouchedBefore)
    expect(updated.desks[1].items).toHaveLength(1)
  })

  it('删除桌面护栏：仅剩 1 张禁止删除；删非空桌面精确计算会话与草稿数及相邻回落桌面', () => {
    const onlyOne = defaultSessionDesks()
    const planOne = planDeskSpaceDelete(onlyOne, [], DEFAULT_DESK_ID)
    expect(planOne?.canDelete).toBe(false)
    expect(removeDeskSpace(onlyOne, [], DEFAULT_DESK_ID).changed).toBe(false)

    const { desks: two, created: second } = createDeskSpace(onlyOne, { name: '临时项目' })
    const populated = updateDeskItems(two, second.id, () => ({
      items: [
        { type: 'chat', chat: chat('c-1') },
        {
          type: 'group',
          group: { id: 'g-1', name: '组', color: '', collapsed: false, chats: [chat('c-2')], createdAt: 1, updatedAt: 1 },
        },
      ],
    }))
    const drafts = [draft('d-1', second.id), draft('d-keep', DEFAULT_DESK_ID)]

    expect(deskSpaceItemCount(populated.desks[1], drafts)).toBe(3)

    const plan = planDeskSpaceDelete(populated, drafts, second.id)
    expect(plan).toEqual({
      deskId: second.id,
      deskName: '临时项目',
      leavingChats: 2,
      leavingDrafts: 1,
      totalLeaving: 3,
      canDelete: true,
      nextActiveDeskId: DEFAULT_DESK_ID,
    })

    const removed = removeDeskSpace(populated, drafts, second.id)
    expect(removed.changed).toBe(true)
    expect(removed.desks.desks).toHaveLength(1)
    expect(removed.nextActiveDeskId).toBe(DEFAULT_DESK_ID)
    expect(removed.removedDraftIds).toEqual(['d-1'])
  })

  it('跨桌面移动单条会话：支持从顶层或分组内移出，目标已存在时不吞源数据', () => {
    const { desks: two, created: deskB } = createDeskSpace(defaultSessionDesks(), { name: '桌面 B' })
    let state = updateDeskItems(two, DEFAULT_DESK_ID, () => ({
      items: [
        { type: 'chat', chat: chat('c-top') },
        {
          type: 'group',
          group: { id: 'g-1', name: '组', color: '', collapsed: false, chats: [chat('c-in-group')], createdAt: 1, updatedAt: 1 },
        },
      ],
    }))
    state = updateDeskItems(state, deskB.id, () => ({
      items: [{ type: 'chat', chat: chat('c-dup') }],
    }))
    state = updateDeskItems(state, DEFAULT_DESK_ID, (board) => addDeskRef(board, chat('c-dup')).desks)

    // 从分组内搬到桌面 B
    const moved = moveChatRefBetweenDesks(state, DEFAULT_DESK_ID, deskB.id, chat('c-in-group'))
    expect(moved.moved).toBe(true)
    expect(moved.alreadyInTarget).toBe(false)
    expect(moved.desks.desks[0].items[1].type === 'group' && moved.desks.desks[0].items[1].group.chats).toEqual([])
    expect(moved.desks.desks[1].items.map((it) => (it.type === 'chat' ? it.chat.chatId : ''))).toEqual([
      'c-dup',
      'c-in-group',
    ])

    // 目标桌面已有 c-dup：拒绝并保留原状态
    const blocked = moveChatRefBetweenDesks(moved.desks, DEFAULT_DESK_ID, deskB.id, chat('c-dup'))
    expect(blocked.moved).toBe(false)
    expect(blocked.alreadyInTarget).toBe(true)
    expect(blocked.desks).toBe(moved.desks)
  })

  it('跨桌面移动分组：连带组内正式会话与临时草稿一起搬家，并自动跳过目标已存在的重复会话', () => {
    const { desks: two, created: deskB } = createDeskSpace(defaultSessionDesks(), { name: '桌面 B' })
    let state = updateDeskItems(two, DEFAULT_DESK_ID, () => ({
      items: [
        {
          type: 'group',
          group: {
            id: 'g-move',
            name: '打包搬走',
            color: '#f59e0b',
            collapsed: false,
            chats: [chat('c-1'), chat('c-dup')],
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
    }))
    state = updateDeskItems(state, deskB.id, () => ({
      items: [{ type: 'chat', chat: chat('c-dup') }],
    }))
    const drafts = [
      draft('d-in-group', DEFAULT_DESK_ID, { groupId: 'g-move', order: 1 }),
      draft('d-root', DEFAULT_DESK_ID, { groupId: '', order: 0 }),
    ]

    const moved = moveGroupBetweenDesks(state, drafts, DEFAULT_DESK_ID, deskB.id, 'g-move')
    expect(moved.moved).toBe(true)
    expect(moved.skippedDuplicateChats).toBe(1)
    expect(moved.desks.desks[0].items).toEqual([])
    expect(moved.desks.desks[1].items).toHaveLength(2)
    const movedGroup = moved.desks.desks[1].items[1]
    expect(movedGroup.type).toBe('group')
    if (movedGroup.type === 'group') {
      expect(movedGroup.group.id).toBe('g-move')
      expect(movedGroup.group.chats.map((c) => c.chatId)).toEqual(['c-1'])
    }
    expect(moved.draftPlacements).toEqual([
      { pendingChatId: 'd-in-group', deskId: deskB.id, groupId: 'g-move', order: 1 },
    ])
  })

  it('删除原会话或目标时横扫全部桌面清净引用', () => {
    const { desks: two, created: deskB } = createDeskSpace(defaultSessionDesks(), { name: '桌面 B' })
    let state = updateDeskItems(two, DEFAULT_DESK_ID, () => ({
      items: [
        { type: 'chat', chat: chat('c-shared') },
        { type: 'chat', chat: chat('c-ws', { targetKind: 'workspace', targetId: 'ws-1', roleId: 'role-b' }) },
      ],
    }))
    state = updateDeskItems(state, deskB.id, () => ({
      items: [
        { type: 'chat', chat: chat('c-shared') },
        {
          type: 'group',
          group: {
            id: 'g-1',
            name: '组',
            color: '',
            collapsed: false,
            chats: [chat('c-ws2', { targetKind: 'workspace', targetId: 'ws-1', roleId: 'role-b' })],
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
    }))

    expect(allDesksChatRefs(state)).toHaveLength(4)

    const afterChatDelete = removeChatByIdAcrossDesks(state, 'c-shared')
    expect(allDesksChatRefs(afterChatDelete).map((r) => r.chatId)).toEqual(['c-ws', 'c-ws2'])

    const afterTargetDelete = removeTargetAcrossDesks(afterChatDelete, 'workspace', 'ws-1')
    expect(allDesksChatRefs(afterTargetDelete)).toEqual([])
  })
})

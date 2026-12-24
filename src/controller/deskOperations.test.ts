import { beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshScopes } from '../domain/uiRefreshScope'
import { deskChatRowId, deskFlatRefs } from '../domain/desks'
import { activeDeskSpace, defaultSessionDesks, DEFAULT_DESK_ID } from '../domain/deskSpaces'
import { addDeskDraft, findDeskDraftByPending, getDeskDraftsForDesk, resetDeskDrafts } from '../domain/deskDrafts'
import { createDeskOperations } from './deskOperations'

function setup(desks: any = defaultSessionDesks(), activeDeskId = DEFAULT_DESK_ID) {
  const state: any = { data: { desks, ui: { activeDeskId } } }
  const emitScope = vi.fn()
  const save = vi.fn(async () => {})
  const savePreferences = vi.fn(async () => {})
  const showToast = vi.fn()
  const onDiscardPendingChats = vi.fn()
  const ops = createDeskOperations({
    getState: () => state,
    save,
    savePreferences,
    emitScope,
    showToast,
    onDiscardPendingChats,
  })
  return { state, emitScope, save, savePreferences, showToast, onDiscardPendingChats, ops }
}

describe('工作桌面动作（多桌面 + 本地视角偏好）', () => {
  beforeEach(() => {
    resetDeskDrafts()
  })

  it('添加后落入当前激活桌面，写回后端并只通知 entities:desks', async () => {
    const h = setup()

    expect(await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')).toBe(true)

    const current = activeDeskSpace(h.state.data.desks, h.state.data.ui.activeDeskId)
    expect(deskFlatRefs(current).map((it: any) => it.chatId)).toEqual(['chat-1'])
    expect(h.save).toHaveBeenCalledTimes(1)
    expect(h.emitScope.mock.calls.every((call) => call[0] === refreshScopes.entities('desks'))).toBe(true)
  })

  it('同桌面重复添加只提示不写盘；切到另一张桌面后同一会话可共存', async () => {
    const h = setup()
    await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')
    h.save.mockClear()
    h.showToast.mockClear()

    expect(await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')).toBe(false)
    expect(h.save).not.toHaveBeenCalled()
    expect(h.showToast).toHaveBeenCalledTimes(1)

    // 新建桌面并自动切换过去，再次加入同一会话应成功共存
    expect(await h.ops.createDesk({ name: '调研桌面' })).toBe(true)
    const secondId = h.state.data.ui.activeDeskId
    expect(secondId).not.toBe(DEFAULT_DESK_ID)
    expect(await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')).toBe(true)
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, secondId)).map((it) => it.chatId)).toEqual(['chat-1'])
  })

  it('切换桌面仅走客户端本地偏好，不触发后端写盘', async () => {
    const h = setup()
    await h.ops.createDesk({ name: '桌面二' })
    h.save.mockClear()
    h.savePreferences.mockClear()
    h.emitScope.mockClear()

    expect(await h.ops.setActiveDesk(DEFAULT_DESK_ID)).toBe(true)

    expect(h.state.data.ui.activeDeskId).toBe(DEFAULT_DESK_ID)
    expect(h.save).not.toHaveBeenCalled()
    expect(h.savePreferences).toHaveBeenCalledTimes(1)
    expect(h.emitScope).toHaveBeenCalledWith(refreshScopes.entities('desks'))
  })

  it('移除与换位落在当前激活桌面，跨桌面移动会话与分组写盘同步草稿归属', async () => {
    const h = setup()
    await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')
    await h.ops.addChatToDesk('workspace', 'ws-1', 'role-b', 'chat-2')
    await h.ops.moveDeskUnit(
      deskChatRowId('workspace::ws-1::role-b::chat-2'),
      deskChatRowId('role::role-a::::chat-1'),
    )
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID)).map((it) => it.chatId)).toEqual([
      'chat-2',
      'chat-1',
    ])

    await h.ops.createDesk({ name: '目标桌面' })
    const deskBId = h.state.data.ui.activeDeskId
    await h.ops.setActiveDesk(DEFAULT_DESK_ID)

    // 把 chat-2 从默认桌面搬到目标桌面
    expect(await h.ops.moveChatToDesk('workspace', 'ws-1', 'role-b', 'chat-2', deskBId)).toBe(true)
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID)).map((it) => it.chatId)).toEqual(['chat-1'])
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, deskBId)).map((it) => it.chatId)).toEqual(['chat-2'])

    // 在默认桌面建分组并放草稿，再把整个分组搬到目标桌面
    await h.ops.createDeskGroup()
    const groupItem = activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID).items.find((it) => it.type === 'group')!
    const groupId = groupItem.type === 'group' ? groupItem.group.id : ''
    addDeskDraft({ pendingChatId: 'draft-g', deskId: DEFAULT_DESK_ID, targetKind: 'role', targetId: 'role-a', groupId, order: 0 })

    expect(await h.ops.moveGroupToDesk(groupId, deskBId)).toBe(true)
    expect(getDeskDraftsForDesk(DEFAULT_DESK_ID)).toEqual([])
    expect(getDeskDraftsForDesk(deskBId).map((d) => d.pendingChatId)).toEqual(['draft-g'])
  })

  it('跨桌面草稿转正：在桌面 A 建草稿后切到桌面 B，发送转正仍落回桌面 A 原位', async () => {
    const h = setup()
    await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')
    addDeskDraft({ pendingChatId: 'draft-a', deskId: DEFAULT_DESK_ID, targetKind: 'role', targetId: 'role-a', order: 0 })

    // 切去新桌面 B
    await h.ops.createDesk({ name: '桌面 B' })
    const deskBId = h.state.data.ui.activeDeskId
    expect(deskBId).not.toBe(DEFAULT_DESK_ID)

    // 触发桌面 A 草稿转正
    expect(await h.ops.promoteDeskDraft('draft-a', 'chat-real')).toBe(true)

    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID)).map((it) => it.chatId)).toEqual([
      'chat-real',
      'chat-1',
    ])
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, deskBId))).toEqual([])
    expect(findDeskDraftByPending('draft-a')).toBeNull()
  })

  it('删除当前桌面时丢弃该桌面草稿、切向相邻桌面并存偏好；最后一张禁止删除', async () => {
    const h = setup()
    expect(await h.ops.deleteDesk(DEFAULT_DESK_ID)).toBe(false)

    await h.ops.createDesk({ name: '临时桌面' })
    const tempId = h.state.data.ui.activeDeskId
    addDeskDraft({ pendingChatId: 'draft-temp', deskId: tempId, targetKind: 'role', targetId: 'role-a' })

    expect(await h.ops.deleteDesk(tempId)).toBe(true)
    expect(h.state.data.desks.desks).toHaveLength(1)
    expect(h.state.data.ui.activeDeskId).toBe(DEFAULT_DESK_ID)
    expect(h.onDiscardPendingChats).toHaveBeenCalledWith(['draft-temp'])
    expect(findDeskDraftByPending('draft-temp')).toBeNull()
  })

  it('会话或目标删除时横扫全部桌面清净引用', async () => {
    const h = setup()
    await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')
    await h.ops.createDesk({ name: '桌面二' })
    const desk2Id = h.state.data.ui.activeDeskId
    await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')
    await h.ops.addChatToDesk('workspace', 'ws-1', 'role-b', 'chat-2')

    await h.ops.cleanupDeskRefsByChatId('chat-1')
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID))).toEqual([])
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, desk2Id)).map((it) => it.chatId)).toEqual(['chat-2'])

    await h.ops.cleanupDeskRefsForTarget('workspace', 'ws-1')
    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, desk2Id))).toEqual([])
  })

  it('写后端失败时界面不生效：既不加条目，也不发通知', async () => {
    const h = setup()
    h.save.mockRejectedValueOnce(new Error('保存失败'))

    expect(await h.ops.addChatToDesk('role', 'role-a', '', 'chat-1')).toBe(false)

    expect(deskFlatRefs(activeDeskSpace(h.state.data.desks, DEFAULT_DESK_ID))).toEqual([])
    expect(h.emitScope).not.toHaveBeenCalled()
    expect(h.showToast).toHaveBeenCalledTimes(1)
  })
})

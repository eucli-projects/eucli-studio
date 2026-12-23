import { describe, expect, it, vi } from 'vitest'
import { createChatOperationsShared } from './chatOperationsShared'
import { createChatNavigationActions } from './actions/chatNavigationActions'
import { createPendingChatEntry, registerPendingChat } from '../domain/pendingChat'
import { addDeskDraft, resetDeskDrafts } from '../domain/deskDrafts'
import { setActiveComposerInput } from '../domain/sessionComposerDrafts'

function createHarness() {
  const state: any = {
    data: {
      roles: [],
      workspaces: [],
      chatsByRole: {
        'role-a': {
          activeChatId: 'old-chat',
          chatMetas: [{ id: 'old-chat', title: '旧会话' }],
          chats: [],
        },
      },
      chatsByWorkspace: {},
      ui: { activeTargetKind: 'role', activeRoleId: 'role-a', activeWorkspaceId: '' },
    },
    draft: { activeTargetKind: 'role', activeRoleId: 'role-a', activeWorkspaceId: '' },
    pendingChat: { roleId: 'role-a', chat: { id: 'draft-chat', title: '新聊天', messages: [] } },
  }
  const persistActiveChatSelection = vi.fn(async () => {})
  const shared = createChatOperationsShared({
    getState: () => state,
    emitScope: () => {},
    scrollToBottomSoon: () => {},
    readImageFileAsDataUrl: async () => '',
    persistActiveChatSelection,
  })
  return { state, shared, persistActiveChatSelection }
}

describe('pending 会话落成真实会话后的偏好持久化', () => {
  it('草稿发送成功：本地切到新会话，并走与普通点击相同的偏好写入', async () => {
    const harness = createHarness()
    const box = harness.state.data.chatsByRole['role-a']
    const metasBefore = box.chatMetas

    const activated = await harness.shared.activateResolvedPendingSelection('role', 'role-a', 'new-real-chat', 'draft-chat')

    expect(activated).toBe(true)
    expect(box.activeChatId).toBe('new-real-chat')
    expect(harness.state.pendingChat).toBeNull()
    expect(harness.persistActiveChatSelection).toHaveBeenCalledTimes(1)
    expect(harness.persistActiveChatSelection).toHaveBeenCalledWith('role', 'role-a', 'new-real-chat')
    // 只收口选择事实：列表事实不参与这次写入。
    expect(box.chatMetas).toBe(metasBefore)
  })

  it('重复的 run 事件不会重复写偏好', async () => {
    const harness = createHarness()

    expect(await harness.shared.activateResolvedPendingSelection('role', 'role-a', 'new-real-chat', 'draft-chat')).toBe(true)
    expect(await harness.shared.activateResolvedPendingSelection('role', 'role-a', 'new-real-chat', 'draft-chat')).toBe(false)

    expect(harness.persistActiveChatSelection).toHaveBeenCalledTimes(1)
  })

  it('未发送临时会话切去别的正式会话后，仍可点回并恢复输入草稿', () => {
    resetDeskDrafts()
    const state: any = {
      data: {
        roles: [{ id: 'role-a', name: '甲' }, { id: 'role-b', name: '乙' }],
        workspaces: [],
        chatsByRole: {
          'role-a': { activeChatId: 'old-chat', chatMetas: [{ id: 'old-chat', title: '旧会话' }], chats: [] },
          'role-b': { activeChatId: 'b-chat', chatMetas: [{ id: 'b-chat', title: '乙会话' }], chats: [] },
        },
        chatsByWorkspace: {},
        ui: { activeTargetKind: 'role', activeRoleId: 'role-a', activeWorkspaceId: '' },
      },
      draft: { activeTargetKind: 'role', activeRoleId: 'role-a', activeWorkspaceId: '', input: '', images: [] },
      sessionComposerDrafts: {},
      activeSessionComposerDraftKey: '',
      pendingChatsById: {},
      activePendingChatId: '',
      pendingChat: null,
      pendingWorkspaceChat: null,
    }

    const pending = createPendingChatEntry('role', 'role-a', '新聊天', undefined, 'draft-keep-1')!
    registerPendingChat(state, pending, { activate: true })
    addDeskDraft({ pendingChatId: 'draft-keep-1', targetKind: 'role', targetId: 'role-a', title: '新聊天' })
    setActiveComposerInput(state, '还没发出去的内容')

    const nav = createChatNavigationActions({
      state,
      emitScope: vi.fn(),
      saveMeta: vi.fn(async () => {}),
      ensureActiveChatLoaded: vi.fn(async () => null),
      ensureChatsBoxBare: (rid) => state.data.chatsByRole[rid],
      setActiveWorkspace: vi.fn(),
      setWorkspaceRole: vi.fn(),
      createChatForActiveTarget: vi.fn(),
      pickChatForActiveTarget: vi.fn(),
      pickDraftImages: vi.fn(),
      addDraftImagesFromFiles: vi.fn(),
    })

    // 切去别的角色会话，临时会话退出激活态但保留在注册表与工作桌面
    nav.setActiveRole('role-b')
    expect(state.pendingChat).toBeNull()
    expect(state.draft.input).toBe('')

    // 点回工作桌面上的临时会话：重新激活并恢复未发送的输入内容
    expect(nav.openPendingChat('draft-keep-1')).toBe(true)
    expect(state.pendingChat?.chat?.id).toBe('draft-keep-1')
    expect(state.draft.activeRoleId).toBe('role-a')
    expect(state.draft.input).toBe('还没发出去的内容')
    resetDeskDrafts()
  })
})

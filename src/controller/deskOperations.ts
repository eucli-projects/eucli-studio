import { refreshScopes } from '../domain/uiRefreshScope'
import {
  addDeskRef,
  collapseAllDeskGroups as collapseAllGroups,
  createDeskGroup as addDeskGroup,
  removeDeskRef,
  toggleDeskGroupCollapsed as toggleGroupCollapsed,
  updateDeskGroup as patchDeskGroup,
  type DeskBoard,
} from '../domain/desks'
import {
  ACTIVE_DESK_UI_KEY,
  activeDeskSpace,
  createDeskSpace,
  defaultSessionDesks,
  findDeskSpace,
  moveChatRefBetweenDesks,
  moveGroupBetweenDesks,
  normalizeSessionDesks,
  removeChatByIdAcrossDesks,
  removeDeskSpace,
  removeTargetAcrossDesks,
  reorderDeskSpaces,
  resolveActiveDeskId,
  updateDeskItems,
  updateDeskSpace,
  type SessionDesks,
} from '../domain/deskSpaces'
import {
  applyDeskDraftPlacements,
  findDeskDraftByPending,
  getDeskDrafts,
  getDeskDraftsForDesk,
  removeDeskDraft,
  removeDeskDraftsByIds,
} from '../domain/deskDrafts'
import {
  dissolveUnifiedDeskGroup,
  moveUnifiedDeskUnit,
  moveUnifiedDeskUnitToGroupEnd,
  promoteUnifiedDeskDraft,
  removeUnifiedDeskGroupWithChats,
} from '../domain/deskUnified'
import type { AiChatShowToast } from '../gateway/capabilities'

// 工作桌面的动作：与收藏夹同构——读当前数据 → 在副本上改 → 写回后端通道 → 成功才生效。
//
// 职责边界：
//   - 全部桌面的定义与条目清单（SessionDesks）存后端 sessions/desks.json；
//   - 「当前正在看哪张桌面」（data.ui.activeDeskId）属于客户端视角偏好，走本地偏好通道，
//     切换零网络往返、多窗口互不打架；
//   - 临时草稿（DeskDraft）记住出生时所属桌面，转正时精准落回原归属桌面，切走不串台。
export function createDeskOperations(deps: {
  getState: () => any
  save: (desks?: any) => Promise<void>
  savePreferences?: () => Promise<any>
  emitScope: (scope: string) => void
  showToast?: AiChatShowToast
  onDiscardPendingChats?: (pendingChatIds: string[]) => void
}) {
  const { getState, save, savePreferences, emitScope, showToast, onDiscardPendingChats } = deps

  // 桌面是 entities:desks 域：清单变化与切换桌面统一通知这个地址。
  function emitDesks() {
    emitScope(refreshScopes.entities('desks'))
  }

  function currentDesks(): SessionDesks | null {
    const data = getState().data
    if (!data) return null
    return normalizeSessionDesks(data.desks ?? defaultSessionDesks())
  }

  function currentActiveDeskId(desks: SessionDesks): string {
    const data = getState().data
    return resolveActiveDeskId(desks, data?.ui?.[ACTIVE_DESK_UI_KEY])
  }

  function setLocalActiveDeskId(deskId: string) {
    const data = getState().data
    if (!data) return
    if (!data.ui || typeof data.ui !== 'object') data.ui = {}
    data.ui[ACTIVE_DESK_UI_KEY] = deskId
  }

  function persistActiveDeskPreference() {
    if (!savePreferences) return
    void Promise.resolve(savePreferences()).catch((error: any) => {
      showToast?.(String(error?.message || error || '保存当前桌面偏好失败'), { kind: 'error' })
    })
  }

  function snapshotDraftPlacementsForDesk(deskId: string) {
    return getDeskDraftsForDesk(deskId).map((draft) => ({
      pendingChatId: draft.pendingChatId,
      deskId: draft.deskId,
      groupId: draft.groupId,
      order: draft.order,
    }))
  }

  /**
   * 写回后端。
   *
   * optimistic 用于拖拽这类「手已经松开、画面必须立刻到位」的动作：
   * 先写内存再落盘，落盘失败连同界面一起回滚。
   * 其余动作仍然等落盘成功才生效，避免写失败时界面凭空多出一条。
   */
  async function commit(next: SessionDesks, okText?: string, options?: { optimistic?: boolean }): Promise<boolean> {
    const data = getState().data
    if (!data) return false
    const previous = data.desks
    if (options?.optimistic) {
      data.desks = next
      emitDesks()
    }
    try {
      await save(next)
    } catch (error: any) {
      if (options?.optimistic) {
        data.desks = previous
        emitDesks()
      }
      showToast?.(String(error?.message || error || '保存工作桌面失败'), { kind: 'error' })
      return false
    }
    if (!options?.optimistic) {
      data.desks = next
      emitDesks()
    }
    if (okText) showToast?.(okText, { kind: 'success' })
    return true
  }

  function updateActiveBoard(desks: SessionDesks, updater: (board: DeskBoard) => DeskBoard): SessionDesks {
    const deskId = currentActiveDeskId(desks)
    return updateDeskItems(desks, deskId, updater)
  }

  return {
    // ---- 多桌面视角切换与桌面管理 ----
    setActiveDesk: async (deskId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const target = findDeskSpace(desks, deskId)
      if (!target) return false
      const previousId = currentActiveDeskId(desks)
      if (previousId === target.id) return true
      setLocalActiveDeskId(target.id)
      emitDesks()
      persistActiveDeskPreference()
      return true
    },
    createDesk: async (input?: { name?: string; color?: string }) => {
      const desks = currentDesks()
      if (!desks) return false
      const { desks: next, created } = createDeskSpace(desks, input)
      const ok = await commit(next)
      if (!ok) return false
      setLocalActiveDeskId(created.id)
      emitDesks()
      persistActiveDeskPreference()
      return true
    },
    renameDesk: async (deskId: any, name: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateDeskSpace(desks, deskId, { name: String(name ?? '') })
      if (next === desks) return true
      return commit(next)
    },
    setDeskColor: async (deskId: any, color: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateDeskSpace(desks, deskId, { color: String(color ?? '') })
      if (next === desks) return true
      return commit(next)
    },
    reorderDesks: async (activeDeskId: any, overDeskId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = reorderDeskSpaces(desks, activeDeskId, overDeskId)
      if (next === desks) return true
      return commit(next, undefined, { optimistic: true })
    },
    deleteDesk: async (deskId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const activeId = currentActiveDeskId(desks)
      const result = removeDeskSpace(desks, getDeskDrafts(), deskId)
      if (!result.changed) return false
      const ok = await commit(result.desks)
      if (!ok) return false
      if (result.removedDraftIds.length) {
        removeDeskDraftsByIds(result.removedDraftIds)
        onDiscardPendingChats?.(result.removedDraftIds)
      }
      if (activeId === String(deskId || '').trim()) {
        setLocalActiveDeskId(result.nextActiveDeskId)
        persistActiveDeskPreference()
      }
      emitDesks()
      return true
    },

    // ---- 跨桌面搬运 ----
    moveChatToDesk: async (targetKind: any, targetId: any, roleId: any, chatId: any, toDeskId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const fromDeskId = currentActiveDeskId(desks)
      const targetDesk = findDeskSpace(desks, toDeskId)
      if (!targetDesk || targetDesk.id === fromDeskId) return false
      const result = moveChatRefBetweenDesks(desks, fromDeskId, targetDesk.id, {
        targetKind: targetKind === 'workspace' ? 'workspace' : 'role',
        targetId: String(targetId || '').trim(),
        roleId: targetKind === 'workspace' ? String(roleId || '').trim() : '',
        chatId: String(chatId || '').trim(),
        addedAt: Date.now(),
      })
      if (result.alreadyInTarget) {
        showToast?.(`「${targetDesk.name}」已经有这个会话了`, { kind: 'info' })
        return false
      }
      if (!result.moved) return false
      return commit(result.desks, `已移至「${targetDesk.name}」`)
    },
    moveGroupToDesk: async (groupId: any, toDeskId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const fromDeskId = currentActiveDeskId(desks)
      const targetDesk = findDeskSpace(desks, toDeskId)
      if (!targetDesk || targetDesk.id === fromDeskId) return false
      const result = moveGroupBetweenDesks(desks, getDeskDrafts(), fromDeskId, targetDesk.id, groupId)
      if (!result.moved) return false
      const ok = await commit(
        result.desks,
        result.skippedDuplicateChats > 0
          ? `已移至「${targetDesk.name}」（已跳过 ${result.skippedDuplicateChats} 条重复会话）`
          : `已移至「${targetDesk.name}」`,
      )
      if (!ok) return false
      if (result.draftPlacements.length) {
        applyDeskDraftPlacements(result.draftPlacements)
        emitDesks()
      }
      return true
    },

    // ---- 当前激活桌面内的会话条目操作 ----
    addChatToDesk: async (
      targetKind: any,
      targetId: any,
      roleId: any,
      chatId: any,
      index?: any,
      options?: { silent?: boolean; silentIfExists?: boolean },
    ) => {
      const desks = currentDesks()
      if (!desks) return false
      const activeId = currentActiveDeskId(desks)
      const board = activeDeskSpace(desks, activeId)
      const result = addDeskRef(
        board,
        { targetKind, targetId, roleId, chatId, addedAt: Date.now() },
        typeof index === 'number' ? index : undefined,
      )
      if (!result.added) {
        if (!options?.silent && !options?.silentIfExists) {
          showToast?.('这个会话已经在当前桌面上了', { kind: 'info' })
        }
        return false
      }
      const next = updateDeskItems(desks, activeId, () => result.desks)
      return commit(next, options?.silent ? undefined : '已添加到工作桌面')
    },
    removeChatFromDesk: async (targetKind: any, targetId: any, roleId: any, chatId: any) => {
      const desks = currentDesks()
      if (!desks) return
      const next = updateActiveBoard(desks, (board) => removeDeskRef(board, { targetKind, targetId, roleId, chatId }))
      if (next === desks) return
      await commit(next)
    },

    // ---- 顺序：唯一入口。顶层换位、临时条目自由拖拽、进出分组、组内换序都是它。
    moveDeskUnit: async (activeUnitId: any, overUnitId: any) => {
      const desks = currentDesks()
      if (!desks) return
      const activeId = currentActiveDeskId(desks)
      const board = activeDeskSpace(desks, activeId)
      const previousPlacements = snapshotDraftPlacementsForDesk(activeId)
      const result = moveUnifiedDeskUnit(
        board,
        getDeskDraftsForDesk(activeId),
        String(activeUnitId || ''),
        String(overUnitId || ''),
      )
      if (!result.changed) return
      applyDeskDraftPlacements(result.draftPlacements)
      if (!result.desksChanged) return
      const next = updateDeskItems(desks, activeId, () => result.desks)
      const ok = await commit(next, undefined, { optimistic: true })
      if (!ok) applyDeskDraftPlacements(previousPlacements)
    },

    // 放进某个分组的末尾：空分组没有成员可压，正式条目与临时条目共用这一条落点路径。
    moveDeskUnitToGroupEnd: async (activeUnitId: any, groupId: any) => {
      const desks = currentDesks()
      if (!desks) return
      const activeId = currentActiveDeskId(desks)
      const board = activeDeskSpace(desks, activeId)
      const previousPlacements = snapshotDraftPlacementsForDesk(activeId)
      const result = moveUnifiedDeskUnitToGroupEnd(
        board,
        getDeskDraftsForDesk(activeId),
        String(activeUnitId || ''),
        String(groupId || ''),
      )
      if (!result.changed) return
      applyDeskDraftPlacements(result.draftPlacements)
      if (!result.desksChanged) return
      const next = updateDeskItems(desks, activeId, () => result.desks)
      const ok = await commit(next, undefined, { optimistic: true })
      if (!ok) applyDeskDraftPlacements(previousPlacements)
    },

    // ---- 分组：新建 / 改名 / 换色 / 折叠 / 两种解散 ----
    createDeskGroup: async () => {
      const desks = currentDesks()
      if (!desks) return false
      return commit(updateActiveBoard(desks, (board) => addDeskGroup(board)))
    },
    renameDeskGroup: async (groupId: any, name: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateActiveBoard(desks, (board) => patchDeskGroup(board, groupId, { name: String(name ?? '') }))
      if (next === desks) return true
      return commit(next)
    },
    setDeskGroupColor: async (groupId: any, color: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateActiveBoard(desks, (board) => patchDeskGroup(board, groupId, { color: String(color ?? '') }))
      if (next === desks) return true
      return commit(next)
    },
    toggleDeskGroupCollapsed: async (groupId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateActiveBoard(desks, (board) => toggleGroupCollapsed(board, groupId))
      if (next === desks) return true
      return commit(next)
    },
    // 一键收起：只写折叠标记；已经全部收起时不碰存储。
    collapseAllDeskGroups: async () => {
      const desks = currentDesks()
      if (!desks) return false
      const next = updateActiveBoard(desks, (board) => collapseAllGroups(board))
      if (next === desks) return true
      return commit(next)
    },
    // 仅解散：组没了，组内正式会话与临时条目都按原顺序摊平到组原来的位置。
    dissolveDeskGroup: async (groupId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const activeId = currentActiveDeskId(desks)
      const board = activeDeskSpace(desks, activeId)
      const result = dissolveUnifiedDeskGroup(board, getDeskDraftsForDesk(activeId), groupId)
      if (!result.changed) return false
      const next = updateDeskItems(desks, activeId, () => result.desks)
      const ok = await commit(next)
      if (!ok) return false
      applyDeskDraftPlacements(result.draftPlacements)
      return true
    },
    // 连成员一起移出桌面：组内正式会话与临时条目一并移出。
    removeDeskGroupWithChats: async (groupId: any) => {
      const desks = currentDesks()
      if (!desks) return false
      const activeId = currentActiveDeskId(desks)
      const board = activeDeskSpace(desks, activeId)
      const result = removeUnifiedDeskGroupWithChats(board, getDeskDraftsForDesk(activeId), groupId)
      if (!result.changed) return false
      const next = updateDeskItems(desks, activeId, () => result.desks)
      const ok = await commit(next)
      if (!ok) return false
      if (result.removedDraftIds.length) {
        removeDeskDraftsByIds(result.removedDraftIds)
        onDiscardPendingChats?.(result.removedDraftIds)
      }
      applyDeskDraftPlacements(result.draftPlacements)
      return true
    },

    // 临时条目转正：按草稿出生时归属的桌面与位置原位替换成正式引用，切去别的桌面也不串台。
    promoteDeskDraft: async (pendingChatId: any, chatId: any) => {
      const draft = findDeskDraftByPending(pendingChatId)
      if (!draft) return false
      const cid = String(chatId || '').trim()
      if (!cid) return false
      const desks = currentDesks()
      if (!desks) return false
      const targetDeskId = findDeskSpace(desks, draft.deskId)?.id ?? currentActiveDeskId(desks)
      const targetBoard = activeDeskSpace(desks, targetDeskId)
      const result = promoteUnifiedDeskDraft(targetBoard, getDeskDraftsForDesk(targetDeskId), pendingChatId, {
        targetKind: draft.targetKind,
        targetId: draft.targetId,
        roleId: draft.roleId,
        chatId: cid,
        addedAt: draft.addedAt,
      })
      const next = updateDeskItems(desks, targetDeskId, () => result.desks)
      const ok = result.added ? await commit(next) : true
      if (!ok) return false
      removeDeskDraft(pendingChatId)
      applyDeskDraftPlacements(result.draftPlacements)
      emitDesks()
      return true
    },

    // 删除原会话 / 角色 / 项目工作区时横扫全部桌面清净悬空引用。
    cleanupDeskRefsByChatId: async (chatId: any) => {
      const desks = currentDesks()
      if (!desks) return
      const next = removeChatByIdAcrossDesks(desks, chatId)
      if (next === desks) return
      await commit(next)
    },
    cleanupDeskRefsForTarget: async (targetKind: any, targetId: any) => {
      const desks = currentDesks()
      if (!desks) return
      const next = removeTargetAcrossDesks(desks, targetKind, targetId)
      if (next === desks) return
      await commit(next)
    },
  }
}

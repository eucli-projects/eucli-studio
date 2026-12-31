import * as React from 'react'
import {
  EMPTY_SESSION_VIEW_STATE,
  reconcileSessionView,
  retreatSessionViewOnDelete,
  selectSessionViewNode,
  selectSessionViewSibling,
  type SessionViewState,
} from '../../domain/sessionViewSelection'
import type { RunFollowIntent } from '../../domain/viewFollow'
import { useEvent } from './useEvent'

// 会话分支视图选择 Hook：零 useEffect、零晚一帧闪烁。
//
// 所有位置规则由纯领域状态机 domain/sessionViewSelection 裁决：
//   - 切会话 / 空壳后首次落入消息 / 新建分支草稿 / 运行落点：渲染期同步收敛（strictly idempotent）；
//   - 点节点 / 切同级分支 / 删当前分支：动作回调即时提交，并立即交还运行跟随。
export function useSessionViewSelection(deps: {
  renderChat: any
  renderChatId: string
  branchDraftKey: string
  branchDraftForkMid: string
  followIntent: RunFollowIntent | null
  activeSessionRunCards: readonly any[]
  readLatestFollowRunId: () => string
}) {
  const {
    renderChat,
    renderChatId,
    branchDraftKey,
    branchDraftForkMid,
    followIntent,
    activeSessionRunCards,
    readLatestFollowRunId,
  } = deps

  const reconcileInput = {
    chatId: renderChatId,
    chat: renderChat,
    branchDraftKey,
    branchDraftForkMid,
    followIntent,
    activeSessionRunCards,
  }

  const [viewState, setViewState] = React.useState<SessionViewState>(
    () => reconcileSessionView(EMPTY_SESSION_VIEW_STATE, reconcileInput).state,
  )

  const reconciled = reconcileSessionView(viewState, reconcileInput)
  if (reconciled.state !== viewState) {
    setViewState(reconciled.state)
  }

  const latestViewStateRef = React.useRef<SessionViewState>(reconciled.state)
  latestViewStateRef.current = reconciled.state

  const selectNode = useEvent((mid: string) => {
    const activeRunId = String(readLatestFollowRunId() || '').trim()
    setViewState((prev) => {
      const synced = reconcileSessionView(prev, reconcileInput).state
      return selectSessionViewNode(synced, renderChat, mid, activeRunId)
    })
  })

  const selectSibling = useEvent((siblingMid: string) => {
    const activeRunId = String(readLatestFollowRunId() || '').trim()
    setViewState((prev) => {
      const synced = reconcileSessionView(prev, reconcileInput).state
      return selectSessionViewSibling(synced, renderChat, siblingMid, activeRunId)
    })
  })

  // prepareNodeRemoval 在删除确认提交瞬间把视图按「删除后的剩余拓扑」退回父节点，
  // 避免删除成功刷新那帧短暂丢失聚焦并跳去别枝；若服务端删除失败，调用返回的回滚函数恢复原位。
  const prepareNodeRemoval = useEvent((mid: string, scope: 'single' | 'subtree'): (() => void) => {
    const activeRunId = String(readLatestFollowRunId() || '').trim()
    const before = latestViewStateRef.current
    const result = retreatSessionViewOnDelete(before, renderChat, mid, scope, activeRunId)
    if (!result.affected) return () => {}
    setViewState(result.state)
    return () => {
      setViewState((current) => (current === result.state ? before : current))
    }
  })

  return {
    effectiveSelection: reconciled.effectiveSelection,
    viewFocusMid: reconciled.effectiveSelection.mid,
    pendingOwnedRunId: reconciled.pendingOwnedRunId,
    selectNode,
    selectSibling,
    prepareNodeRemoval,
  }
}

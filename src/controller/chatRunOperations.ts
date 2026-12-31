import { collectChatMessageIds, findChatMessageById, resolveRunFocusMid, activateChatBranchByMessage, activeBranchHeadMidOrLast, resolveComposerParentMessageId } from '../domain/branching'
import { normalizeChatModelOverride, normalizeModelRef } from '../domain/modelRefUtils'
import { normalizeHookPromptSelection } from '../domain/hookPrompt'
import { chatReasoningEffort } from '../domain/reasoning'
import { chatStreamEnabled } from '../domain/chatStream'
import { chatPermissionMode } from '../domain/permissionMode'
import {
  activeEbRoleRunCards,
  findEbRoleRunCard,
  isTerminalEbRunStatus,
  latestEbRunCardForTarget,
  markEbRoleRunCardCancelled,
  updateEbRoleRunCard,
} from '../domain/activeRunCards'
import { refreshScopes } from '../domain/uiRefreshScope'
import type { RunFollowIntent } from '../domain/viewFollow'
import {
  applyRunInterjectionQueueProjection,
  clearRunInterjectionQueueProjection,
} from '../domain/runInterjectionQueue'
import { pendingChatForTarget } from '../domain/pendingChat'
import {
  activeComposerDraftKey,
  activateComposerDraftForCurrentSession,
  readActiveComposerDraft,
  readComposerDraftByKey,
  setComposerDraftByKey,
} from '../domain/sessionComposerDrafts'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from '../domain/workspaceRoleTarget'
import {
  cancelRoleRun,
  clearRunInterjections,
  isInterjectionUnsupportedError,
  isRunMissingError,
  isRunNotActiveError,
  listRunInterjections,
  removeRunInterjection,
  runStateFailureError,
  startRoleRun,
} from './ebRoleRun'
import { settleRunByCard, settleRunInState } from '../domain/runTerminal'
import type { EbRunState } from './ebRoleRun'
import type { ChatTargetKind, ExistingMessageRunOptions, RoleRunInput, SendChatOptions } from './chatOperationsShared'
import type { createChatOperationsShared } from './chatOperationsShared'

export function createChatRunOperations(
  shared: ReturnType<typeof createChatOperationsShared>,
  draftOperations: { buildRunImages: (draftImages: any[]) => any[] },
) {
  const { deps, sa, cancelledRunIds, startingRoleRunKeys, notifyComposer, refreshRoleSession, refreshTargetSession, activeSingleRoleTarget, ensureTargetSessionMessageMutationAllowed, activateResolvedPendingSelection, consumeComposerDraft } = shared
  const { getState, netRequest, showToast, ensureActiveChatLoaded, scrollToBottomSoon, promoteDeskDraft } = deps
  const { buildRunImages } = draftOperations

  function workspaceTargetId(workspaceIdRaw: unknown, roleIdRaw?: unknown) {
    const roleId = String(roleIdRaw || sa.activeRole()?.id || '').trim()
    return workspaceRoleTargetId(workspaceIdRaw, roleId)
  }

  async function waitForCurrentChatSettingsSave() {
    try {
      await deps.waitForChatSettingsSave?.()
      return true
    } catch (e) {
      showToast?.(String((e as any)?.message || e || '当前会话设置保存失败'), { kind: 'error' })
      return false
    }
  }

  function roleRunStartKey(input: RoleRunInput) {
    const roleId = String(input.roleId || '').trim()
    const workspaceId = String(input.workspaceId || '').trim()
    const sessionId = String(input.sessionId || '').trim()
    const parentMessageId = String(input.parentMessageId || '').trim()
    const userMessageId = String(input.userMessageId || '').trim()
    const contextMessageId = String(input.contextMessageId || '').trim()
    const message = String(input.message || '').trim()
    const reasoningEffort = String(input.reasoningEffort || '').trim()
    const hookPromptMode = String(input.hookPromptMode || '').trim()
    const hookPromptPresetId = String(input.hookPromptPresetId || '').trim()
    return [workspaceId ? `workspace:${workspaceId}` : 'role', roleId, sessionId, contextMessageId ? `context:${contextMessageId}` : userMessageId ? `user:${userMessageId}` : `parent:${parentMessageId}`, message, reasoningEffort, roleRunModelOverrideKey(input.modelOverride), hookPromptMode, hookPromptPresetId].join('\n')
  }

  function roleRunModelOverrideKey(value: unknown) {
    const ref = normalizeModelRef(value)
    return ref ? JSON.stringify({ kind: ref.kind, providerId: ref.providerId, groupId: ref.groupId, modelId: ref.modelId }) : ''
  }

  function currentRoleChatModelOverride() {
    return normalizeChatModelOverride(sa.activeChatFromData())
  }

  function chatHookPromptSelection(chat: any) {
    return normalizeHookPromptSelection(chat)
  }

  // noteRunFollowIntent 只做两件事：
  //   1. pending 会话落成真实会话后激活选中；
  //   2. 若运行事件已经建好了同 runId 的卡（例如 run_started 先于消息准备到达且带空 ID），
  //      用权威运行状态补齐它的 inputMessageId / lastMessageId（绝不在此新建卡）。
  function noteRunFollowIntent(run: EbRunState, fallback: { roleId: string; workspaceId?: string; sessionId?: string; startedFromPending?: boolean; pendingChatId?: string }) {
    const runId = String(run?.id || '').trim()
    const state = getState()
    if (!runId) return null

    const current = findEbRoleRunCard(state, runId)
    const roleId = String(run?.roleId || fallback.roleId || current?.roleId || '').trim()
    const workspaceId = String((run as any)?.workspaceId || fallback.workspaceId || current?.workspaceId || '').trim()
    const sessionId = String(run?.sessionId || fallback.sessionId || current?.sessionId || '').trim()
    const targetKind: ChatTargetKind = workspaceId ? 'workspace' : 'role'
    const targetId = workspaceId ? workspaceTargetId(workspaceId, roleId) : roleId
    if (current && !isTerminalEbRunStatus(run?.status)) {
      const nextCard = updateEbRoleRunCard(state, {
        runId,
        roleId,
        workspaceId,
        sessionId,
        inputMessageId: String(run?.inputMessageId || '').trim(),
        lastMessageId: String(run?.lastMessageId || '').trim(),
        anchorMessageId: String(run?.inputMessageId || '').trim(),
        dependencyMessageIds: Array.isArray(run?.dependencyMessageIds) ? run.dependencyMessageIds : [],
        status: String(run?.status || '').trim(),
        stream: typeof run?.stream === 'boolean' ? run.stream : current.stream,
      })
      if (nextCard && nextCard !== current) {
        deps.emitScope(refreshScopes.runCards())
      }
    }
    if (fallback.startedFromPending && targetId && sessionId) void activateResolvedPendingSelection(targetKind, targetId, sessionId, fallback.pendingChatId)
  }

  // writeFollowRunIntent 写入或前推「由我发起的运行」跟随凭证，并按会话范围精准通知视窗。
  function writeFollowRunIntent(intent: RunFollowIntent) {
    const state = getState()
    state.followRunIntent = intent
    if (intent.targetId && intent.sessionId) {
      deps.emitScope(refreshScopes.session(intent.targetKind, intent.targetId, intent.sessionId))
    }
  }

  function advanceFollowRunIntent(
    runId: string,
    patch: { sessionId?: string; inputMessageId?: string; lastMessageId?: string },
  ) {
    const state = getState()
    const current = state.followRunIntent as RunFollowIntent | null
    if (!current || current.runId !== runId) return
    const nextSessionId = String(patch.sessionId || current.sessionId || '').trim()
    const nextInputMid = String(patch.inputMessageId || current.inputMessageId || '').trim()
    const nextLastMid = String(patch.lastMessageId || current.lastMessageId || '').trim()
    if (
      nextSessionId === current.sessionId &&
      nextInputMid === current.inputMessageId &&
      nextLastMid === current.lastMessageId
    ) {
      return
    }
    const next: RunFollowIntent = {
      ...current,
      sessionId: nextSessionId,
      inputMessageId: nextInputMid,
      lastMessageId: nextLastMid,
    }
    state.followRunIntent = next
    if (next.targetId && next.sessionId) {
      deps.emitScope(refreshScopes.session(next.targetKind, next.targetId, next.sessionId))
    }
  }

  function isCurrentTargetSession(targetKind: ChatTargetKind, targetId: string, sessionId: string) {
    const state = getState()
    const tid = String(targetId || '').trim()
    const sid = String(sessionId || '').trim()
    if (!state?.data || !tid || !sid) return false
    if (sa.activeTargetKind() !== targetKind) return false
    const currentTargetId = targetKind === 'workspace'
      ? workspaceTargetId(sa.activeWorkspace?.()?.id || state.draft?.activeWorkspaceId || state.data?.ui?.activeWorkspaceId)
      : String(state.draft?.activeRoleId || state.data?.ui?.activeRoleId || '').trim()
    if (currentTargetId !== tid) return false
    const box = targetKind === 'workspace'
      ? state.data.chatsByWorkspace && typeof state.data.chatsByWorkspace === 'object'
        ? state.data.chatsByWorkspace[tid]
        : null
      : state.data.chatsByRole && typeof state.data.chatsByRole === 'object'
        ? state.data.chatsByRole[tid]
        : null
    return String(box?.activeChatId || '').trim() === sid
  }

  // followRunResultBranch 让活动分支切到“这次运行的产出节点”。
  // 产出节点的定义统一走领域函数 resolveRunFocusMid，与 UI 跟随目标同源。
  function followRunResultBranch(chat: any, follow: { previousMessageIds: Set<string>; ancestorMessageId?: string; messageId?: string } | null | undefined) {
    if (!follow || !chat) return false
    const targetMessageId = resolveRunFocusMid(chat, { anchorMid: follow.ancestorMessageId, outputMid: follow.messageId }, follow.previousMessageIds)
    if (!targetMessageId) return false
    return activateChatBranchByMessage(chat, targetMessageId)
  }

  function targetSessionViewAnchor(targetKind: ChatTargetKind, targetId: string, sessionId: string) {
    if (!isCurrentTargetSession(targetKind, targetId, sessionId)) return null
    const chat = sa.activeChatFromData()
    const branchId = String((chat as any)?.branching?.activeBranchId || '').trim()
    return { branchId, headMid: activeBranchHeadMidOrLast(chat) }
  }

  function targetSessionViewUnchanged(targetKind: ChatTargetKind, targetId: string, sessionId: string, anchor: { branchId: string; headMid: string } | null | undefined) {
    if (!anchor || !isCurrentTargetSession(targetKind, targetId, sessionId)) return false
    const chat = sa.activeChatFromData()
    const branchId = String((chat as any)?.branching?.activeBranchId || '').trim()
    return branchId === anchor.branchId && activeBranchHeadMidOrLast(chat) === anchor.headMid
  }

  function targetPendingViewStillCurrent(targetKind: ChatTargetKind, targetId: string, sessionId: string, pendingChatId: string) {
    const state = getState()
    const pending = pendingChatForTarget(state, targetKind, targetId)
    if (pending) return String(pending?.id || '').trim() === String(pendingChatId || '').trim()
    const box = targetKind === 'workspace'
      ? state?.data?.chatsByWorkspace && typeof state.data.chatsByWorkspace === 'object'
        ? state.data.chatsByWorkspace[targetId]
        : null
      : state?.data?.chatsByRole && typeof state.data.chatsByRole === 'object'
        ? state.data.chatsByRole[targetId]
        : null
    return !!sessionId && String(box?.activeChatId || '').trim() === sessionId
  }

  async function runRoleMessageViaEb(
    input: RoleRunInput,
    onAccepted?: (run: EbRunState) => void,
    follow?: { previousMessageIds: Set<string>; ancestorMessageId?: string },
    onState?: (run: EbRunState) => void,
  ) {
    if (typeof netRequest !== 'function') throw new Error('e-b 请求通道不可用')
    const startKey = roleRunStartKey(input)
    if (startingRoleRunKeys.has(startKey)) throw new Error('该位置已有启动中的请求，请稍候')
    const stateBeforeRun = getState()
    const workspaceId = String(input.workspaceId || '').trim()
    const targetKind: ChatTargetKind = workspaceId ? 'workspace' : 'role'
    const targetId = workspaceId ? workspaceTargetId(workspaceId, input.roleId) : String(input.roleId || '').trim()
    const pendingAtStart = !String(input.sessionId || '').trim() ? pendingChatForTarget(stateBeforeRun, targetKind, targetId) : null
    const startedFromPending = !!pendingAtStart
    const startedFromPendingChatId = String(pendingAtStart?.id || '').trim()
    let followPendingOnce = startedFromPending
    let followViewAnchor = targetSessionViewAnchor(targetKind, targetId, String(input.sessionId || '').trim())
    startingRoleRunKeys.add(startKey)
    let state: EbRunState
    try {
      state = await startRoleRun(netRequest, input)
    } finally {
      startingRoleRunKeys.delete(startKey)
    }
    if (!state.id) throw new Error('e-b 未返回 run id')
    onAccepted?.(state)
    let sessionId = String(state.sessionId || input.sessionId || '').trim()
    // 内核原子裁决为「汇入当前活动运行插话」：直接投影权威队列事实即可返回，
    // 绝不再重复挂探针或收尾既有的活动运行。
    if (state.deliveryMode === 'interjected') {
      if (state.interjection && applyRunInterjectionQueueProjection(getState(), {
        ...state.interjection,
        roleId: input.roleId,
        workspaceId,
        sessionId: state.interjection.sessionId || sessionId,
      })) {
        notifyComposer()
      }
      return sessionId
    }
    // 受理是一次外部动作：登记完整的运行跟随凭证（含会话身份、锚点与运行前旧消息集），
    // 视图据此只在属于本次运行的新节点就绪时搬位一次。
    const acceptedRunId = String(state.id || '').trim()
    let followMessageId = String(state.lastMessageId || '').trim()
    const runAnchorMessageId = String(follow?.ancestorMessageId || input.contextMessageId || input.userMessageId || input.parentMessageId || '').trim()
    writeFollowRunIntent({
      runId: acceptedRunId,
      targetKind,
      targetId,
      sessionId,
      previousMessageIds: follow?.previousMessageIds ? new Set(follow.previousMessageIds) : new Set<string>(),
      anchorMid: runAnchorMessageId,
      inputMessageId: String(state.inputMessageId || '').trim(),
      lastMessageId: followMessageId,
    })
    noteRunFollowIntent(state, { roleId: input.roleId, workspaceId, sessionId, startedFromPending, pendingChatId: startedFromPendingChatId })
    // 草稿会话真实建立：把桌面上那条临时条目按原位转成正式引用。
    if (startedFromPending && startedFromPendingChatId && sessionId) {
      promoteDeskDraft?.(startedFromPendingChatId, sessionId)
    }
    onState?.(state)
    let runSessionLoadedOnce = false

    const refreshRunSession = async () => {
      if (!sessionId) return
      const shouldFollowNow = (followPendingOnce && targetPendingViewStillCurrent(targetKind, targetId, sessionId, startedFromPendingChatId)) || targetSessionViewUnchanged(targetKind, targetId, sessionId, followViewAnchor)
      let followed = false
      await refreshTargetSession(targetKind, targetId, sessionId, (chat) => {
        if (shouldFollowNow) followed = followRunResultBranch(chat, follow ? { ...follow, messageId: followMessageId } : null)
      }, { activate: shouldFollowNow })
      if (followed) followViewAnchor = targetSessionViewAnchor(targetKind, targetId, sessionId)
      followPendingOnce = false
      runSessionLoadedOnce = true
    }

    const refreshTerminalRunSession = async () => {
      if (!sessionId) return
      const shouldFollowNow = targetSessionViewUnchanged(targetKind, targetId, sessionId, followViewAnchor)
      let followed = false
      await refreshTargetSession(targetKind, targetId, sessionId, (chat) => {
        if (shouldFollowNow) followed = followRunResultBranch(chat, follow ? { ...follow, messageId: followMessageId } : null)
      }, { activate: shouldFollowNow })
      if (followed) followViewAnchor = targetSessionViewAnchor(targetKind, targetId, sessionId)
      runSessionLoadedOnce = true
    }

    if (sessionId) await refreshRunSession()

    // run 终态由事件驱动（RunProbe 只在静默/重连/可见时探一次），
    // 不再每 450ms 发一条 HTTP。
    const probe = deps.runProbe
    if (!probe) throw new Error('run 探针未装配')
    state = await probe.track(state, (nextState) => {
      state = nextState
      followMessageId = String(state.lastMessageId || followMessageId || '').trim()
      const nextSessionId = String(state.sessionId || sessionId || '').trim()
      if (nextSessionId) sessionId = nextSessionId
      advanceFollowRunIntent(acceptedRunId, {
        sessionId,
        inputMessageId: String(state.inputMessageId || '').trim(),
        lastMessageId: followMessageId,
      })
      noteRunFollowIntent(state, { roleId: input.roleId, workspaceId, sessionId, startedFromPending, pendingChatId: startedFromPendingChatId })
      // 草稿会话真实建立：把桌面上那条临时条目按原位转成正式引用。
      if (startedFromPending && startedFromPendingChatId && sessionId) {
        promoteDeskDraft?.(startedFromPendingChatId, sessionId)
      }
      onState?.(state)
      if (nextSessionId) {
        if (!runSessionLoadedOnce && (startedFromPending || !input.sessionId)) void refreshRunSession()
      }
    })

    followMessageId = String(state.lastMessageId || followMessageId || '').trim()
    advanceFollowRunIntent(acceptedRunId, {
      sessionId,
      inputMessageId: String(state.inputMessageId || '').trim(),
      lastMessageId: followMessageId,
    })
    await refreshTerminalRunSession()
    // 终态收敛的唯一入口：把 run 终态投影到 run 卡、消息状态与会话状态。
    // 事件可能被背压丢弃，探针拿到的终态同样必须完成这一步，否则消息会永远
    // 停在「生成中」而 run 卡已经消失。
    const cardBeforeSettle = findEbRoleRunCard(getState(), String(state.id || '').trim())
    settleRunInState(getState(), {
      runId: String(state.id || '').trim(),
      status: String(state.status || '').trim(),
      roleId: String(state.roleId || input.roleId || '').trim(),
      workspaceId,
      sessionId,
      messageIds: [followMessageId, runAnchorMessageId],
    }, cardBeforeSettle)
    if (cardBeforeSettle) {
      deps.emitScope(refreshScopes.runCards())
      if (targetId && sessionId) deps.emitScope(refreshScopes.session(targetKind, targetId, sessionId))
    }
    if (state.status === 'failed' || state.status === 'cancelled') throw runStateFailureError(state)
    if (!sessionId) throw new Error('e-b 未返回会话ID')
    return sessionId
  }

  // finishRoleRun 是发送流程的收尾清理：保证「等待已结束」时界面一定收敛。
  // 正常运行在 runRoleMessageViaEb 里已经按权威终态收敛过（卡片已摘除，这里是空操作）；
  // 只有等待被异常打断、run 卡仍在时才会走到这里，此时按「本地已放弃等待」收口，
  // 绝不把消息留在永久「生成中」。
  function finishRoleRun(runId: string) {
    const id = String(runId || '').trim()
    if (!id) return null
    const state = getState()
    const card = findEbRoleRunCard(state, id)
    if (!card) {
      cancelledRunIds.delete(id)
      return null
    }
    const status = isTerminalEbRunStatus(card.status) ? card.status : 'cancelled'
    settleRunByCard(state, card, status)
    cancelledRunIds.delete(id)
    return card
  }

  function latestTargetRunCard(targetKind: ChatTargetKind, targetId: string, sessionId: string) {
    const tid = String(targetId || '').trim()
    const sid = String(sessionId || '').trim()
    if (!tid) return null
    if (sid) return latestEbRunCardForTarget(getState(), targetKind, tid, sid)
    const workspaceTarget = targetKind === 'workspace' ? parseWorkspaceRoleTargetId(tid) : { workspaceId: '', roleId: '' }
    const cards = activeEbRoleRunCards(getState()).filter((card) => card.sessionId && card.sessionId.trim() && ((targetKind === 'workspace' && (workspaceTarget.workspaceId ? card.workspaceId === workspaceTarget.workspaceId && card.roleId === workspaceTarget.roleId : card.workspaceId === tid)) || (targetKind === 'role' && !card.workspaceId && card.roleId === tid)))
    return cards.length ? cards[cards.length - 1] : null
  }

  async function runRoleFromUserMessage(input: { roleId: string; workspaceId?: string; sessionId: string; userMessageId: string }, operationText: string, opts?: ExistingMessageRunOptions) {
    const userMessageId = String(input.userMessageId || '').trim()
    if (!userMessageId) return false
    if (!(await waitForCurrentChatSettingsSave())) return false
    const chatBeforeRun = sa.activeChatFromData()
    const previousMessageIds = collectChatMessageIds(chatBeforeRun)
    let acceptedRunId = ''
    try {
      const reasoningEffort = chatReasoningEffort(sa.activeChatFromData())
      const modelOverride = currentRoleChatModelOverride()
      const hookSelection = chatHookPromptSelection(sa.activeChatFromData())
      await runRoleMessageViaEb({ roleId: input.roleId, workspaceId: input.workspaceId, sessionId: input.sessionId, userMessageId, reasoningEffort, modelOverride, hookPromptMode: hookSelection.mode, hookPromptPresetId: hookSelection.presetId }, (run) => {
        acceptedRunId = String(run?.id || '').trim()
        noteRunFollowIntent(run, { roleId: input.roleId, workspaceId: input.workspaceId, sessionId: input.sessionId })
      }, { previousMessageIds, ancestorMessageId: userMessageId }, (run) => opts?.onRunState?.(run))
      return true
    } catch (e) {
      const msg = String((e as any)?.message || e || `${operationText}失败`)
      if (acceptedRunId && cancelledRunIds.has(acceptedRunId)) showToast?.('已停止', { kind: 'success' })
      else showToast?.(msg, { kind: 'error' })
      return false
    } finally {
      if (acceptedRunId) finishRoleRun(acceptedRunId)
      scrollToBottomSoon()
    }
  }

  async function runRoleFromContextMessage(input: { roleId: string; workspaceId?: string; sessionId: string; contextMessageId: string }, operationText: string, opts?: ExistingMessageRunOptions) {
    const contextMessageId = String(input.contextMessageId || '').trim()
    if (!contextMessageId) return false
    if (!(await waitForCurrentChatSettingsSave())) return false
    const chatBeforeRun = sa.activeChatFromData()
    const previousMessageIds = collectChatMessageIds(chatBeforeRun)
    let acceptedRunId = ''
    try {
      const reasoningEffort = chatReasoningEffort(sa.activeChatFromData())
      const modelOverride = currentRoleChatModelOverride()
      const hookSelection = chatHookPromptSelection(sa.activeChatFromData())
      await runRoleMessageViaEb({ roleId: input.roleId, workspaceId: input.workspaceId, sessionId: input.sessionId, contextMessageId, reasoningEffort, modelOverride, hookPromptMode: hookSelection.mode, hookPromptPresetId: hookSelection.presetId }, (run) => {
        acceptedRunId = String(run?.id || '').trim()
        noteRunFollowIntent(run, { roleId: input.roleId, workspaceId: input.workspaceId, sessionId: input.sessionId })
      }, { previousMessageIds, ancestorMessageId: contextMessageId }, (run) => opts?.onRunState?.(run))
      return true
    } catch (e) {
      const msg = String((e as any)?.message || e || `${operationText}失败`)
      if (acceptedRunId && cancelledRunIds.has(acceptedRunId)) showToast?.('已停止', { kind: 'success' })
      else showToast?.(msg, { kind: 'error' })
      return false
    } finally {
      if (acceptedRunId) finishRoleRun(acceptedRunId)
      scrollToBottomSoon()
    }
  }

  async function sendChat(opts?: SendChatOptions) {
    const state = getState()
    if (state.loading || !state.data) return

    if (!(await waitForCurrentChatSettingsSave())) return

    const role = sa.activeRole()
    if (!role) return
    sa.ensureRoleDefaults(role)

    activateComposerDraftForCurrentSession(state)
    const draftKey = activeComposerDraftKey(state)
    const composerDraft = draftKey ? readComposerDraftByKey(state, draftKey) : readActiveComposerDraft(state)
    const input = String(composerDraft.input || '').trim()
    const draftImages = Array.isArray(composerDraft.images) ? composerDraft.images : []
    if (!input && !draftImages.length) return showToast?.('输入不能为空', { kind: 'error' })
    let attachments: any[] = []
    try {
      attachments = buildRunImages(draftImages)
    } catch (e) {
      return showToast?.(String((e as any)?.message || e || '图片无效'), { kind: 'error' })
    }

    const rid = String(role.id || '')
    const workspaceId = sa.activeTargetKind() === 'workspace' ? String(sa.activeWorkspace?.()?.id || '').trim() : ''
    const pendingKind: ChatTargetKind = workspaceId ? 'workspace' : 'role'
    const pendingTargetId = workspaceId ? workspaceTargetId(workspaceId, rid) : rid
    const pendingChat = pendingChatForTarget(state, pendingKind, pendingTargetId)
    const loadedChat = pendingChat ? null : await ensureActiveChatLoaded?.().catch(() => null)
    const currentChat = pendingChat ? null : loadedChat || sa.activeChatFromData()
    const modelOverride = normalizeChatModelOverride(pendingChat || currentChat)
    const hookSelection = chatHookPromptSelection(pendingChat || currentChat)
    const stream = pendingChat ? chatStreamEnabled(pendingChat) : undefined
    const permissionMode = pendingChat ? chatPermissionMode(pendingChat) : undefined

    const chat = pendingChat ? null : currentChat
    let sessionId = String(chat?.id || '').trim()
    if (sessionId) sessionId = String(chat?.id || sessionId).trim()
    const forkFromMid = String(opts?.forkFromMid || '').trim()
    const branchDraft = state.branchDraft && typeof state.branchDraft === 'object' ? state.branchDraft : null
    const branchDraftParentId =
      branchDraft && String(branchDraft?.roleId || '') === rid && String(branchDraft?.chatId || '') === sessionId
        ? String(branchDraft?.forkFromMid || '').trim()
        : ''
    // 统一发送入口：前端不再自行猜测「起新运行还是走插话」或写竞态回退胶水，
    // 一律交给内核 POST /api/runs 原子裁决（空闲起跑 / 运行中插话 / 不可插话明确报错）。
    // 发出瞬间先原子消费当前草稿快照，确保用户可立刻继续输入下一条消息而不被在途响应覆盖；
    // 若内核拒绝受理（如 /compact 不支持插话或网络失败），无损合并回填草稿。
    let draftAlreadyConsumed = false
    const rawDraftInput = String(composerDraft.input || '')
    const draftImagesSnapshot = draftImages.slice()
    const restoreDraftSnapshot = () => {
      if (!draftAlreadyConsumed || !draftKey) return
      const current = readComposerDraftByKey(state, draftKey)
      const currentText = String(current.input || '')
      const nextInput = rawDraftInput.trim()
        ? currentText.trim()
          ? `${rawDraftInput}\n\n${currentText}`
          : rawDraftInput
        : currentText
      const nextImages = draftImagesSnapshot.concat(Array.isArray(current.images) ? current.images : [])
      setComposerDraftByKey(state, draftKey, { input: nextInput, images: nextImages })
      draftAlreadyConsumed = false
      notifyComposer()
    }

    const effectiveParentMid = sessionId
      ? resolveComposerParentMessageId(chat, { displayedMid: forkFromMid, branchDraftParentId })
      : ''
    const followAnchorMid = effectiveParentMid || (sessionId ? String(forkFromMid || activeBranchHeadMidOrLast(chat) || '').trim() : '')
    const previousMessageIds = collectChatMessageIds(chat)
    let acceptedRunId = ''
    let startedRunId = ''
    consumeComposerDraft(draftKey)
    draftAlreadyConsumed = true
    try {
      const reasoningEffort = chatReasoningEffort(pendingChat || currentChat)
      await runRoleMessageViaEb({ roleId: rid, workspaceId, sessionId, message: input, attachments, parentMessageId: effectiveParentMid, reasoningEffort, modelOverride, hookPromptMode: hookSelection.mode, hookPromptPresetId: hookSelection.presetId, stream, permissionMode }, (run) => {
        acceptedRunId = String(run?.id || '').trim()
        if (run.deliveryMode !== 'interjected') {
          startedRunId = acceptedRunId
          noteRunFollowIntent(run, { roleId: rid, workspaceId, sessionId })
          state.branchDraft = null
        }
      }, { previousMessageIds, ancestorMessageId: followAnchorMid }, (run) => opts?.onRunState?.(run))
    } catch (e) {
      if (!acceptedRunId) restoreDraftSnapshot()
      if (isInterjectionUnsupportedError(e)) {
        showToast?.('当前任务不支持运行中插话，请等待完成或停止后再发送', { kind: 'error' })
      } else {
        const msg = String((e as any)?.message || e || '请求失败')
        if (startedRunId && cancelledRunIds.has(startedRunId)) showToast?.('已停止', { kind: 'success' })
        else showToast?.(msg, { kind: 'error' })
      }
    } finally {
      if (startedRunId) finishRoleRun(startedRunId)
    }
  }

  async function removeRunInterjectionItem(runIdRaw: unknown, interjectionIdRaw: unknown) {
    const runId = String(runIdRaw || '').trim()
    const interjectionId = String(interjectionIdRaw || '').trim()
    if (!runId || !interjectionId) return false
    if (typeof netRequest !== 'function') return false
    const state = getState()
    const card = findEbRoleRunCard(state, runId)
    try {
      const result = await removeRunInterjection(netRequest, runId, interjectionId)
      if (applyRunInterjectionQueueProjection(state, {
        ...result,
        roleId: card?.roleId || '',
        workspaceId: card?.workspaceId || '',
        sessionId: result.sessionId || card?.sessionId || '',
      })) {
        notifyComposer()
      }
      return true
    } catch (e) {
      if (isRunNotActiveError(e)) {
        const refreshed = await listRunInterjections(netRequest, runId).catch(() => null)
        if (refreshed) {
          if (applyRunInterjectionQueueProjection(state, { ...refreshed, roleId: card?.roleId || '', workspaceId: card?.workspaceId || '' })) notifyComposer()
        } else if (clearRunInterjectionQueueProjection(state, runId)) {
          notifyComposer()
        }
        return false
      }
      showToast?.(String((e as any)?.message || e || '撤销插话失败'), { kind: 'error' })
      return false
    }
  }

  async function clearRunInterjectionItems(runIdRaw: unknown) {
    const runId = String(runIdRaw || '').trim()
    if (!runId) return false
    if (typeof netRequest !== 'function') return false
    const state = getState()
    const card = findEbRoleRunCard(state, runId)
    try {
      const result = await clearRunInterjections(netRequest, runId)
      if (applyRunInterjectionQueueProjection(state, {
        ...result,
        roleId: card?.roleId || '',
        workspaceId: card?.workspaceId || '',
        sessionId: result.sessionId || card?.sessionId || '',
      })) {
        notifyComposer()
      }
      return true
    } catch (e) {
      if (isRunNotActiveError(e)) {
        if (clearRunInterjectionQueueProjection(state, runId)) notifyComposer()
        return false
      }
      showToast?.(String((e as any)?.message || e || '清空插话队列失败'), { kind: 'error' })
      return false
    }
  }

  async function stopSending(runIdRaw?: any) {
    const state = getState()
    if (state.loading) return

    const explicitRunId = String(runIdRaw || '').trim()
    const targetKind = sa.activeTargetKind()
    const targetId = targetKind === 'workspace' ? workspaceTargetId(sa.activeWorkspace?.()?.id) : String(sa.activeRole()?.id || '').trim()
    const sessionId = String(sa.activeChatFromData()?.id || '').trim()
    const activeRun = explicitRunId
      ? findEbRoleRunCard(state, explicitRunId)
      : latestTargetRunCard(targetKind, targetId, sessionId) || activeEbRoleRunCards(state).slice(-1)[0] || null
    if (!activeRun) {
      showToast?.('当前没有可停止的 e-b 真实运行', { kind: 'error' })
      return
    }
    const runId = String(activeRun.runId || '').trim()
    if (!runId) return showToast?.('当前运行尚未拿到 e-b run id，请稍候再试', { kind: 'error' })
    if (typeof netRequest !== 'function') return showToast?.('e-b 请求通道不可用', { kind: 'error' })

    cancelledRunIds.add(runId)
    markEbRoleRunCardCancelled(state, runId)
    try {
      await cancelRoleRun(netRequest, runId)
      showToast?.('已请求停止', { kind: 'success' })
    } catch (e) {
      if (!isRunMissingError(e)) {
        // 传输失败 ≠ 运行已结束：保留卡片，等事件 / 探针继续对账。
        showToast?.(String((e as any)?.message || e || '停止失败'), { kind: 'error' })
        return
      }
      // 业务端已经没有这条运行：这不是「停止失败」，而是「该运行早已结束」的权威事实。
      // 按终态收敛本地运行事实——只摘卡、只关生成标记，绝不改写任何已产出的正文。
      settleRunByCard(state, activeRun, 'cancelled')
      showToast?.('已停止', { kind: 'success' })
    }

    // 无论哪条路径，都按权威终态重读一次正文：重读只补事实，不覆盖已显示的产出。
    const roleId = String(activeRun?.roleId || sa.activeRole()?.id || '').trim()
    const workspaceId = String((activeRun as any)?.workspaceId || sa.activeWorkspace?.()?.id || '').trim()
    const nextSessionId = String(activeRun?.sessionId || sa.activeChatFromData()?.id || '').trim()
    if (workspaceId && nextSessionId) refreshTargetSession('workspace', workspaceTargetId(workspaceId, roleId), nextSessionId, undefined, { activate: false }).catch(() => {})
    else if (roleId && nextSessionId) refreshRoleSession(roleId, nextSessionId, undefined, { activate: false }).catch(() => {})
  }

  async function regenerateAssistantMessage(assistantMid: any, opts?: ExistingMessageRunOptions) {
    const state = getState()
    if (state.loading || !state.data) return

    const target = await activeSingleRoleTarget()
    const mid = String(assistantMid || '').trim()
    if (!target || !mid) return false
    const assistant = findChatMessageById(target.chat, mid)
    if (!assistant || String((assistant as any).role || '') !== 'assistant') return showToast?.('只能重新生成 AI 消息', { kind: 'error' })
    if (!ensureTargetSessionMessageMutationAllowed(target, mid, 'edit')) return false
    const contextMessageId = String((assistant as any).parentMid || '').trim()
    if (!contextMessageId) return showToast?.('未找到可用于重新回复的上文', { kind: 'error' })
    if (!findChatMessageById(target.chat, contextMessageId)) return showToast?.('未找到可用于重新回复的上文', { kind: 'error' })
    return runRoleFromContextMessage({ roleId: target.roleId, workspaceId: (target as any).workspaceId, sessionId: target.sessionId, contextMessageId }, '重新回复', opts)
  }

  async function replyFromUserMessage(userMid: any, opts?: ExistingMessageRunOptions) {
    const state = getState()
    if (state.loading || !state.data) return

    const target = await activeSingleRoleTarget()
    const userMessageId = String(userMid || '').trim()
    if (!target || !userMessageId) return false
    const userMessage = findChatMessageById(target.chat, userMessageId)
    if (!userMessage || String((userMessage as any).role || '') !== 'user') return showToast?.('只能从用户消息继续回复', { kind: 'error' })
    return runRoleFromUserMessage({ roleId: target.roleId, workspaceId: (target as any).workspaceId, sessionId: target.sessionId, userMessageId }, '继续回复', opts)
  }

  return {
    sendChat,
    stopSending,
    removeRunInterjection: removeRunInterjectionItem,
    clearRunInterjections: clearRunInterjectionItems,
    regenerateAssistantMessage,
    replyFromUserMessage,
  }
}

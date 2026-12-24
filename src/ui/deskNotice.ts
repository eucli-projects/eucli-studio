import { deskAllRefs, type DeskChatRef, type DeskEntry } from '../domain/desks'
import type { DeskSpace, SessionDesks } from '../domain/deskSpaces'
import { workspaceRoleTargetId } from '../domain/workspaceRoleTarget'
import { chatSessionRunNoticeKey, type ChatSessionRunNotice } from './chatSessionRunObservations'

// 工作桌面条目行尾的通知点：一枚点表达三种状态，按「需要人动手的程度」排优先级。
//   等待确认（黄） > 异常中断（红） > 已完成（绿）
// 黄点的事实来自运行卡状态，是实时的；红 / 绿来自会话运行通知，等价于「未读」。
// 两者都以「目标三段 + chatId」作键，口径与 useSessionRunObservations 完全一致，
// 因此这里不另立标识，只把桌面条目换算成同一把键。
export type DeskNoticeDotKind = 'waiting_confirmation' | 'error' | 'completed'

const DOT_PRIORITY: Record<DeskNoticeDotKind, number> = {
  completed: 1,
  error: 2,
  waiting_confirmation: 3,
}

export function deskChatRefNoticeKey(ref: Pick<DeskChatRef, 'targetKind' | 'targetId' | 'roleId' | 'chatId'>): string {
  const targetId = ref.targetKind === 'workspace' ? workspaceRoleTargetId(ref.targetId, ref.roleId) : ref.targetId
  return chatSessionRunNoticeKey(ref.targetKind, targetId, ref.chatId)
}

export function deskEntryNoticeKey(entry: DeskEntry): string {
  return deskChatRefNoticeKey(entry)
}

export function resolveDeskNoticeDot(params: {
  notice: ChatSessionRunNotice | undefined
  waitingConfirmation: boolean
}): DeskNoticeDotKind | '' {
  if (params.waitingConfirmation) return 'waiting_confirmation'
  if (params.notice?.kind === 'interrupted') return 'error'
  if (params.notice?.kind === 'completed') return 'completed'
  return ''
}

function higherPriorityDot(current: DeskNoticeDotKind | '', candidate: DeskNoticeDotKind | ''): DeskNoticeDotKind | '' {
  if (!candidate) return current
  if (!current) return candidate
  return DOT_PRIORITY[candidate] > DOT_PRIORITY[current] ? candidate : current
}

/** 收敛单张桌面内所有条目的最高优先级通知点（跳过当前正在查看的会话）。 */
export function resolveDeskSpaceNoticeDot(
  desk: DeskSpace,
  activeChatId: string,
  chatSessionRunNotices: Readonly<Record<string, ChatSessionRunNotice>>,
  waitingConfirmationKeys: ReadonlySet<string>,
): DeskNoticeDotKind | '' {
  let top: DeskNoticeDotKind | '' = ''
  for (const ref of deskAllRefs(desk)) {
    if (ref.chatId === activeChatId) continue
    const key = deskChatRefNoticeKey(ref)
    if (!key) continue
    const dot = resolveDeskNoticeDot({
      notice: chatSessionRunNotices[key],
      waitingConfirmation: waitingConfirmationKeys.has(key),
    })
    top = higherPriorityDot(top, dot)
    if (top === 'waiting_confirmation') return top
  }
  return top
}

/** 聚合后台桌面状态点：分别给出每张桌面的行尾提示点，以及非当前桌面汇总到顶部切换按钮的最高点。 */
export function resolveBackgroundDesksNoticeSummary(
  desks: SessionDesks | null | undefined,
  activeDeskId: string,
  activeChatId: string,
  chatSessionRunNotices: Readonly<Record<string, ChatSessionRunNotice>>,
  waitingConfirmationKeys: ReadonlySet<string>,
): {
  dotByDeskId: Record<string, DeskNoticeDotKind>
  backgroundTopDot: DeskNoticeDotKind | ''
} {
  const dotByDeskId: Record<string, DeskNoticeDotKind> = {}
  let backgroundTopDot: DeskNoticeDotKind | '' = ''
  for (const desk of desks?.desks || []) {
    const dot = resolveDeskSpaceNoticeDot(desk, activeChatId, chatSessionRunNotices, waitingConfirmationKeys)
    if (!dot) continue
    dotByDeskId[desk.id] = dot
    if (desk.id !== activeDeskId) {
      backgroundTopDot = higherPriorityDot(backgroundTopDot, dot)
    }
  }
  return { dotByDeskId, backgroundTopDot }
}

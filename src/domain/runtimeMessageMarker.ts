import { writeChatMessageFields } from './chatMessageFields'
import { isAsyncToolResultMessage } from './message'

export function isRuntimeMessageInFlight(message: any): boolean {
  return message?.runtimeOnly === true
}

export function markRuntimeMessageInFlight(message: any): boolean {
  if (!message || typeof message !== 'object') return false
  return writeChatMessageFields(message, { runtimeOnly: true })
}

export function clearRuntimeMessageMarker(message: any): boolean {
  if (!message || typeof message !== 'object' || !isRuntimeMessageInFlight(message)) return false
  return writeChatMessageFields(message, { runtimeOnly: false })
}

function messageIdOf(message: any): string {
  return String(message?.id || '').trim()
}

// 非流式运行期消息（用户插话、异步工具返回）在内核广播前已整条落盘，
// 在途标记只保护它们不被更早发起的旧快照抹掉；一旦快照已包含该消息 ID，
// 说明快照已追平或越过该次落盘，即可在运行期间立即确认并清除标记。
function isConfirmableWhileRunActive(message: any): boolean {
  if (!message || typeof message !== 'object') return false
  if (isAsyncToolResultMessage(message)) return true
  return String(message.role || '').trim() !== 'assistant'
}

// clearRuntimeMarkersConfirmedBySnapshot 让已被后台快照确认的在途标记失效：
//   - 会话已收口：快照包含的所有消息均清除在途标记；
//   - 会话仍在运行：流式助手消息保留遮罩防止旧页覆盖增量，但快照已包含的
//     非流式运行期消息（用户插话 / 异步工具返回）立即确认清除，避免后续删除复活。
export function clearRuntimeMarkersConfirmedBySnapshot(
  localMessages: readonly any[],
  serverMessages: readonly any[],
  options?: { serverRunActive?: boolean },
): boolean {
  const serverIds = new Set<string>()
  for (const message of serverMessages || []) {
    const id = messageIdOf(message)
    if (id) serverIds.add(id)
  }
  if (!serverIds.size) return false
  const serverRunActive = options?.serverRunActive === true
  let changed = false
  for (const message of localMessages || []) {
    if (!serverIds.has(messageIdOf(message))) continue
    if (serverRunActive && !isConfirmableWhileRunActive(message)) continue
    if (clearRuntimeMessageMarker(message)) changed = true
  }
  return changed
}

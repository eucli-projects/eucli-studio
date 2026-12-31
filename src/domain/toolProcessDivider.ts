import { assistantRunGenerationId } from './assistantRunState'
import { chatMessageMaterialKind, isAsyncToolResultMessage } from './message'

// 找出消息里每一段「工具调用过程」：从第一条带工具部件的助手消息，
// 到这段过程最后一条工具相关消息为止；一旦遇到已收尾的无工具助手最终回复、
// 用户消息或系统消息，即立刻闭合前一段过程。
//
// 关键边界口径：
//   - 运行中：尚未收尾的过渡助手消息（先在思考、工具部件还没落进 parts）
//     暂时留在当前过程内，避免每轮工具之间反复收起又展开；
//   - 已收尾的无工具助手回复（!hasToolParts && !isLive）：它已是 AI 交付给用户的最终回复，
//     必须立刻闭合前一段工作过程；之后若突发异步工具返回（async_tool_result）或新一轮工具调用，
//     绝不得把这份最终回复倒夹进工作过程，而应在它之后独立展示或另起新段；
//   - 工具过程中途（尚未交付已收尾最终回复前）到达的异步/同步工具返回仍归属同一段工作过程。
// 判据由 isLive 注入：消息是否仍属于一次进行中的运行。

export type ToolProcessRange = {
  start: number
  end: number
  rounds: number
  toolCalls: number
  // 区间内仍在等待用户确认的工具调用数。
  pendingConfirmations: number
}

export type ToolProcessOptions = {
  // isLive 返回 true 表示这条消息所属的运行还没收尾。
  isLive?: (message: any) => boolean
}

const TOOL_RESPONSE_PREFIX = '<<<[TOOL_RESPONSE]>>>'

function hasToolParts(message: any) {
  const parts = Array.isArray(message?.parts) ? message.parts : []
  return chatMessageMaterialKind(message) === 'assistant'
    && parts.some((part: any) => String(part?.type || '').trim() === 'tool')
}

function isToolResponse(message: any) {
  return isAsyncToolResultMessage(message) || String(message?.content || '').startsWith(TOOL_RESPONSE_PREFIX)
}

// 待确认判定与工具确认卡同源：调用状态与决策状态都必须是 needs_confirmation。
function isPendingConfirmationPart(part: any) {
  const decision = part?.decision && typeof part.decision === 'object' ? part.decision : null
  return (
    String(part?.state || '').trim() === 'needs_confirmation' &&
    String(decision?.status || '').trim() === 'needs_confirmation'
  )
}

// 轮 = 一次模型请求，对应区间内一条带工具的助手消息；调用次数按工具部件计。
function summarizeRange(messages: any[], start: number, end: number) {
  let rounds = 0
  let toolCalls = 0
  let pendingConfirmations = 0
  for (let index = start; index <= end; index++) {
    const message = messages[index]
    if (chatMessageMaterialKind(message) !== 'assistant') continue
    const parts = Array.isArray(message?.parts) ? message.parts : []
    const tools = parts.filter((part: any) => String(part?.type || '').trim() === 'tool')
    if (!tools.length) continue
    rounds++
    for (const part of tools) {
      toolCalls++
      if (isPendingConfirmationPart(part)) pendingConfirmations++
    }
  }
  return { rounds, toolCalls, pendingConfirmations }
}

// 同一次运行：工具部件落进来时，前面那几条同代的思考 / 正文就是这轮过程的开头。
function sameRun(previous: any, current: any) {
  const generationId = assistantRunGenerationId(previous)
  return !!generationId && generationId === assistantRunGenerationId(current)
}

export function findToolProcessRanges(messagesRaw: unknown, options?: ToolProcessOptions): ToolProcessRange[] {
  const messages = Array.isArray(messagesRaw) ? messagesRaw : []
  const isLive = typeof options?.isLive === 'function' ? options.isLive : null
  const ranges: ToolProcessRange[] = []
  // start 是过程起点；end 是「已确认属于过程」的最后一条：
  // 工具调用、过程中途的工具结果，或这次运行里还没收尾的过渡消息。
  // 一旦遇到已收尾的无工具最终回复即立刻闭合，绝不让后续插入的工具把它倒夹进过程。
  let start = -1
  let end = -1
  let lastClosedEnd = -1

  const close = () => {
    if (start >= 0 && end >= start) {
      ranges.push({ start, end, ...summarizeRange(messages, start, end) })
      lastClosedEnd = end
    }
    start = -1
    end = -1
  }

  messages.forEach((message: any, index: number) => {
    if (start < 0) {
      if (!hasToolParts(message)) return
      start = index
      end = index
      // 同一次运行里仍在进行中的先到思考/过渡消息属于这轮过程的开头，一并收进来；
      // 已收尾的无工具最终回复与更早闭合的区间边界绝不得倒吸进来。
      let back = index - 1
      while (
        back > lastClosedEnd &&
        chatMessageMaterialKind(messages[back]) === 'assistant' &&
        !hasToolParts(messages[back]) &&
        !!isLive?.(messages[back]) &&
        sameRun(messages[back], message)
      ) {
        start = back
        back--
      }
      return
    }
    if (hasToolParts(message) || isToolResponse(message)) {
      end = index
      return
    }
    if (chatMessageMaterialKind(message) === 'assistant') {
      // 运行中的过渡消息暂时留在过程内；无工具最终回复一旦收尾，立即闭合前一段过程。
      if (isLive?.(message)) {
        end = index
        return
      }
      close()
      return
    }
    close()
  })

  close()
  return ranges
}

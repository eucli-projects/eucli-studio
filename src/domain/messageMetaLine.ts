// 消息元信息行：操作栏左侧并排展示上下文、时间与明确标名的耗时。
// 用户消息是「上下文 · 时间」——发出去那一刻模型读到的规模；
// AI 回复是「供应商/模型id · 缓存率 · 上下文 · 首字 · 时间 · 输出耗时 · 总耗时」。
// 上下文与缓存率缺上游真值时显示问号；各项时间与耗时缺真值时直接不占位、绝不做跨字段兜底。

import { formatTokenEstimateShort } from './messageTokenUsage'
import { formatCacheRate, normalizeCacheRate } from './cacheRate'

export type MessageMetaLineInput = {
  modelText: string
  cacheRate: unknown
  contextTokens: unknown
  // 首字等待是已落定的回复事实；没有真值时为空串，不占位。
  firstTokenText: string
  timeText: string
  // 正文输出跨度；没有真值时为空串，不回退到总耗时。
  outputDurationText: string
  // 本轮模型调用总耗时；没有真值时为空串，不回退到输出跨度。
  totalDurationText: string
}

export type UserMessageMetaLineInput = {
  contextTokens: unknown
  timeText: string
}

export function buildUserMetaLine(input: UserMessageMetaLineInput): string {
  return [formatContextTokens(input.contextTokens), input.timeText].filter(Boolean).join(' · ')
}

export function buildAssistantMetaLine(input: MessageMetaLineInput): string {
  return [
    input.modelText,
    formatCacheRate(normalizeCacheRate(input.cacheRate)),
    formatContextTokens(input.contextTokens),
    input.firstTokenText,
    input.timeText,
    input.outputDurationText,
    input.totalDurationText,
  ]
    .filter(Boolean)
    .join(' · ')
}

// formatContextTokens 把上下文规模按 K 口径展示；非正数表示没有真值，显示问号。
export function formatContextTokens(input: unknown): string {
  const tokens = Math.floor(Number(input || 0))
  if (!Number.isFinite(tokens) || tokens <= 0) return '?'
  return formatTokenEstimateShort(tokens)
}

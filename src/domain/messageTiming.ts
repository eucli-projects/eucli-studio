// 消息耗时事实：业务端采集的毫秒耗时在视窗侧的归一化与严格单义读取。
// 每个读取函数只认自己唯一对应的事实字段，绝不做跨字段兜底：没有真值就是 0（不展示）。

export function normalizeDurationMs(input: unknown): number {
  const value = Number(input)
  if (!Number.isFinite(value) || value <= 0) return 0
  return Math.floor(value)
}

// resolveTextOutputDurationMs：纯正文输出跨度，只读正文部件的 durationMs，绝不回退到模型总耗时。
export function resolveTextOutputDurationMs(message: any): number {
  const parts = Array.isArray(message?.parts) ? message.parts : []
  for (const part of parts) {
    if (String(part?.type || '').trim() !== 'text') continue
    const duration = normalizeDurationMs(part?.durationMs)
    if (duration > 0) return duration
  }
  return 0
}

// resolveModelDurationMs：该轮模型调用总耗时，只读消息的 modelDurationMs，绝不回退到部件跨度。
export function resolveModelDurationMs(message: any): number {
  return normalizeDurationMs(message?.modelDurationMs)
}

// resolveFirstTokenDurationMs：首字等待时长，只读消息的 firstTokenMs。
export function resolveFirstTokenDurationMs(message: any): number {
  return normalizeDurationMs(message?.firstTokenMs)
}

// resolveToolResultDurationMs：异步工具返回消息对应的工具真实执行耗时，只读 toolDurationMs。
export function resolveToolResultDurationMs(message: any): number {
  return normalizeDurationMs(message?.toolDurationMs)
}

/**
 * 性能日志的后端通道：把「一批 JSONL 行 + 保留策略」整形为 RPC 参数，并把回执归一化。
 *
 * 为什么单独一层：
 * - 参数名与回执字段是外部契约（backend-go/perf_log.go），散落在采样器里会让同一份契约写两遍；
 * - 这一层只做「整形 + 归一化」，不缓存、不重试、不兜底。字段缺失或类型不对一律如实抛错，
 *   由上游缓冲把失败记进 stats —— 静默填默认值会让「日志写歪了」这件事永远看不见。
 */

import { AI_CHAT_DIRECT_METHOD } from '../../protocol/aiChatProtocol'

export type PerfLogLimits = {
  maxTotalMb: number
  maxFiles: number
  maxAgeDays: number
}

/** 直连调用通道；与 createAiChatDirectClient 的 invoke 签名一致。 */
export type PerfLogInvoke = (method: string, params?: unknown, options?: { timeoutMs?: number }) => Promise<unknown>

export type PerfLogAppendResult = {
  written: number
  dropped: number
  file: string
  bytes: number
}

export type PerfLogBackendStatus = {
  dir: string
  files: number
  bytes: number
  currentFile: string
  lastError: string
  /** lastError 发生的时间（毫秒时间戳）；没有错误时后端给 0。 */
  lastErrorAt: number
}

export type PerfLogClient = {
  append: (lines: string[], limits: PerfLogLimits) => Promise<PerfLogAppendResult>
  status: () => Promise<PerfLogBackendStatus>
  clear: () => Promise<{ removed: number; bytes: number }>
}

/**
 * 显式超时：一次挂死的往返会让上层缓冲的 in-flight 永久占用，从此再也不会有下一次投递。
 * 写盘是本地文件追加，给到秒级上限足够；清空要删多个文件，留同样的量级。
 */
const APPEND_TIMEOUT_MS = 15000
const STATUS_TIMEOUT_MS = 5000
const CLEAR_TIMEOUT_MS = 15000

type JsonRecord = Record<string, unknown>

function describeValue(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `数组(${value.length})`
  if (value === undefined) return 'undefined'
  return typeof value
}

function requireRecord(value: unknown, path: string): JsonRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${path} 必须是对象，收到 ${describeValue(value)}`)
  }
  return value as JsonRecord
}

function requireFiniteNumber(source: JsonRecord, key: string, path: string): number {
  const value = source[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${path}.${key} 必须是有限数字，收到 ${describeValue(value)}`)
  }
  return value
}

function requireText(source: JsonRecord, key: string, path: string): string {
  const value = source[key]
  if (typeof value !== 'string') {
    throw new TypeError(`${path}.${key} 必须是字符串，收到 ${describeValue(value)}`)
  }
  return value
}

/**
 * 保留策略只接受正整数：后端对 0 / 负数 / 小数一律回 BAD_REQUEST。
 * 本地先顶回去，是因为把它发出去只会换来一次注定失败的往返，
 * 而这次失败还会被缓冲计成一次投递失败、把已经攒好的行回灌重试。
 */
function requirePositiveInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${path} 必须是正整数（后端拒绝 0、负数与小数），收到 ${describeValue(value)}`)
  }
  return value
}

function resolveLimits(limits: PerfLogLimits, path: string): PerfLogLimits {
  const record = requireRecord(limits, path)
  return {
    maxTotalMb: requirePositiveInteger(record.maxTotalMb, `${path}.maxTotalMb`),
    maxFiles: requirePositiveInteger(record.maxFiles, `${path}.maxFiles`),
    maxAgeDays: requirePositiveInteger(record.maxAgeDays, `${path}.maxAgeDays`),
  }
}

/** 逐行校验并复制出一份新数组：投递期间调用方再改原数组，不能影响这一次请求的内容。 */
function resolveLines(lines: string[]): string[] {
  if (!Array.isArray(lines)) {
    throw new TypeError(`perfLog.append 的 lines 必须是字符串数组，收到 ${describeValue(lines)}`)
  }
  if (lines.length === 0) {
    throw new TypeError('perfLog.append 至少需要一行：后端会直接拒绝空批次')
  }
  return lines.map((line, index) => {
    if (typeof line !== 'string' || line.length === 0) {
      throw new TypeError(`perfLog.append 的 lines[${index}] 必须是非空字符串，收到 ${describeValue(line)}`)
    }
    return line
  })
}

export function createPerfLogClient(invoke: PerfLogInvoke): PerfLogClient {
  return {
    append: async (lines, limits) => {
      const result = await invoke(
        AI_CHAT_DIRECT_METHOD.perfLogAppend,
        { lines: resolveLines(lines), limits: resolveLimits(limits, 'perfLog.append limits') },
        { timeoutMs: APPEND_TIMEOUT_MS },
      )
      const receipt = requireRecord(result, 'perfLog.append 回执')
      return {
        written: requireFiniteNumber(receipt, 'written', 'perfLog.append 回执'),
        dropped: requireFiniteNumber(receipt, 'dropped', 'perfLog.append 回执'),
        file: requireText(receipt, 'file', 'perfLog.append 回执'),
        bytes: requireFiniteNumber(receipt, 'bytes', 'perfLog.append 回执'),
      }
    },

    status: async () => {
      // status 是纯查询：不带 params，避免后端把「无参数」和「空参数」理解成两件事。
      const result = await invoke(AI_CHAT_DIRECT_METHOD.perfLogStatus, undefined, { timeoutMs: STATUS_TIMEOUT_MS })
      const snapshot = requireRecord(result, 'perfLog.status 回执')
      return {
        dir: requireText(snapshot, 'dir', 'perfLog.status 回执'),
        files: requireFiniteNumber(snapshot, 'files', 'perfLog.status 回执'),
        bytes: requireFiniteNumber(snapshot, 'bytes', 'perfLog.status 回执'),
        currentFile: requireText(snapshot, 'currentFile', 'perfLog.status 回执'),
        lastError: requireText(snapshot, 'lastError', 'perfLog.status 回执'),
        // 缺这个字段说明后端和前端对不上：如实报错，不静默填 0（那会让错误永远显示成 1970 年）。
        lastErrorAt: requireFiniteNumber(snapshot, 'lastErrorAt', 'perfLog.status 回执'),
      }
    },

    clear: async () => {
      const result = await invoke(AI_CHAT_DIRECT_METHOD.perfLogClear, undefined, { timeoutMs: CLEAR_TIMEOUT_MS })
      const receipt = requireRecord(result, 'perfLog.clear 回执')
      return {
        removed: requireFiniteNumber(receipt, 'removed', 'perfLog.clear 回执'),
        bytes: requireFiniteNumber(receipt, 'bytes', 'perfLog.clear 回执'),
      }
    },
  }
}

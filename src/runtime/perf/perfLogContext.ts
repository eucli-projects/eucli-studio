/**
 * 性能事件的「现场快照」：卡顿发生的那一刻，用户在看哪条会话、宿主是什么状态。
 *
 * 为什么单拎一层：
 * - perfLog.ts（domain）只管一条日志长什么样，采样器只管判定卡顿，
 *   而「现场」必须跨模块读取既有事实（渲染探针 / 切换 span / 会话状态），把这些读取收在一处，
 *   事件构造就永远只面对一个 snapshot()。
 *
 * 两条硬约束：
 * 1. 读不到就是读不到：拿不准的字段如实给 null，绝不编 0 或编一个「大概如此」的默认值 ——
 *    事后分析会把这些字段当成事实用来定位问题，编出来的值比缺失更糟。
 * 2. snapshot() 只做浅读：不深拷贝会话对象、不遍历消息正文，最多在会话盒里找一次当前会话。
 */

import { readActiveChatSelection } from '../../domain/activeChatSelection'
import { currentSwitchSpan } from '../../domain/switchSpan'
import { workspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import { snapshotRenderProbe } from '../../diagnostics/renderProbe'

export type PerfLogContext = {
  visibility: 'visible' | 'hidden'
  /** 无 performance.memory 的宿主（非 Chromium / 测试环境）为 null。 */
  heapUsedMb: number | null
  dpr: number
  hardwareConcurrency: number
  /** 各渲染表面的 render 次数；探针关闭时全为 0，这是真实计数而不是缺失。 */
  renders: Record<string, number>
  /** 正在进行的切换（switchSpan）；没有进行中的切换时为 null。 */
  switch: { switchId: string; key: string } | null
  /** 当前目标会话；会话连目标身份都取不到时为 null。 */
  session: { kind: 'role' | 'group' | 'workspace'; targetId: string; chatId: string; messageCount: number } | null
}

export type PerfLogSessionKind = 'role' | 'group' | 'workspace'

/** id 只认字符串与有限数字：其余形状当作「没有这个字段」，而不是 String() 出一个 [object Object]。 */
function idOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function kindOf(value: unknown): PerfLogSessionKind | null {
  return value === 'role' || value === 'group' || value === 'workspace' ? value : null
}

/**
 * 页面可见性：watcher 的帧调度和事件里都要用它，所以是这一层的公开事实。
 * 非浏览器宿主（node / worker）没有隐藏态，按一直可见处理；'prerender' 等中间态也归入可见。
 */
export function readPageVisibility(): 'visible' | 'hidden' {
  if (typeof document === 'undefined') return 'visible'
  return document.visibilityState === 'hidden' ? 'hidden' : 'visible'
}

function readHeapUsedMb(): number | null {
  // performance.memory 是 Chromium 私有字段：拿不到就给 null，
  // 编一个 0 会让分析脚本把「没这个 API」误读成「堆是空的」。
  const memory = (performance as { memory?: { usedJSHeapSize?: unknown } } | undefined)?.memory
  const used = memory?.usedJSHeapSize
  if (typeof used !== 'number' || !Number.isFinite(used)) return null
  // 一位小数的 MB：日志要的是量级与趋势，浮点尾数只会让同一份文件难 diff。
  return Math.round((used / (1024 * 1024)) * 10) / 10
}

/**
 * 宿主能力的读取口对外公开：会话行的 metadata 与事件现场用的是同一个事实，
 * 两边各写一份归一规则，迟早会在 0 / NaN 这类边界上给出不一致的数字。
 */
export function readDevicePixelRatio(): number {
  const value = typeof window === 'undefined' ? undefined : window.devicePixelRatio
  // 没有窗口就没有缩放概念，1 表示「CSS 像素 = 设备像素」；0 / NaN 会让后续换算全变成 NaN。
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
}

export function readHardwareConcurrency(): number {
  const value = typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency
  // 同上：没有 navigator 时按单核算，这是「最小可用宿主」而不是对机器规格的猜测。
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1
}

/**
 * 平台标识：会话行要回答「这份日志来自 Windows 还是 macOS」。
 * 取不到就是空串 —— 编一个 'unknown' 会让「宿主没提供」和「宿主叫 unknown」无法区分。
 */
export function readPlatform(): string {
  const value = typeof navigator === 'undefined' ? '' : navigator.platform
  return typeof value === 'string' ? value.trim() : ''
}

function readSwitch(): PerfLogContext['switch'] {
  const span = currentSwitchSpan()
  return span ? { switchId: span.switchId, key: span.key } : null
}

/**
 * 当前选中身份。
 * 优先级与 state / stateAccessors 的 activeTargetKind 完全一致（draft 优先、data.ui 兜底）：
 * 两个读取点必须同源，否则日志里的会话身份会和界面上正在显示的那一条对不上。
 */
function readSelection(state: any): { kind: PerfLogSessionKind | null; targetId: string } {
  const draft = state?.draft
  const ui = state?.data?.ui
  const kind = kindOf(idOf(draft?.activeTargetKind) || idOf(ui?.activeTargetKind))
  if (!kind) return { kind: null, targetId: '' }
  const roleId = idOf(draft?.activeRoleId) || idOf(ui?.activeRoleId)
  if (kind === 'role') return { kind, targetId: roleId }
  if (kind === 'group') return { kind, targetId: idOf(draft?.activeGroupId) || idOf(ui?.activeGroupId) }
  // 工作区会话以 workspaceId::roleId 寻址：会话盒就按这个键存放。
  return { kind, targetId: workspaceRoleTargetId(idOf(draft?.activeWorkspaceId) || idOf(ui?.activeWorkspaceId), roleId) }
}

function readSession(state: any): PerfLogContext['session'] {
  const data = state?.data
  if (!data || typeof data !== 'object') return null
  const { kind, targetId } = readSelection(state)
  if (!kind || !targetId) return null

  const boxes = kind === 'group' ? data.chatsByGroup : kind === 'workspace' ? data.chatsByWorkspace : data.chatsByRole
  const box = boxes?.[targetId]
  if (!box || typeof box !== 'object') return null

  const chatId = readActiveChatSelection(box)
  if (!chatId) return null

  // 会话正文可能还没加载：这时只有「用户想看的 id」，没有消息可数。
  // 契约要求 messageCount 是事实，所以整条 session 给 null，而不是报一个 0 条的会话。
  const chats: unknown[] = Array.isArray(box.chats) ? box.chats : []
  const chat = chats.find((item) => idOf((item as { id?: unknown } | null)?.id) === chatId) as
    | { messages?: unknown }
    | undefined
  if (!chat) return null

  return {
    kind,
    targetId,
    chatId,
    // 会话对象存在但没有 messages 数组 = 确实一条消息都没有，这里的 0 是事实。
    messageCount: Array.isArray(chat.messages) ? chat.messages.length : 0,
  }
}

export function createPerfLogContext(input: { readState: () => any }): { snapshot: () => PerfLogContext } {
  function snapshot(): PerfLogContext {
    return {
      visibility: readPageVisibility(),
      heapUsedMb: readHeapUsedMb(),
      dpr: readDevicePixelRatio(),
      hardwareConcurrency: readHardwareConcurrency(),
      // 探针每次都给一份新对象：事件侧只能拿到快照，改不动探针内部的 Map。
      renders: snapshotRenderProbe().counts,
      switch: readSwitch(),
      session: readSession(input.readState()),
    }
  }

  return { snapshot }
}

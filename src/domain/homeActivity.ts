import { chatMetasFromBox, type ChatMeta } from './chatMeta'
import { normalizeWorkspaceIcon, workspaceIconImageSrc } from './workspaceIcon'
import { workspaceRolesInScope } from './workspaceRoleScope'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from './workspaceRoleTarget'

// 主页活跃热力图领域模型（单一事实源）：
// - 汇总全部角色（chatsByRole）与全部工作区（chatsByWorkspace）的会话消息条数；
// - 通过 UTC 整点小时桶（或已加载会话消息时间戳）精确折算为本地自然日 YYYY-MM-DD；
// - 输出 Git 贡献图同构的 53 周 × 7 天（周一至周日）矩阵、五档纯色强度阶梯与连续活跃统计。

export const HOME_HEATMAP_WEEKS = 53

export type HomeSessionScopeRef = {
  kind: 'role' | 'workspace'
  targetId: string
}

export type HomeHeatmapLevel = 0 | 1 | 2 | 3 | 4

export type HomeHeatmapCell = {
  dateKey: string
  displayDate: string
  weekday: string
  count: number
  level: HomeHeatmapLevel
  isToday: boolean
  isFuture: boolean
}

export type HomeHeatmapWeek = {
  weekKey: string
  days: HomeHeatmapCell[]
}

export type HomeHeatmapMonthLabel = {
  colIndex: number
  label: string
}

export type HomeActivityReport = {
  weeks: HomeHeatmapWeek[]
  monthLabels: HomeHeatmapMonthLabel[]
  yearMessages: number
  totalMessages: number
  activeDays: number
  currentStreak: number
  longestStreak: number
  totalSessions: number
  roleCount: number
  workspaceCount: number
}

export type HomeDaySessionEntry = {
  key: string
  targetKind: 'role' | 'workspace'
  targetId: string
  workspaceId: string
  workspaceName: string
  roleId: string
  roleName: string
  avatarImage: string
  chatId: string
  title: string
  lastMessagePreview: string
  dayMessageCount: number
  totalMessageCount: number
  updatedAt: number
}

const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function formatDisplayDate(date: Date): string {
  return `${date.getFullYear()} 年 ${pad2(date.getMonth() + 1)} 月 ${pad2(date.getDate())} 日`
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addLocalDays(base: Date, deltaDays: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays)
}

/** 周一为第 0 行，周日为第 6 行。 */
function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7
}

export function collectAllEntitySessionScopes(
  rolesRaw: readonly any[],
  workspacesRaw: readonly any[],
): HomeSessionScopeRef[] {
  const roles = Array.isArray(rolesRaw) ? rolesRaw : []
  const workspaces = Array.isArray(workspacesRaw) ? workspacesRaw : []
  const seen = new Set<string>()
  const out: HomeSessionScopeRef[] = []

  for (const role of roles) {
    const roleId = String(role?.id || '').trim()
    if (!roleId) continue
    const key = `role:${roleId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind: 'role', targetId: roleId })
  }

  for (const workspace of workspaces) {
    const workspaceId = String(workspace?.id || '').trim()
    if (!workspaceId) continue
    const scopedRoles = workspaceRolesInScope(workspace, roles as any[])
    for (const role of scopedRoles) {
      const roleId = String(role?.id || '').trim()
      const targetId = workspaceRoleTargetId(workspaceId, roleId)
      if (!targetId) continue
      const key = `workspace:${targetId}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ kind: 'workspace', targetId })
    }
  }

  return out
}

export function collectMissingEntitySessionScopes(
  data: any,
  rolesRaw: readonly any[],
  workspacesRaw: readonly any[],
): HomeSessionScopeRef[] {
  const all = collectAllEntitySessionScopes(rolesRaw, workspacesRaw)
  if (!data || typeof data !== 'object') return all
  const byRole = data.chatsByRole && typeof data.chatsByRole === 'object' ? data.chatsByRole : {}
  const byWorkspace = data.chatsByWorkspace && typeof data.chatsByWorkspace === 'object' ? data.chatsByWorkspace : {}

  return all.filter((scope) => {
    const box = scope.kind === 'workspace' ? byWorkspace[scope.targetId] : byRole[scope.targetId]
    if (!box || typeof box !== 'object') return true
    return !Array.isArray(box.chatMetas) && !Array.isArray(box.chatIds) && !Array.isArray(box.chats)
  })
}

function forEachMetaDailyCount(meta: ChatMeta, visit: (dateKey: string, count: number) => void): number {
  let metaTotal = 0
  if (meta.messageHourCounts && Object.keys(meta.messageHourCounts).length > 0) {
    for (const [hourKey, rawCount] of Object.entries(meta.messageHourCounts)) {
      const count = Math.floor(Number(rawCount) || 0)
      const hour = Number(hourKey)
      if (count <= 0 || !Number.isFinite(hour)) continue
      // 取整点中点折算本地日历日，对所有整点时区与夏令时切换均稳定无跳变
      const dateKey = formatLocalDateKey(new Date(hour * 3_600_000 + 1_800_000))
      visit(dateKey, count)
      metaTotal += count
    }
    return metaTotal
  }

  const fallbackCount = Math.max(0, Math.floor(Number(meta.messageCount || 0)))
  if (fallbackCount > 0) {
    const anchorMs = Number(meta.updatedAt || meta.createdAt || 0)
    if (Number.isFinite(anchorMs) && anchorMs > 0) {
      const dateKey = formatLocalDateKey(new Date(anchorMs))
      visit(dateKey, fallbackCount)
      return fallbackCount
    }
  }
  return 0
}

function accumulateMetaDailyCounts(meta: ChatMeta, dailyCounts: Map<string, number>): number {
  return forEachMetaDailyCount(meta, (dateKey, count) => {
    dailyCounts.set(dateKey, (dailyCounts.get(dateKey) || 0) + count)
  })
}

export function collectHomeDaySessions(
  data: any,
  rolesRaw: readonly any[],
  workspacesRaw: readonly any[],
  targetDateKey: string,
): HomeDaySessionEntry[] {
  const cleanDateKey = String(targetDateKey || '').trim()
  if (!cleanDateKey) return []

  const rolesById = new Map<string, any>()
  for (const role of Array.isArray(rolesRaw) ? rolesRaw : []) {
    const id = String(role?.id || '').trim()
    if (id) rolesById.set(id, role)
  }

  const workspacesById = new Map<string, any>()
  for (const ws of Array.isArray(workspacesRaw) ? workspacesRaw : []) {
    const id = String(ws?.id || '').trim()
    if (id) workspacesById.set(id, ws)
  }

  const seen = new Set<string>()
  const entries: HomeDaySessionEntry[] = []

  const collectFromGroup = (kind: 'role' | 'workspace', groupRaw: any) => {
    if (!groupRaw || typeof groupRaw !== 'object') return
    for (const [targetId, box] of Object.entries(groupRaw)) {
      if (!targetId || !box || typeof box !== 'object') continue
      const parsed = kind === 'workspace' ? parseWorkspaceRoleTargetId(targetId) : { workspaceId: '', roleId: targetId }
      const roleId = parsed.roleId
      const workspaceId = parsed.workspaceId
      if (!roleId || (kind === 'workspace' && !workspaceId)) continue

      const role = rolesById.get(roleId)
      const workspace = workspaceId ? workspacesById.get(workspaceId) : null
      const roleName = String(role?.name || '').trim() || roleId
      const workspaceName = workspaceId ? String(workspace?.name || '').trim() || workspaceId : ''
      const avatarImage =
        kind === 'workspace'
          ? workspaceIconImageSrc(normalizeWorkspaceIcon(workspace?.icon)) || String(role?.avatarImage || '').trim()
          : String(role?.avatarImage || '').trim()
      const fallbackTitle = kind === 'workspace' ? '工作区会话' : '新聊天'

      const metas = chatMetasFromBox(box, fallbackTitle)
      for (const meta of metas) {
        const key = `${kind}:${targetId}:${meta.id}`
        if (seen.has(key)) continue
        seen.add(key)

        let dayMessageCount = 0
        const totalFromHours = forEachMetaDailyCount(meta, (dKey, count) => {
          if (dKey === cleanDateKey) dayMessageCount += count
        })
        if (dayMessageCount <= 0) continue

        entries.push({
          key,
          targetKind: kind,
          targetId,
          workspaceId,
          workspaceName,
          roleId,
          roleName,
          avatarImage,
          chatId: meta.id,
          title: String(meta.title || '').trim() || fallbackTitle,
          lastMessagePreview: String(meta.lastMessagePreview || '').trim(),
          dayMessageCount,
          totalMessageCount: Math.max(meta.messageCount, totalFromHours),
          updatedAt: Number(meta.updatedAt || meta.createdAt || 0),
        })
      }
    }
  }

  collectFromGroup('role', data?.chatsByRole)
  collectFromGroup('workspace', data?.chatsByWorkspace)

  return entries.sort((a, b) => {
    if (b.dayMessageCount !== a.dayMessageCount) return b.dayMessageCount - a.dayMessageCount
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return a.key.localeCompare(b.key)
  })
}

function resolveThresholds(nonZeroCounts: number[]): [number, number, number] {
  if (!nonZeroCounts.length) return [2, 6, 14]
  const sorted = nonZeroCounts.slice().sort((a, b) => a - b)
  const max = sorted[sorted.length - 1]
  if (max <= 4) return [1, 2, 3]
  const q1 = Math.max(2, sorted[Math.floor(sorted.length * 0.25)])
  const q2 = Math.max(q1 + 1, sorted[Math.floor(sorted.length * 0.55)])
  const q3 = Math.max(q2 + 1, sorted[Math.floor(sorted.length * 0.82)])
  return [q1, q2, q3]
}

function levelForCount(count: number, thresholds: [number, number, number]): HomeHeatmapLevel {
  if (count <= 0) return 0
  if (count <= thresholds[0]) return 1
  if (count <= thresholds[1]) return 2
  if (count <= thresholds[2]) return 3
  return 4
}

export function aggregateHomeActivity(
  data: any,
  rolesRaw: readonly any[],
  workspacesRaw: readonly any[],
  nowDate: Date = new Date(),
): HomeActivityReport {
  const roles = Array.isArray(rolesRaw) ? rolesRaw.filter((r) => String(r?.id || '').trim()) : []
  const workspaces = Array.isArray(workspacesRaw) ? workspacesRaw.filter((w) => String(w?.id || '').trim()) : []

  const dailyCounts = new Map<string, number>()
  const seenSessions = new Set<string>()
  let totalMessages = 0

  const collectFromGroup = (kind: 'role' | 'workspace', groupRaw: any) => {
    if (!groupRaw || typeof groupRaw !== 'object') return
    for (const [targetId, box] of Object.entries(groupRaw)) {
      if (!targetId || !box || typeof box !== 'object') continue
      const metas = chatMetasFromBox(box)
      for (const meta of metas) {
        const sessionKey = `${kind}:${targetId}:${meta.id}`
        if (seenSessions.has(sessionKey)) continue
        seenSessions.add(sessionKey)
        totalMessages += accumulateMetaDailyCounts(meta, dailyCounts)
      }
    }
  }

  collectFromGroup('role', data?.chatsByRole)
  collectFromGroup('workspace', data?.chatsByWorkspace)

  const today = startOfLocalDay(nowDate)
  const todayKey = formatLocalDateKey(today)
  const currentWeekMonday = addLocalDays(today, -mondayIndex(today))
  const firstMonday = addLocalDays(currentWeekMonday, -(HOME_HEATMAP_WEEKS - 1) * 7)

  const windowCounts: number[] = []
  const rawGrid: Array<Array<{ date: Date; dateKey: string; count: number; isToday: boolean; isFuture: boolean }>> = []

  let yearMessages = 0
  let activeDays = 0
  let longestStreak = 0
  let runningStreak = 0
  const pastOrTodayActive: boolean[] = []

  for (let col = 0; col < HOME_HEATMAP_WEEKS; col += 1) {
    const colDays: Array<{ date: Date; dateKey: string; count: number; isToday: boolean; isFuture: boolean }> = []
    for (let row = 0; row < 7; row += 1) {
      const cellDate = addLocalDays(firstMonday, col * 7 + row)
      const dateKey = formatLocalDateKey(cellDate)
      const isFuture = cellDate.getTime() > today.getTime()
      const isToday = dateKey === todayKey
      const count = isFuture ? 0 : dailyCounts.get(dateKey) || 0
      if (!isFuture) {
        yearMessages += count
        if (count > 0) {
          activeDays += 1
          windowCounts.push(count)
          runningStreak += 1
          if (runningStreak > longestStreak) longestStreak = runningStreak
        } else {
          runningStreak = 0
        }
        pastOrTodayActive.push(count > 0)
      }
      colDays.push({ date: cellDate, dateKey, count, isToday, isFuture })
    }
    rawGrid.push(colDays)
  }

  // 当前连续活跃天数：若今天已有对话则从今天往前数；若今天尚未发言但昨天活跃，则保留截至昨天的连续记录
  let currentStreak = 0
  let cursor = pastOrTodayActive.length - 1
  if (cursor >= 0 && !pastOrTodayActive[cursor]) {
    cursor -= 1
  }
  while (cursor >= 0 && pastOrTodayActive[cursor]) {
    currentStreak += 1
    cursor -= 1
  }

  const thresholds = resolveThresholds(windowCounts)
  const weeks: HomeHeatmapWeek[] = rawGrid.map((colDays) => ({
    weekKey: colDays[0].dateKey,
    days: colDays.map((item) => ({
      dateKey: item.dateKey,
      displayDate: formatDisplayDate(item.date),
      weekday: WEEKDAY_NAMES[item.date.getDay()],
      count: item.count,
      level: item.isFuture ? 0 : levelForCount(item.count, thresholds),
      isToday: item.isToday,
      isFuture: item.isFuture,
    })),
  }))

  // 月份刻度：定位每个自然月在网格内首次出现的周列，并保留至少 3 列安全间距防重叠
  const monthLabels: HomeHeatmapMonthLabel[] = []
  let lastMonth = -1
  let lastLabelCol = -10
  rawGrid.forEach((colDays, colIndex) => {
    const firstOfMonth = colDays.find((d) => d.date.getDate() === 1) || (colIndex === 0 ? colDays[0] : null)
    if (!firstOfMonth) return
    const month = firstOfMonth.date.getMonth()
    if (month === lastMonth) return
    lastMonth = month
    if (colIndex === 0 && colDays[0].date.getDate() > 14) return
    if (colIndex - lastLabelCol < 3) return
    monthLabels.push({ colIndex, label: `${month + 1}月` })
    lastLabelCol = colIndex
  })

  return {
    weeks,
    monthLabels,
    yearMessages,
    totalMessages,
    activeDays,
    currentStreak,
    longestStreak,
    totalSessions: seenSessions.size,
    roleCount: roles.length,
    workspaceCount: workspaces.length,
  }
}

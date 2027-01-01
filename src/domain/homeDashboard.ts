import { sortChatListItemsOfBox } from './chatListOrdering'
import { runningSessionKey, type RunningSessionEntry, type RunningSessionStatusKey } from './runningSessions'
import { parseWorkspaceRoleTargetId, workspaceRoleTargetId } from './workspaceRoleTarget'

export type HomeGreeting = {
  title: string
  subtitle: string
}

export type HomeRecentSession = {
  key: string
  targetKind: 'role' | 'workspace'
  targetId: string
  roleId: string
  workspaceId: string
  chatId: string
  title: string
  preview: string
  targetName: string
  avatarImage: string
  updatedAt: number
  runningStatusKey: RunningSessionStatusKey | ''
  runningStatusLabel: string
}

export type HomeOverviewStats = {
  roleCount: number
  workspaceCount: number
  providerCount: number
  runningCount: number
  favoriteCount: number
  sessionCount: number
}

function cleanText(value: unknown): string {
  return String(value || '').trim()
}

/** 根据当前小时派生自然时段问候语（纯函数，便于测试与主题一致呈现）。 */
export function greetingForHour(hourRaw: number): HomeGreeting {
  const hour = ((Math.floor(hourRaw) % 24) + 24) % 24
  const subtitle = '挑选一位角色即刻开聊，或接着推进手头的对话。'
  if (hour >= 5 && hour < 11) return { title: '早安，开启今天的思考', subtitle }
  if (hour >= 11 && hour < 14) return { title: '午安，灵感随时在线', subtitle }
  if (hour >= 14 && hour < 19) return { title: '下午好，专注当下', subtitle }
  if (hour >= 19 && hour < 23) return { title: '晚上好，静享创作时刻', subtitle }
  return { title: '夜深了，思路依然清晰', subtitle }
}

/** 统计跨收藏夹去重后的已收藏会话总数。 */
export function countFavoriteChatRefs(data: any): number {
  const refsByFolder = data?.favorites?.chatRefsByFolderId
  if (!refsByFolder || typeof refsByFolder !== 'object') return 0
  const seen = new Set<string>()
  for (const list of Object.values(refsByFolder)) {
    if (!Array.isArray(list)) continue
    for (const ref of list) {
      const kind = cleanText((ref as any)?.targetKind) || 'role'
      const targetId = cleanText((ref as any)?.targetId)
      const roleId = cleanText((ref as any)?.roleId)
      const chatId = cleanText((ref as any)?.chatId)
      if (!targetId || !chatId) continue
      seen.add(`${kind}:${targetId}:${roleId}:${chatId}`)
    }
  }
  return seen.size
}

function countAllStoredSessions(data: any): number {
  const seen = new Set<string>()
  const byRole = data?.chatsByRole
  if (byRole && typeof byRole === 'object') {
    for (const [roleId, box] of Object.entries(byRole)) {
      for (const item of sortChatListItemsOfBox(box)) {
        const cid = cleanText(item?.id)
        if (cid) seen.add(`role:${roleId}:${cid}`)
      }
    }
  }
  const byWs = data?.chatsByWorkspace
  if (byWs && typeof byWs === 'object') {
    for (const [targetId, box] of Object.entries(byWs)) {
      for (const item of sortChatListItemsOfBox(box)) {
        const cid = cleanText(item?.id)
        if (cid) seen.add(`workspace:${targetId}:${cid}`)
      }
    }
  }
  return seen.size
}

/**
 * 跨全部角色与工作区聚合最近会话：
 * - 运行中的会话自动置顶并挂载实时运行标签；
 * - 其余会话按最近活跃时间倒序排列；
 * - 全量事实直接来自唯一状态源，不做假数拼接。
 */
export function collectRecentHomeSessions(input: {
  data: any
  roles: readonly any[]
  workspaces: readonly any[]
  runningSessions: readonly RunningSessionEntry[]
  limit?: number
}): HomeRecentSession[] {
  const { data, roles, workspaces, runningSessions, limit = 5 } = input
  const roleById = new Map<string, any>()
  for (const role of roles) {
    const id = cleanText(role?.id)
    if (id) roleById.set(id, role)
  }
  const workspaceById = new Map<string, any>()
  for (const ws of workspaces) {
    const id = cleanText(ws?.id)
    if (id) workspaceById.set(id, ws)
  }
  const runningByKey = new Map<string, RunningSessionEntry>()
  for (const entry of runningSessions) {
    if (entry.key) runningByKey.set(entry.key, entry)
  }

  const byKey = new Map<string, HomeRecentSession>()

  const upsertSession = (entry: HomeRecentSession) => {
    const prev = byKey.get(entry.key)
    if (!prev || entry.updatedAt > prev.updatedAt || (entry.runningStatusKey && !prev.runningStatusKey)) {
      byKey.set(entry.key, entry)
    }
  }

  const chatsByRole = data?.chatsByRole
  if (chatsByRole && typeof chatsByRole === 'object') {
    for (const [roleId, box] of Object.entries(chatsByRole)) {
      const role = roleById.get(roleId)
      if (!role) continue
      const roleName = cleanText(role?.name) || '角色'
      const avatarImage = cleanText(role?.avatarImage)
      for (const item of sortChatListItemsOfBox(box)) {
        const chatId = cleanText(item?.id)
        if (!chatId) continue
        const key = runningSessionKey('role', roleId, chatId)
        const running = runningByKey.get(key)
        upsertSession({
          key,
          targetKind: 'role',
          targetId: roleId,
          roleId,
          workspaceId: '',
          chatId,
          title: cleanText(item?.title) || '新对话',
          preview: cleanText(item?.lastMessagePreview),
          targetName: roleName,
          avatarImage,
          updatedAt: Number(running?.updatedAt || item?.updatedAt || item?.listAnchorAt || item?.createdAt || 0),
          runningStatusKey: running?.statusKey || '',
          runningStatusLabel: running?.statusLabel || '',
        })
      }
    }
  }

  const chatsByWorkspace = data?.chatsByWorkspace
  if (chatsByWorkspace && typeof chatsByWorkspace === 'object') {
    for (const [targetId, box] of Object.entries(chatsByWorkspace)) {
      const parsed = parseWorkspaceRoleTargetId(targetId)
      const workspace = workspaceById.get(parsed.workspaceId)
      const role = roleById.get(parsed.roleId)
      if (!workspace || !role) continue
      const wsName = cleanText(workspace?.name) || '工作区'
      const roleName = cleanText(role?.name) || '角色'
      const avatarImage = cleanText(role?.avatarImage)
      const normalizedTargetId = workspaceRoleTargetId(parsed.workspaceId, parsed.roleId)
      for (const item of sortChatListItemsOfBox(box)) {
        const chatId = cleanText(item?.id)
        if (!chatId) continue
        const key = runningSessionKey('workspace', normalizedTargetId, chatId)
        const running = runningByKey.get(key)
        upsertSession({
          key,
          targetKind: 'workspace',
          targetId: normalizedTargetId,
          roleId: parsed.roleId,
          workspaceId: parsed.workspaceId,
          chatId,
          title: cleanText(item?.title) || '新对话',
          preview: cleanText(item?.lastMessagePreview),
          targetName: `${wsName} / ${roleName}`,
          avatarImage,
          updatedAt: Number(running?.updatedAt || item?.updatedAt || item?.listAnchorAt || item?.createdAt || 0),
          runningStatusKey: running?.statusKey || '',
          runningStatusLabel: running?.statusLabel || '',
        })
      }
    }
  }

  // 正在运行但尚未同步到 chatMetas 的会话也确保可见
  for (const running of runningSessions) {
    if (!running.key || byKey.has(running.key)) continue
    upsertSession({
      key: running.key,
      targetKind: running.targetKind,
      targetId: running.targetId,
      roleId: running.roleId,
      workspaceId: running.workspaceId,
      chatId: running.sessionId,
      title: cleanText(running.title) || '进行中的对话',
      preview: '',
      targetName: cleanText(running.targetName) || '会话',
      avatarImage: cleanText(running.avatarImage),
      updatedAt: Number(running.updatedAt || 0),
      runningStatusKey: running.statusKey,
      runningStatusLabel: running.statusLabel,
    })
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      const aRunning = a.runningStatusKey ? 1 : 0
      const bRunning = b.runningStatusKey ? 1 : 0
      if (bRunning !== aRunning) return bRunning - aRunning
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
      return a.title.localeCompare(b.title)
    })
    .slice(0, Math.max(0, limit))
}

/** 汇总主页真实工作台体量计数。 */
export function collectHomeOverviewStats(input: {
  data: any
  roles: readonly any[]
  workspaces: readonly any[]
  providers: readonly any[]
  runningSessions: readonly RunningSessionEntry[]
}): HomeOverviewStats {
  return {
    roleCount: input.roles.length,
    workspaceCount: input.workspaces.length,
    providerCount: input.providers.length,
    runningCount: input.runningSessions.length,
    favoriteCount: countFavoriteChatRefs(input.data),
    sessionCount: countAllStoredSessions(input.data),
  }
}

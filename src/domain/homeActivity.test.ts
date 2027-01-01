import { describe, expect, it } from 'vitest'
import {
  HOME_HEATMAP_WEEKS,
  aggregateHomeActivity,
  collectAllEntitySessionScopes,
  collectHomeDaySessions,
  collectMissingEntitySessionScopes,
  formatLocalDateKey,
} from './homeActivity'

function localNoonMs(year: number, month1: number, day: number): number {
  return new Date(year, month1 - 1, day, 12, 0, 0, 0).getTime()
}

describe('主页全角色与全工作区每日对话消息热力图聚合（homeActivity）', () => {
  const roles = [{ id: 'role-a', name: '架构师' }, { id: 'role-b', name: '代码审查' }]
  const workspaces = [
    { id: 'ws-core', name: '核心仓', registeredRoleIds: ['role-a', 'role-b'] },
  ]

  it('枚举全部角色与工作区会话作用域，并精准筛出尚未预热的缺失作用域', () => {
    const allScopes = collectAllEntitySessionScopes(roles, workspaces)
    expect(allScopes).toEqual([
      { kind: 'role', targetId: 'role-a' },
      { kind: 'role', targetId: 'role-b' },
      { kind: 'workspace', targetId: 'ws-core::role-a' },
      { kind: 'workspace', targetId: 'ws-core::role-b' },
    ])

    const partialData = {
      chatsByRole: { 'role-a': { chatMetas: [] } },
      chatsByWorkspace: { 'ws-core::role-b': { chatMetas: [] } },
    }
    expect(collectMissingEntitySessionScopes(partialData, roles, workspaces)).toEqual([
      { kind: 'role', targetId: 'role-b' },
      { kind: 'workspace', targetId: 'ws-core::role-a' },
    ])
  })

  it('精确汇总全部角色与工作区在每一天的消息条数（含跨天会话与内存中活跃会话），生成 53 周 × 7 天矩阵与连续活跃指标', () => {
    const nowDate = new Date(2027, 0, 1, 18, 0, 0, 0) // 2027-01-01 星期五
    const dec30Ms = localNoonMs(2026, 12, 30)
    const dec31Ms = localNoonMs(2026, 12, 31)
    const jan01Ms = localNoonMs(2027, 1, 1)
    const oct14Ms = localNoonMs(2026, 10, 14)

    const dec30Hour = String(Math.floor(dec30Ms / 3_600_000))
    const dec31Hour = String(Math.floor(dec31Ms / 3_600_000))
    const oct14Hour = String(Math.floor(oct14Ms / 3_600_000))

    const data = {
      chatsByRole: {
        // role-a：一条来自服务端索引摘要的跨天冷会话（12月30日 4 条 + 12月31日 6 条），未加载完整正文
        'role-a': {
          chatMetas: [
            {
              id: 'cold-multiday',
              title: '跨天架构推演',
              createdAt: dec30Ms,
              updatedAt: dec31Ms,
              messageCount: 10,
              messageHourCounts: {
                [dec30Hour]: 4,
                [dec31Hour]: 6,
              },
            },
          ],
          chats: [],
        },
        // role-b：一条内存中正在进行的今日活跃会话（1月1日 3 条消息）
        'role-b': {
          chatMetas: [],
          chats: [
            {
              id: 'live-today',
              title: '今日审查',
              createdAt: jan01Ms,
              updatedAt: jan01Ms,
              messages: [
                { id: 'm1', role: 'user', type: 'user', content: 'q1', createdAt: jan01Ms },
                { id: 'm2', role: 'assistant', type: 'assistant', content: 'a1', createdAt: jan01Ms + 1000 },
                { id: 'm3', role: 'user', type: 'user', content: 'q2', createdAt: jan01Ms + 2000 },
              ],
            },
          ],
        },
      },
      chatsByWorkspace: {
        // 工作区会话：10月14日 15 条 + 12月31日再叠加 2 条（与 role-a 同日累加 = 8 条）
        'ws-core::role-a': {
          chatMetas: [
            {
              id: 'ws-session-1',
              title: '工作区重构',
              createdAt: oct14Ms,
              updatedAt: dec31Ms,
              messageCount: 17,
              messageHourCounts: {
                [oct14Hour]: 15,
                [dec31Hour]: 2,
              },
            },
          ],
          chats: [],
        },
      },
    }

    const report = aggregateHomeActivity(data, roles, workspaces, nowDate)

    expect(report.weeks.length).toBe(HOME_HEATMAP_WEEKS)
    for (const week of report.weeks) {
      expect(week.days.length).toBe(7)
    }

    // 精确按日合并：10-14 = 15，12-30 = 4，12-31 = 6 + 2 = 8，01-01 = 3；合计 30 条消息
    const allCells = report.weeks.flatMap((w) => w.days)
    const byDate = new Map(allCells.map((cell) => [cell.dateKey, cell]))

    expect(byDate.get('2026-10-14')?.count).toBe(15)
    expect(byDate.get('2026-12-30')?.count).toBe(4)
    expect(byDate.get('2026-12-31')?.count).toBe(8)
    expect(byDate.get('2027-01-01')?.count).toBe(3)
    expect(byDate.get('2027-01-01')?.isToday).toBe(true)
    // 本周六、周日属于未来日期，标记为 isFuture
    expect(byDate.get('2027-01-02')?.isFuture).toBe(true)
    expect(byDate.get('2027-01-03')?.isFuture).toBe(true)

    expect(report.yearMessages).toBe(30)
    expect(report.totalSessions).toBe(3)
    expect(report.activeDays).toBe(4)
    // 12-30、12-31、01-01 连续活跃 3 天
    expect(report.currentStreak).toBe(3)
    expect(report.longestStreak).toBe(3)
    expect(report.roleCount).toBe(2)
    expect(report.workspaceCount).toBe(1)
    expect(report.monthLabels.length).toBeGreaterThanOrEqual(10)
    expect(formatLocalDateKey(nowDate)).toBe('2027-01-01')

    // 点击 2026-12-31：汇总出当天有消息的 2 条会话（role-a 6 条 + 工作区 ws-core 2 条 = 8 条），按当日消息数降序排列
    const dec31Sessions = collectHomeDaySessions(data, roles, workspaces, '2026-12-31')
    expect(dec31Sessions.map((item) => ({
      targetKind: item.targetKind,
      workspaceId: item.workspaceId,
      roleId: item.roleId,
      chatId: item.chatId,
      title: item.title,
      dayMessageCount: item.dayMessageCount,
    }))).toEqual([
      {
        targetKind: 'role',
        workspaceId: '',
        roleId: 'role-a',
        chatId: 'cold-multiday',
        title: '跨天架构推演',
        dayMessageCount: 6,
      },
      {
        targetKind: 'workspace',
        workspaceId: 'ws-core',
        roleId: 'role-a',
        chatId: 'ws-session-1',
        title: '工作区重构',
        dayMessageCount: 2,
      },
    ])
    expect(dec31Sessions[0].roleName).toBe('架构师')
    expect(dec31Sessions[1].workspaceName).toBe('核心仓')

    // 无消息日期返回空列表
    expect(collectHomeDaySessions(data, roles, workspaces, '2026-11-11')).toEqual([])
  })
})

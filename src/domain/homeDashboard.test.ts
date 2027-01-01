import { describe, expect, it } from 'vitest'
import type { RunningSessionEntry } from './runningSessions'
import {
  collectHomeOverviewStats,
  collectRecentHomeSessions,
  countFavoriteChatRefs,
  greetingForHour,
} from './homeDashboard'

const roles = [
  { id: 'role-a', name: '架构师', avatarImage: 'data:image/png;base64,a' },
  { id: 'role-b', name: '文档审校', avatarImage: '' },
]

const workspaces = [
  { id: 'ws-1', name: '核心研发工作区', directories: [{ path: '/core' }], registeredRoleIds: ['role-a', 'role-b'] },
]

const baseData = {
  roles,
  workspaces,
  favorites: {
    folders: [{ id: 'f1', name: '常用' }],
    chatRefsByFolderId: {
      f1: [
        { targetKind: 'role', targetId: 'role-a', roleId: '', chatId: 'c1' },
        { targetKind: 'workspace', targetId: 'ws-1', roleId: 'role-a', chatId: 'wc1' },
      ],
      f2: [
        // 同一会话被放进两个收藏夹时按去重计数
        { targetKind: 'role', targetId: 'role-a', roleId: '', chatId: 'c1' },
      ],
    },
  },
  chatsByRole: {
    'role-a': {
      chatMetas: [
        { id: 'c1', title: '系统分层评审', lastMessagePreview: '建议收敛边界', updatedAt: 500 },
        { id: 'c2', title: '较早记录', lastMessagePreview: '已归档', updatedAt: 100 },
      ],
    },
    'role-b': {
      chatMetas: [
        { id: 'c3', title: '文档错漏核对', lastMessagePreview: '第三章需更新', updatedAt: 400 },
      ],
    },
  },
  chatsByWorkspace: {
    'ws-1::role-a': {
      chatMetas: [
        { id: 'wc1', title: '工作区重构方案', lastMessagePreview: '拆分核心模块', updatedAt: 600 },
      ],
    },
  },
}

describe('主页聚合领域推导（homeDashboard）', () => {
  it('按小时返回对应的时段问候语', () => {
    expect(greetingForHour(8).title).toContain('早安')
    expect(greetingForHour(12).title).toContain('午安')
    expect(greetingForHour(16).title).toContain('下午好')
    expect(greetingForHour(21).title).toContain('晚上好')
    expect(greetingForHour(2).title).toContain('夜深了')
  })

  it('跨角色与工作区汇总最近会话：运行中会话置顶，其余按更新时间倒序', () => {
    const running: RunningSessionEntry[] = [
      {
        key: 'role:role-b:c3',
        targetKind: 'role',
        targetId: 'role-b',
        roleId: 'role-b',
        workspaceId: '',
        sessionId: 'c3',
        title: '文档错漏核对',
        targetName: '文档审校',
        avatarImage: '',
        statusKey: 'running',
        statusLabel: '生成中',
        updatedAt: 900,
      },
    ]

    const list = collectRecentHomeSessions({
      data: baseData,
      roles,
      workspaces,
      runningSessions: running,
      limit: 3,
    })

    expect(list.map((it) => it.chatId)).toEqual(['c3', 'wc1', 'c1'])
    expect(list[0].runningStatusKey).toBe('running')
    expect(list[0].runningStatusLabel).toBe('生成中')
    expect(list[1].targetKind).toBe('workspace')
    expect(list[1].targetName).toBe('核心研发工作区 / 架构师')
    expect(list[2].targetKind).toBe('role')
    expect(list[2].targetName).toBe('架构师')
    expect(list[2].avatarImage).toBe('data:image/png;base64,a')
  })

  it('统计收藏条目自动去重，并准确输出总览真实计数', () => {
    expect(countFavoriteChatRefs(baseData)).toBe(2)

    const stats = collectHomeOverviewStats({
      data: baseData,
      roles,
      workspaces,
      providers: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
      runningSessions: [],
    })
    expect(stats).toEqual({
      roleCount: 2,
      workspaceCount: 1,
      providerCount: 3,
      runningCount: 0,
      favoriteCount: 2,
      sessionCount: 4,
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { DeskEntry } from '../domain/desks'
import { createDeskSpace, defaultSessionDesks, DEFAULT_DESK_ID, updateDeskItems } from '../domain/deskSpaces'
import {
  deskEntryNoticeKey,
  resolveBackgroundDesksNoticeSummary,
  resolveDeskNoticeDot,
  resolveDeskSpaceNoticeDot,
} from './deskNotice'

function entry(overrides: Partial<DeskEntry> = {}): DeskEntry {
  return {
    targetKind: 'role',
    targetId: 'role-a',
    roleId: '',
    chatId: 'chat-1',
    addedAt: 0,
    key: 'role::role-a::::chat-1',
    status: 'loaded',
    title: '甲会话',
    targetName: '甲角色',
    roleName: '',
    avatarImage: '',
    roleAvatarImage: '',
    contextTokens: 0,
    ...overrides,
  }
}

function roleRef(chatId: string) {
  return { targetKind: 'role' as const, targetId: 'role-a', roleId: '', chatId, addedAt: 1 }
}

function wsRef(chatId: string) {
  return { targetKind: 'workspace' as const, targetId: 'ws-1', roleId: 'role-b', chatId, addedAt: 1 }
}

describe('桌面条目通知点', () => {
  it('角色条目的键就是三段直连', () => {
    expect(deskEntryNoticeKey(entry())).toBe('role:role-a:chat-1')
  })

  it('工作区条目折回「工作区|角色」再拼键，通知与运行卡都认这一把', () => {
    expect(
      deskEntryNoticeKey(entry({ targetKind: 'workspace', targetId: 'ws-1', roleId: 'role-b', chatId: 'chat-2' })),
    ).toBe('workspace:ws-1::role-b:chat-2')
  })

  it('三种状态按「要人动手」排序：等待确认压过异常中断，异常中断压过已完成', () => {
    expect(
      resolveDeskNoticeDot({ notice: { kind: 'completed', changedAt: 1 }, waitingConfirmation: true }),
    ).toBe('waiting_confirmation')
    expect(
      resolveDeskNoticeDot({ notice: { kind: 'interrupted', changedAt: 1 }, waitingConfirmation: true }),
    ).toBe('waiting_confirmation')
    expect(
      resolveDeskNoticeDot({ notice: { kind: 'interrupted', changedAt: 1 }, waitingConfirmation: false }),
    ).toBe('error')
    expect(
      resolveDeskNoticeDot({ notice: { kind: 'completed', changedAt: 1 }, waitingConfirmation: false }),
    ).toBe('completed')
  })

  it('既没通知也不等待确认时不画点', () => {
    expect(resolveDeskNoticeDot({ notice: undefined, waitingConfirmation: false })).toBe('')
  })
})

describe('多桌面后台状态点聚合', () => {
  it('按 黄 > 红 > 绿 优先级收敛单张桌面的最高提醒，且忽略正在看的会话', () => {
    const base = updateDeskItems(defaultSessionDesks(), DEFAULT_DESK_ID, () => ({
      items: [
        { type: 'chat', chat: roleRef('c-done') },
        {
          type: 'group',
          group: {
            id: 'g-1',
            name: '组',
            color: '',
            collapsed: true,
            chats: [roleRef('c-err'), wsRef('c-wait')],
            createdAt: 1,
            updatedAt: 1,
          },
        },
      ],
    }))
    const desk = base.desks[0]

    expect(
      resolveDeskSpaceNoticeDot(
        desk,
        '',
        {
          'role:role-a:c-done': { kind: 'completed', changedAt: 1 },
          'role:role-a:c-err': { kind: 'interrupted', changedAt: 2 },
        },
        new Set(['workspace:ws-1::role-b:c-wait']),
      ),
    ).toBe('waiting_confirmation')

    // 正在看 c-wait 时，跳过它，由下一优先级红点接管
    expect(
      resolveDeskSpaceNoticeDot(
        desk,
        'c-wait',
        {
          'role:role-a:c-done': { kind: 'completed', changedAt: 1 },
          'role:role-a:c-err': { kind: 'interrupted', changedAt: 2 },
        },
        new Set(['workspace:ws-1::role-b:c-wait']),
      ),
    ).toBe('error')
  })

  it('聚合后台桌面提醒到顶部按钮，且不把当前桌面本身的提醒算成后台提醒', () => {
    const step1 = createDeskSpace(defaultSessionDesks(), { name: '桌面二' })
    const step2 = createDeskSpace(step1.desks, { name: '桌面三' })
    const desk2Id = step1.created.id
    const desk3Id = step2.created.id

    let desks = updateDeskItems(step2.desks, DEFAULT_DESK_ID, () => ({
      items: [{ type: 'chat', chat: roleRef('c-active-desk') }],
    }))
    desks = updateDeskItems(desks, desk2Id, () => ({
      items: [{ type: 'chat', chat: roleRef('c-bg-done') }],
    }))
    desks = updateDeskItems(desks, desk3Id, () => ({
      items: [{ type: 'chat', chat: roleRef('c-bg-err') }],
    }))

    // 当前看默认桌面：桌面二绿、桌面三红 -> 顶部按钮汇总为红
    const summary1 = resolveBackgroundDesksNoticeSummary(
      desks,
      DEFAULT_DESK_ID,
      '',
      {
        'role:role-a:c-active-desk': { kind: 'interrupted', changedAt: 1 },
        'role:role-a:c-bg-done': { kind: 'completed', changedAt: 2 },
        'role:role-a:c-bg-err': { kind: 'interrupted', changedAt: 3 },
      },
      new Set(),
    )
    expect(summary1.dotByDeskId[desk2Id]).toBe('completed')
    expect(summary1.dotByDeskId[desk3Id]).toBe('error')
    expect(summary1.backgroundTopDot).toBe('error')

    // 若只有当前桌面有提醒，后台全部静默 -> 顶部按钮不亮后台点
    const summary2 = resolveBackgroundDesksNoticeSummary(
      desks,
      DEFAULT_DESK_ID,
      '',
      { 'role:role-a:c-active-desk': { kind: 'completed', changedAt: 1 } },
      new Set(),
    )
    expect(summary2.backgroundTopDot).toBe('')
  })
})

import { describe, expect, it } from 'vitest'
import {
  applyRunInterjectionQueueProjection,
  clearRunInterjectionQueueProjection,
  mergeReturnedInterjectionsIntoDraft,
  readRunInterjectionQueue,
  restoreReturnedInterjectionsToSessionDraft,
} from './runInterjectionQueue'

const SAMPLE_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('runInterjectionQueue 领域投影与退回回填', () => {
  it('按单调 revision 投影队列，忽略旧版本快照防止 HTTP 与 WS 乱序复活', () => {
    const state: any = {}

    const changed1 = applyRunInterjectionQueueProjection(state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      revision: 2,
      items: [{ id: 'inj-1', message: '第二版', attachments: [], createdAt: 200 }],
    })
    expect(changed1).toBe(true)
    expect(readRunInterjectionQueue(state, 'run-1')).toHaveLength(1)
    expect(readRunInterjectionQueue(state, 'run-1')[0].message).toBe('第二版')

    // 旧 revision=1 到达必须被忽略
    const changedOld = applyRunInterjectionQueueProjection(state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      revision: 1,
      items: [{ id: 'inj-0', message: '旧版', attachments: [], createdAt: 100 }],
    })
    expect(changedOld).toBe(false)
    expect(readRunInterjectionQueue(state, 'run-1')[0].id).toBe('inj-1')

    // 新 revision=3 清空队列
    const changedCleared = applyRunInterjectionQueueProjection(state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      revision: 3,
      items: [],
    })
    expect(changedCleared).toBe(true)
    expect(readRunInterjectionQueue(state, 'run-1')).toEqual([])

    // 再来旧 revision=2 不得把已清空的条目复活
    const changedStale = applyRunInterjectionQueueProjection(state, {
      runId: 'run-1',
      roleId: 'role-a',
      sessionId: 'chat-1',
      revision: 2,
      items: [{ id: 'inj-1', message: '幽灵复活', attachments: [], createdAt: 200 }],
    })
    expect(changedStale).toBe(false)
    expect(readRunInterjectionQueue(state, 'run-1')).toEqual([])
  })

  it('终态清理保留高水位并清空可见列表', () => {
    const state: any = {}
    applyRunInterjectionQueueProjection(state, {
      runId: 'run-2',
      roleId: 'role-a',
      sessionId: 'chat-1',
      revision: 4,
      items: [{ id: 'inj-a', message: 'hi', attachments: [], createdAt: 1 }],
    })

    expect(clearRunInterjectionQueueProjection(state, 'run-2')).toBe(true)
    expect(readRunInterjectionQueue(state, 'run-2')).toEqual([])
    expect(clearRunInterjectionQueueProjection(state, 'run-2')).toBe(false)
  })

  it('退回条目合并回草稿：保留多条顺序、图片附件与用户输入框已有新内容', () => {
    const merged = mergeReturnedInterjectionsIntoDraft(
      { input: '刚刚又打的字', images: [{ id: 'img-existing', name: 'old.png', dataUrl: SAMPLE_DATA_URL }] },
      [
        { id: 'inj-1', message: '第一条插话', attachments: [], createdAt: 1 },
        {
          id: 'inj-2',
          message: '第二条带图',
          attachments: [{ kind: 'image', name: 'shot.png', mime: 'image/png', dataUrl: SAMPLE_DATA_URL }],
          createdAt: 2,
        },
      ],
    )

    expect(merged.input).toBe('第一条插话\n\n第二条带图\n\n刚刚又打的字')
    expect(merged.images).toHaveLength(2)
    expect(merged.images[0].id).toBe('img-existing')
    expect(merged.images[1].name).toBe('shot.png')
    expect(merged.images[1].dataUrl).toBe(SAMPLE_DATA_URL)
  })

  it('退回事件按精确会话草稿格回填并防重复回填', () => {
    const state: any = {
      data: {
        ui: { activeTargetKind: 'role', activeRoleId: 'role-a' },
        chatsByRole: { 'role-a': { activeChatId: 'chat-1', chats: [], chatMetas: [] } },
      },
      draft: { activeTargetKind: 'role', activeRoleId: 'role-a', input: '', images: [] },
      activeSessionComposerDraftKey: 'role:role-a:session:chat-1',
      sessionComposerDrafts: {
        'role:role-a:session:chat-1': { input: '', images: [] },
      },
    }

    const payload = {
      runId: 'run-1',
      roleId: 'role-a',
      workspaceId: '',
      sessionId: 'chat-1',
      action: 'returned' as const,
      revision: 5,
      items: [],
      returnedItems: [
        {
          id: 'inj-10',
          message: '退回的文字',
          attachments: [{ kind: 'image', name: 'a.png', mime: 'image/png', dataUrl: SAMPLE_DATA_URL }],
          createdAt: 100,
        },
      ],
      reason: 'cancelled',
    }

    const first = restoreReturnedInterjectionsToSessionDraft(state, payload)
    expect(first).toBe(true)
    expect(state.sessionComposerDrafts['role:role-a:session:chat-1'].input).toBe('退回的文字')
    expect(state.sessionComposerDrafts['role:role-a:session:chat-1'].images).toHaveLength(1)
    expect(state.draft.input).toBe('退回的文字')
    expect(state.draft.images).toHaveLength(1)

    // 重复投递同一批次绝不重复拼接
    const second = restoreReturnedInterjectionsToSessionDraft(state, payload)
    expect(second).toBe(false)
    expect(state.draft.input).toBe('退回的文字')
    expect(state.draft.images).toHaveLength(1)
  })
})

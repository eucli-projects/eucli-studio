// @vitest-environment happy-dom
//
// 会话分支视图导航、同级切换、删除回退（含失败回滚）、右键菜单与会话切换回归套件。
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { refreshScopes } from '../domain/uiRefreshScope'
import {
  buildBranchHarness,
  clickTreeNodeByText,
  mountBranchApp,
  openBranchTree,
  revealRowActions,
  settle,
  visibleMids,
} from '../testing/branchViewHarness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('AiChatApp 会话分支导航、同级切换、删除回退与会话切换回归套件', () => {
  let mounted: ReturnType<typeof mountBranchApp> | null = null

  afterEach(() => {
    mounted?.unmount()
    mounted = null
  })

  function mount(controller: any) {
    mounted = mountBranchApp(controller)
    return mounted.host
  }

  it('场景 8：首轮回复重生成后的同级分支切换按钮（上一个/下一个分支）可用且正确来回切换', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '首轮问题', parentMessageId: '', branchId: 'main', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '首轮回复版本1', parentMessageId: 'u1', branchId: 'main', createdAt: 2000 },
            { id: 'a1b', type: 'assistant', content: '首轮回复版本2', parentMessageId: 'u1', branchId: 'branch-a1b', createdAt: 3000 },
          ],
        },
      ],
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1b'])

      const rowB = revealRowActions(container, 'a1b')
      const prevBtn = rowB.querySelector('button[aria-label="上一个分支"]') as HTMLButtonElement | null
      expect(prevBtn).not.toBeNull()
      expect(prevBtn!.disabled).toBe(false)

      act(() => {
        prevBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      const rowA = revealRowActions(container, 'a1')
      const nextBtn = rowA.querySelector('button[aria-label="下一个分支"]') as HTMLButtonElement | null
      expect(nextBtn).not.toBeNull()
      expect(nextBtn!.disabled).toBe(false)

      act(() => {
        nextBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1b'])
    } finally {
      sc.stop()
    }
  })

  it('场景 17：工具回合中直接挂在助手消息下的同级兄弟（u1 -> a1 -> a2 / a2b）支持上一个/下一个分支切换', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '执行工具', parentMessageId: '', branchId: 'main', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '第一回合工具调用', parentMessageId: 'u1', branchId: 'main', createdAt: 2000 },
            { id: 'a2', type: 'assistant', content: '工具汇总旧版', parentMessageId: 'a1', branchId: 'main', createdAt: 3000 },
            { id: 'a2b', type: 'assistant', content: '工具汇总新版', parentMessageId: 'a1', branchId: 'branch-a2b', createdAt: 4000 },
          ],
        },
      ],
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'a2b'])

      const rowB = revealRowActions(container, 'a2b')
      const prevBtn = rowB.querySelector('button[aria-label="上一个分支"]') as HTMLButtonElement | null
      expect(prevBtn).not.toBeNull()
      expect(prevBtn!.disabled).toBe(false)

      act(() => {
        prevBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'a2'])

      const rowA = revealRowActions(container, 'a2')
      const nextBtn = rowA.querySelector('button[aria-label="下一个分支"]') as HTMLButtonElement | null
      expect(nextBtn).not.toBeNull()
      expect(nextBtn!.disabled).toBe(false)

      act(() => {
        nextBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'a2b'])
    } finally {
      sc.stop()
    }
  })

  it('场景 9：单线会话删掉末尾节点 a2 退回 u2 后，u2 仍是末尾（atEnd=true），新回复到达自然跟随', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: '二问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '二答待删', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
      ],
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2'])

      const rowA2 = revealRowActions(container, 'a2')
      const delBtn = rowA2.querySelector('button[aria-label="删除消息"]') as HTMLButtonElement | null
      expect(delBtn).not.toBeNull()
      act(() => {
        delBtn!.click()
      })
      await settle()

      const confirmBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '删除')
      expect(confirmBtn).toBeTruthy()
      await act(async () => {
        confirmBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2'])

      sc.serverSessions.get('chat-1').messages.push({
        id: 'a2-fresh',
        type: 'assistant',
        content: '删除后的新回复',
        parentMessageId: 'u2',
        branchId: 'main',
        createdAt: 5000,
        updatedAt: 5000,
      })
      act(() => {
        sc.applyServerSessionToClient('chat-1')
        sc.controller.emitScope(refreshScopes.session('role', 'role-1', 'chat-1'))
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u2', 'a2-fresh'])
    } finally {
      sc.stop()
    }
  })

  it('场景 10：删除多分支其中一支时退回父节点并停住（不滑入另一兄弟），删未看的分支时视图不动', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答版本1', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'a1b', type: 'assistant', content: '一答版本2', parentMessageId: 'u1', branchId: 'branch-a1b', createdAt: 3000 },
            { id: 'a1c', type: 'assistant', content: '一答版本3', parentMessageId: 'u1', branchId: 'branch-a1c', createdAt: 4000 },
          ],
        },
      ],
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1c'])

      // 先删未看的旁枝 a1：当前在看 a1c，视图丝毫不动
      await act(async () => {
        await sc.controller.actions.deleteMessage('a1')
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1c'])

      // 再删正在看的 a1c：u1 下面还有兄弟 a1b，退回到 u1 且停住（不滑入 a1b）
      const rowA1c = revealRowActions(container, 'a1c')
      const delBtn = rowA1c.querySelector('button[aria-label="删除消息"]') as HTMLButtonElement | null
      act(() => {
        delBtn!.click()
      })
      await settle()
      const confirmBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '删除')
      await act(async () => {
        confirmBtn!.click()
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1'])
    } finally {
      sc.stop()
    }
  })

  it('场景 18：删除请求在服务端失败时，预退回的视图位置自动回滚恢复到原消息', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'a1b', type: 'assistant', content: '待删但失败的回复', parentMessageId: 'u1', branchId: 'branch-a1b', createdAt: 3000 },
          ],
        },
      ],
      onNetRequest: async (req) => {
        if (req.method === 'DELETE') {
          throw new Error('simulated delete rejected')
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1b'])

      const rowA1b = revealRowActions(container, 'a1b')
      const delBtn = rowA1b.querySelector('button[aria-label="删除消息"]') as HTMLButtonElement | null
      act(() => {
        delBtn!.click()
      })
      await settle()
      const confirmBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '删除')
      await act(async () => {
        confirmBtn!.click()
      })
      await settle()

      // 删除被服务端拒绝后必须回滚恢复到 a1b，绝不停留在 u1
      expect(visibleMids(container)).toEqual(['u1', 'a1b'])
    } finally {
      sc.stop()
    }
  })

  it('场景 11：右键用户消息「重新回复」按父子拓扑定位，绝不按数组顺序错拿别的分支的助手消息', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-1',
          messages: [
            { id: 'u1', type: 'user', content: '一问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u3', type: 'user', content: '无回复分叉U3', parentMessageId: 'a1', branchId: 'branch-u3', createdAt: 5000 },
            { id: 'u2', type: 'user', content: '旧线二问', parentMessageId: 'a1', branchId: 'main', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: '旧线二答', parentMessageId: 'u2', branchId: 'main', createdAt: 4000 },
          ],
        },
      ],
      onNetRequest: async (req) => {
        if (req.method === 'POST' && req.path === '/api/runs') {
          return {
            body: {
              id: 'run-reply-u3',
              roleId: 'role-1',
              sessionId: 'chat-1',
              inputMessageId: 'u3',
              lastMessageId: 'u3',
              status: 'running',
              stream: true,
              deliveryMode: 'started',
            },
          }
        }
        return undefined
      },
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3'])

      const rowU3 = container.querySelector('[data-mid="u3"]') as HTMLElement
      act(() => {
        rowU3.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }))
      })
      await settle()

      const regenMenuItem = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) =>
        el.textContent?.includes('重新回复'),
      ) as HTMLElement | undefined
      expect(regenMenuItem).toBeTruthy()
      act(() => {
        regenMenuItem!.click()
      })
      await settle()

      const confirmBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === '重新回复')
      expect(confirmBtn).toBeTruthy()
      await act(async () => {
        confirmBtn!.click()
      })
      await settle()

      expect(sc.sentRunRequests).toHaveLength(1)
      expect(sc.sentRunRequests[0].userMessageId).toBe('u3')
      expect(sc.sentRunRequests[0].contextMessageId).toBeUndefined()

      await act(async () => {
        sc.settleRunProbe('run-reply-u3', {
          id: 'run-reply-u3',
          roleId: 'role-1',
          sessionId: 'chat-1',
          inputMessageId: 'u3',
          lastMessageId: 'u3',
          status: 'completed',
        })
      })
    } finally {
      sc.stop()
    }
  })

  it('场景 12：空会话壳先进入再异步落入消息后锁定落点，不被后台另一分支的新消息劫持', async () => {
    const sc = buildBranchHarness({
      sessions: [{ id: 'chat-empty-first', messages: [] }],
    })

    try {
      const container = mount(sc.controller)
      await settle()
      expect(visibleMids(container)).toEqual([])

      const session = sc.serverSessions.get('chat-empty-first')
      session.messages = [
        { id: 'u1', type: 'user', content: '一问', parentMessageId: '', branchId: 'main', createdAt: 1000, updatedAt: 1000 },
        { id: 'a1', type: 'assistant', content: '一答', parentMessageId: 'u1', branchId: 'main', createdAt: 2000, updatedAt: 2000 },
        { id: 'u2', type: 'user', content: '枝1问', parentMessageId: 'a1', branchId: 'main', createdAt: 3000, updatedAt: 3000 },
        { id: 'a2', type: 'assistant', content: '枝1答', parentMessageId: 'u2', branchId: 'main', createdAt: 4000, updatedAt: 4000 },
        { id: 'u3', type: 'user', content: '枝2问', parentMessageId: 'a1', branchId: 'branch-u3', createdAt: 5000, updatedAt: 5000 },
        { id: 'a3', type: 'assistant', content: '枝2答', parentMessageId: 'u3', branchId: 'branch-u3', createdAt: 6000, updatedAt: 6000 },
      ]
      session.version += 1
      act(() => {
        sc.applyServerSessionToClient('chat-empty-first')
        sc.controller.emitScope(refreshScopes.session('role', 'role-1', 'chat-empty-first'))
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])

      session.messages.push(
        { id: 'u4', type: 'user', content: '后台枝1追问', parentMessageId: 'a2', branchId: 'main', createdAt: 7000, updatedAt: 7000 },
        { id: 'a4', type: 'assistant', content: '后台枝1回复', parentMessageId: 'u4', branchId: 'main', createdAt: 8000, updatedAt: 8000 },
      )
      session.version += 1
      act(() => {
        sc.applyServerSessionToClient('chat-empty-first')
        sc.controller.emitScope(refreshScopes.session('role', 'role-1', 'chat-empty-first'))
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u3', 'a3'])
    } finally {
      sc.stop()
    }
  })

  it('场景 13：切换会话时即使两会话恰好存在同名消息 ID，仍按规则 2 落到目标会话最晚消息', async () => {
    const sc = buildBranchHarness({
      sessions: [
        {
          id: 'chat-a',
          messages: [
            { id: 'u1', type: 'user', content: 'A1问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: 'A1答锚点', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u2', type: 'user', content: 'A2问', parentMessageId: 'a1', createdAt: 3000 },
            { id: 'a2', type: 'assistant', content: 'A2答', parentMessageId: 'u2', createdAt: 4000 },
          ],
        },
        {
          id: 'chat-b',
          messages: [
            { id: 'u1', type: 'user', content: 'B1问', parentMessageId: '', createdAt: 1000 },
            { id: 'a1', type: 'assistant', content: 'B1答', parentMessageId: 'u1', createdAt: 2000 },
            { id: 'u9', type: 'user', content: 'B最新问', parentMessageId: 'a1', createdAt: 9000 },
            { id: 'a9', type: 'assistant', content: 'B最新答', parentMessageId: 'u9', createdAt: 10000 },
          ],
        },
      ],
      activeChatId: 'chat-a',
    })

    try {
      const container = mount(sc.controller)
      await settle()
      openBranchTree(container)
      await settle()

      clickTreeNodeByText(container, 'A1答锚点')
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1'])

      act(() => {
        sc.controller.actions.setActiveChat('chat-b')
      })
      await settle()
      expect(visibleMids(container)).toEqual(['u1', 'a1', 'u9', 'a9'])
    } finally {
      sc.stop()
    }
  })
})

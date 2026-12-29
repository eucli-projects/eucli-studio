// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MessageRow, type MessageRowActions, type MessageRowUiPolicy } from './MessageRow'
import { MESSAGE_ROW_ACTION_BAR_HEIGHT } from './MessageRowActionBar'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('./AssistantMessageBlocks', () => ({
  AssistantMessageBlocks: (props: any) => <div data-testid="assistant-message-blocks" data-text={props.text} />,
}))

function createController() {
  return {
    getScopeVer: () => 0,
    subscribeScope: () => () => {},
    getMessageById: () => null,
    renderAssistantInto: vi.fn(),
    fmtTime: (value: number) => `t${value}`,
  }
}

function createUiPolicy(): MessageRowUiPolicy {
  return {
    activeTargetKind: 'role',
    roles: [],
    activeRole: { id: 'role-1', name: 'AI' },
    loading: false,
    uiBusy: false,
    userMessageCollapseEnabled: false,
    userMessageCollapseLines: 4,
    reasoningDisplayMode: 'collapse-when-done',
    reasoningRenderEnabled: false,
    stickersEnabled: false,
    stickerMap: {},
    renderSafetyPolicyKey: 'original',
    formatModelRefText: () => '',
  }
}

function createActions(): MessageRowActions {
  return {
    messageMutationBlocked: () => false,
    onMessageContextMenu: vi.fn(),
    onToggleToolMessage: vi.fn(),
    onToggleUserMessage: vi.fn(),
    onEditTextChange: vi.fn(),
    onCancelEditMessage: vi.fn(),
    onSaveEditMessage: vi.fn(),
    onStartEditMessage: vi.fn(),
    onCopyMessageText: vi.fn(),
    onSwitchBranchSibling: vi.fn(),
    onRegenerate: vi.fn(),
    onDeleteMessage: vi.fn(),
  }
}

function userMessage(overrides: any = {}) {
  return { id: 'u-1', role: 'user', type: 'user', content: '你好', createdAt: 1000, updatedAt: 1000, ...overrides }
}

function assistantMessage(overrides: any = {}) {
  return { id: 'a-1', role: 'assistant', type: 'assistant', content: '回复', createdAt: 2000, updatedAt: 2000, ...overrides }
}

function createRowProps(overrides: any = {}) {
  const message = overrides.message || userMessage()
  return {
    controller: createController(),
    mid: String(message.id),
    message,
    runCard: null,
    branchSiblings: [],
    branchIndex: -1,
    nextAssistantMid: '',
    isUserExpanded: false,
    isToolExpanded: false,
    isEditing: false,
    editingText: '',
    uiPolicy: createUiPolicy(),
    actions: createActions(),
    chatRootRef: { current: null },
    cacheScope: 'test',
    ...overrides,
  }
}

function fireMouseOver(element: Element) {
  act(() => {
    element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
  })
}

function fireMouseOut(element: Element) {
  act(() => {
    element.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
  })
}

describe('MessageRow 操作按钮按需渲染', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  afterEach(() => {
    if (root) {
      void act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  function renderRow(overrides: any = {}) {
    const props = createRowProps(overrides)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => {
      root.render(<MessageRow {...props} />)
    })
    const row = host.querySelector(`[data-mid="${props.mid}"]`)
    const bar = host.querySelector('[data-fw-message-actions]')
    return { props, row: row as HTMLElement, bar: bar as HTMLElement | null }
  }

  it('初始渲染不创建任何操作按钮，但时间文字与操作栏仍然存在', () => {
    const user = renderRow()
    expect(user.bar).not.toBeNull()
    expect(user.bar?.getAttribute('data-fw-message-actions')).toBe('hidden')
    expect(user.bar?.textContent).toContain('t1000')
    expect(host!.querySelector('button[aria-label="复制内容"]')).toBeNull()
    expect(host!.querySelector('button[aria-label="编辑消息"]')).toBeNull()
    expect(host!.querySelector('button[aria-label="重新回复"]')).toBeNull()
    void act(() => root.unmount())
    root = null
    host!.remove()

    const assistant = renderRow({ mid: 'a-1', message: assistantMessage() })
    expect(assistant.bar).not.toBeNull()
    expect(assistant.bar?.textContent).toContain('t2000')
    expect(host!.querySelectorAll('[data-fw-message-actions] button').length).toBe(0)
    expect(host!.querySelector('button[aria-label="删除消息"]')).toBeNull()
  })

  it('AI 消息的元信息行分开显示输出耗时与总耗时，无事实时不做跨字段兜底', () => {
    const withBoth = renderRow({
      mid: 'a-1',
      message: assistantMessage({
        cacheRate: 0.857,
        contextTokens: 32000,
        firstTokenMs: 890,
        modelDurationMs: 12500,
        parts: [{ id: 'p-text', type: 'text', text: '回复', durationMs: 2400 }],
      }),
    })
    expect(withBoth.bar?.textContent).toContain('85.7% · 32k · 首字 0.8 秒 · t2000 · 输出 2.4 秒 · 总耗时 12.5 秒')
    void act(() => root.unmount())
    root = null
    host!.remove()

    const totalOnly = renderRow({
      mid: 'a-2',
      message: assistantMessage({
        id: 'a-2',
        cacheRate: 0.996,
        contextTokens: 451000,
        modelDurationMs: 14200,
      }),
    })
    expect(totalOnly.bar?.textContent).toContain('99.6% · 451k · t2000 · 总耗时 14.2 秒')
    expect(totalOnly.bar?.textContent).not.toContain('输出')
    void act(() => root.unmount())
    root = null
    host!.remove()

    const subDecisecond = renderRow({
      mid: 'a-3',
      message: assistantMessage({
        id: 'a-3',
        firstTokenMs: 40,
        modelDurationMs: 80,
        parts: [{ id: 'p-text', type: 'text', text: '快', durationMs: 35 }],
      }),
    })
    expect(subDecisecond.bar?.textContent).toContain('首字 0 秒 · t2000 · 输出 0 秒 · 总耗时 0 秒')
    void act(() => root.unmount())
    root = null
    host!.remove()

    const withoutTruth = renderRow({ mid: 'a-4', message: assistantMessage({ id: 'a-4' }) })
    expect(withoutTruth.bar?.textContent).toContain('? · ? · t2000')
    expect(withoutTruth.bar?.textContent).not.toContain('输出')
    expect(withoutTruth.bar?.textContent).not.toContain('总耗时')
  })

  it('异步工具返回卡片有真实耗时时在标题行显示耗时，无耗时时不显示', () => {
    const withDuration = renderRow({
      mid: 'async-1',
      message: {
        id: 'async-1',
        role: 'assistant',
        type: 'async_tool_result',
        content: 'Task: task-1\nStatus: success',
        toolDurationMs: 42300,
        createdAt: 3000,
        updatedAt: 3000,
      },
    })
    expect(withDuration.row.textContent).toContain('异步工具返回')
    expect(withDuration.row.textContent).toContain('42.3 秒')
    expect(withDuration.row.textContent).toContain('t3000')
    void act(() => root.unmount())
    root = null
    host!.remove()

    const withoutDuration = renderRow({
      mid: 'async-2',
      message: {
        id: 'async-2',
        role: 'assistant',
        type: 'async_tool_result',
        content: 'Task: task-2\nStatus: success',
        toolDurationMs: 0,
        createdAt: 4000,
        updatedAt: 4000,
      },
    })
    expect(withoutDuration.row.textContent).toContain('异步工具返回')
    expect(withoutDuration.row.textContent).not.toContain('秒')
  })

  it('用户消息的元信息行显示发出去那一刻的上下文与时间', () => {
    const { bar } = renderRow({ message: userMessage({ contextTokens: 32000 }) })
    expect(bar?.textContent).toContain('32k · t1000')
  })

  it('底部元信息行在缓存率左边显示实际发出去的供应商与模型', () => {
    const { bar } = renderRow({
      message: assistantMessage({
        requestModel: { providerId: 'openai-main', providerName: '主供应商', modelId: 'gpt-4.1' },
        cacheRate: 0.857,
        contextTokens: 32000,
      }),
    })
    expect(bar?.textContent).toContain('主供应商 / gpt-4.1 · 85.7% · 32k · t2000')
  })

  it('鼠标移入整行后按钮出现，移出后按钮消失', () => {
    const { row } = renderRow()
    expect(row).not.toBeNull()

    fireMouseOver(row)
    expect(host!.querySelector('[data-fw-message-actions]')?.getAttribute('data-fw-message-actions')).toBe('revealed')
    expect(host!.querySelector('button[aria-label="复制内容"]')).not.toBeNull()
    expect(host!.querySelector('button[aria-label="编辑消息"]')).not.toBeNull()
    expect(host!.querySelector('button[aria-label="重新回复"]')).not.toBeNull()

    fireMouseOut(row)
    expect(host!.querySelector('[data-fw-message-actions]')?.getAttribute('data-fw-message-actions')).toBe('hidden')
    expect(host!.querySelector('button[aria-label="复制内容"]')).toBeNull()
  })

  it('键盘聚焦行容器后按钮出现，焦点离开行后按钮消失', () => {
    const { row } = renderRow()
    expect(row.getAttribute('tabindex')).toBe('0')

    act(() => row.focus())
    expect(document.activeElement).toBe(row)
    expect(host!.querySelector('button[aria-label="复制内容"]')).not.toBeNull()

    const copyButton = host!.querySelector('button[aria-label="复制内容"]') as HTMLButtonElement
    act(() => copyButton.focus())
    expect(document.activeElement).toBe(copyButton)
    expect(host!.querySelector('button[aria-label="复制内容"]')).not.toBeNull()

    const outside = document.createElement('button')
    document.body.appendChild(outside)
    act(() => outside.focus())
    expect(host!.querySelector('button[aria-label="复制内容"]')).toBeNull()
    outside.remove()
  })

  it('按需渲染后各操作回调仍能正确触发', () => {
    const { row, props } = renderRow({ nextAssistantMid: 'a-1' })
    fireMouseOver(row)

    act(() => (host!.querySelector('button[aria-label="复制内容"]') as HTMLButtonElement).click())
    expect(props.actions.onCopyMessageText).toHaveBeenCalledWith('你好')

    act(() => (host!.querySelector('button[aria-label="编辑消息"]') as HTMLButtonElement).click())
    expect(props.actions.onStartEditMessage).toHaveBeenCalledWith('u-1', '你好')

    act(() => (host!.querySelector('button[aria-label="重新回复"]') as HTMLButtonElement).click())
    expect(props.actions.onRegenerate).toHaveBeenCalledWith('a-1', 'assistant')
  })

  it('AI 消息的分支切换与删除回调仍能正确触发', () => {
    const { row, props } = renderRow({
      mid: 'a-1',
      message: assistantMessage(),
      branchSiblings: [{ id: 'a-1' }, { id: 'a-2' }],
      branchIndex: 0,
    })
    fireMouseOver(row)

    act(() => (host!.querySelector('button[aria-label="下一个分支"]') as HTMLButtonElement).click())
    expect(props.actions.onSwitchBranchSibling).toHaveBeenCalledWith('a-1', 1, 'a-2')

    act(() => (host!.querySelector('button[aria-label="删除消息"]') as HTMLButtonElement).click())
    expect(props.actions.onDeleteMessage).toHaveBeenCalledWith('a-1', 'assistant')
  })

  it('显示/隐藏按钮不改变操作栏的固定高度', () => {
    const { row, bar } = renderRow()
    expect(bar?.style.height).toBe(`${MESSAGE_ROW_ACTION_BAR_HEIGHT}px`)

    fireMouseOver(row)
    expect((host!.querySelector('[data-fw-message-actions]') as HTMLElement).style.height).toBe(`${MESSAGE_ROW_ACTION_BAR_HEIGHT}px`)

    fireMouseOut(row)
    expect((host!.querySelector('[data-fw-message-actions]') as HTMLElement).style.height).toBe(`${MESSAGE_ROW_ACTION_BAR_HEIGHT}px`)
  })

  it('编辑态保持原样：显示编辑框与保存/取消，不渲染悬停操作栏', () => {
    const { row, props } = renderRow({ isEditing: true, editingText: '修改中' })
    expect(row.getAttribute('tabindex')).toBeNull()
    expect((host!.querySelector('textarea') as HTMLTextAreaElement)?.value).toBe('修改中')
    expect(host!.querySelector('[data-fw-message-actions]')).toBeNull()

    const buttons = Array.from(host!.querySelectorAll('button')).map((node) => node.textContent)
    expect(buttons).toEqual(expect.arrayContaining(['保存', '取消']))

    const save = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent === '保存') as HTMLButtonElement
    act(() => save.click())
    expect(props.actions.onSaveEditMessage).toHaveBeenCalled()

    const cancel = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent === '取消') as HTMLButtonElement
    act(() => cancel.click())
    expect(props.actions.onCancelEditMessage).toHaveBeenCalled()
  })

  it('待运行尾部占位保持原样：没有操作栏且不可聚焦', () => {
    const { row } = renderRow({
      mid: 'tail-1',
      message: assistantMessage({ id: 'tail-1', displayOnlyPendingRunTail: true }),
    })
    expect(row.getAttribute('tabindex')).toBeNull()
    expect(host!.querySelector('[data-fw-message-actions]')).toBeNull()

    fireMouseOver(row)
    expect(host!.querySelector('[data-fw-message-actions]')).toBeNull()
    expect(host!.querySelectorAll('button').length).toBe(0)
  })

  it('工具返回行保持原样：没有操作栏，展开回调仍可用', () => {
    const content = '<<<[TOOL_RESPONSE]>>>\n<<[RESULT-1]>>\ntool_name:「start」read「end」'
    const { props } = renderRow({ message: userMessage({ content }) })
    expect(host!.querySelector('[data-fw-message-actions]')).toBeNull()
    expect(host!.querySelector('[aria-label="展开工具返回"]')).not.toBeNull()

    act(() => (host!.querySelector('[aria-label="展开工具返回"]') as HTMLElement).click())
    expect(props.actions.onToggleToolMessage).toHaveBeenCalledWith('u-1')
  })

  it('带正文或工具输出的 AI 消息报错时，失败提示框必须位于消息正文之后而不是压在消息上方', () => {
    renderRow({
      mid: 'a-err',
      message: assistantMessage({
        id: 'a-err',
        content: '已经输出了一半正文',
        error: { code: 'provider.service_failed', system: 'model-provider-system', message: 'upstream 500' },
      }),
    })

    const body = host!.querySelector('[data-testid="assistant-message-blocks"]') as HTMLElement | null
    const alert = host!.querySelector('[role="alert"]') as HTMLElement | null
    expect(body).not.toBeNull()
    expect(alert).not.toBeNull()
    expect(alert!.textContent).toContain('请求失败追溯链')
    expect(alert!.textContent).toContain('upstream 500')
    expect(body!.compareDocumentPosition(alert!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('无正文的空 AI 消息报错时仍正常显示失败提示框', () => {
    renderRow({
      mid: 'a-empty-err',
      message: assistantMessage({
        id: 'a-empty-err',
        content: '',
        error: { code: 'provider.service_failed', system: 'model-provider-system', message: '401 unauthorized' },
      }),
    })

    const alert = host!.querySelector('[role="alert"]') as HTMLElement | null
    expect(alert).not.toBeNull()
    expect(alert!.textContent).toContain('401 unauthorized')
  })

  it('已收口的历史 AI 消息即使收到同运行的 retry 运行卡，也绝不显示本次请求失败红框或重试标签', () => {
    renderRow({
      mid: 'a-done',
      message: assistantMessage({
        id: 'a-done',
        content: '第一轮已完成内容',
        assistantRun: { generationId: 'run-1', status: 'succeeded' },
      }),
      runCard: {
        runId: 'run-1',
        lastMessageId: 'a-done',
        status: 'running',
        retry: {
          attempt: 1,
          maxAttempts: 3,
          delayMs: 3000,
          message: '上游限流，正在自动重试',
          failure: { code: 'provider.service_failed', system: 'model-provider-system', message: 'rate limited 429' },
        },
      },
    })

    expect(host!.querySelector('[role="alert"]')).toBeNull()
    expect(host!.textContent).not.toContain('本次请求失败')
    expect(host!.textContent).not.toContain('正在自动重试')
  })

  it('正在生成的 AI 消息进入自动重试时，本次请求失败红框位于正文之后且不卸载重建正文宿主', () => {
    const baseMessage = assistantMessage({
      id: 'a-live',
      content: '生成中正文',
      pending: true,
      streaming: true,
      assistantRun: { generationId: 'run-1', status: 'running' },
    })
    const baseCard = {
      runId: 'run-1',
      lastMessageId: 'a-live',
      status: 'running',
      retry: null as any,
    }
    const { props } = renderRow({ mid: 'a-live', message: baseMessage, runCard: baseCard })
    const bodyBefore = host!.querySelector('[data-testid="assistant-message-blocks"]') as HTMLElement | null
    expect(bodyBefore).not.toBeNull()
    expect(host!.querySelector('[role="alert"]')).toBeNull()

    const retryingCard = {
      ...baseCard,
      retry: {
        attempt: 1,
        maxAttempts: 3,
        delayMs: 5000,
        message: '模型请求失败，正在自动重试',
        failure: { code: 'provider.service_failed', system: 'model-provider-system', message: '503 busy' },
      },
    }
    act(() => {
      root.render(<MessageRow {...props} runCard={retryingCard} />)
    })

    const bodyAfter = host!.querySelector('[data-testid="assistant-message-blocks"]') as HTMLElement | null
    const alert = host!.querySelector('[role="alert"]') as HTMLElement | null
    expect(bodyAfter).toBe(bodyBefore)
    expect(alert).not.toBeNull()
    expect(alert!.textContent).toContain('本次请求失败')
    expect(alert!.textContent).toContain('503 busy')
    expect(bodyAfter!.compareDocumentPosition(alert!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(host!.textContent).toContain('模型请求失败，正在自动重试')
  })
})

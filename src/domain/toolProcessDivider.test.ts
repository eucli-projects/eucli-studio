import { describe, expect, it } from 'vitest'
import { findToolProcessRanges } from './toolProcessDivider'

function user(id: string) {
  return { id, role: 'user', type: 'user', content: id }
}

function asyncToolResult(id: string) {
  return {
    id,
    role: 'assistant',
    type: 'async_tool_result',
    content: `<eucli-box-async-tool-result task-id="${id}">done</eucli-box-async-tool-result>`,
    parts: [],
  }
}

function legacyToolResponse(id: string) {
  return {
    id,
    role: 'user',
    type: 'user',
    content: `<<<[TOOL_RESPONSE]>>> ${id}`,
    parts: [],
  }
}

function assistant(
  id: string,
  options?: { tools?: number; generationId?: string; status?: string; content?: string },
) {
  const tools = Math.max(0, Number(options?.tools) || 0)
  const generationId = String(options?.generationId || '')
  const status = String(options?.status || '')
  return {
    id,
    role: 'assistant',
    type: 'assistant',
    content: options?.content ?? '',
    parts: Array.from({ length: tools }, (_, index) => ({ id: `${id}-tool-${index}`, type: 'tool' })),
    ...(generationId ? { assistantRun: { generationId, status } } : {}),
  }
}

const isRunning = (message: any) => message?.assistantRun?.status === 'running'

describe('findToolProcessRanges 的运行态口径', () => {
  it('运行中的过渡消息留在过程内，收尾后才落回过程外', () => {
    const messages = [
      user('u1'),
      assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' }),
      assistant('a2', { generationId: 'g1', status: 'running' }),
    ]

    const running = findToolProcessRanges(messages, { isLive: isRunning })
    expect(running).toEqual([{ start: 1, end: 2, rounds: 1, toolCalls: 1, pendingConfirmations: 0 }])

    const settledMessages = [
      messages[0],
      messages[1],
      assistant('a2', { generationId: 'g1', status: 'completed' }),
    ]
    const settled = findToolProcessRanges(settledMessages, { isLive: isRunning })
    expect(settled).toEqual([{ start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 }])
  })

  it('工具部件落进来时，同一次运行里先到的思考算作过程开头', () => {
    const messages = [
      user('u1'),
      assistant('a1', { generationId: 'g1', status: 'running' }),
      assistant('a2', { tools: 2, generationId: 'g1', status: 'running' }),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 1, end: 2, rounds: 1, toolCalls: 2, pendingConfirmations: 0 },
    ])
  })

  it('已收尾的无工具最终回复是硬边界：之后再出现工具回合必须拆成两段，绝不把最终回复夹进工作过程', () => {
    const messages = [
      user('u1'),
      assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' }),
      assistant('a2', { content: '第一份最终回复', generationId: 'g1', status: 'completed' }),
      assistant('a3', { tools: 1, generationId: 'g1', status: 'completed' }),
      user('u2'),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 3, end: 3, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
  })

  it('最终回复交付后突然插入异步工具返回，前面的最终回复绝不被倒夹进折叠夹', () => {
    const messages = [
      user('u1'),
      assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' }),
      assistant('a2', { content: '任务已在后台启动，这是第一份最终回复', generationId: 'g1', status: 'completed' }),
      asyncToolResult('async-1'),
      assistant('a3', { content: '后台任务已完成，结果如下', generationId: 'g2', status: 'completed' }),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
  })

  it('最终回复之后插入异步工具返回并开启新一轮工具调用时，拆成两段独立过程且最终回复稳稳在外', () => {
    const messages = [
      user('u1'),
      assistant('a1', { tools: 1, content: '发起后台任务' }),
      assistant('a2', { content: '第一份最终回复' }),
      asyncToolResult('async-1'),
      assistant('a3', { tools: 2, content: '核查异步结果' }),
      assistant('a4', { content: '第二份最终回复' }),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 4, end: 4, rounds: 1, toolCalls: 2, pendingConfirmations: 0 },
    ])
  })

  it('未交付最终回复前、工具过程中途到达的异步/同步工具返回仍归入同一段工作过程', () => {
    const withAsync = [
      user('u1'),
      assistant('a1', { tools: 1 }),
      asyncToolResult('async-mid'),
      assistant('a2', { tools: 1 }),
      assistant('a3', { content: '最终总结' }),
    ]
    expect(findToolProcessRanges(withAsync, { isLive: isRunning })).toEqual([
      { start: 1, end: 3, rounds: 2, toolCalls: 2, pendingConfirmations: 0 },
    ])

    const withLegacy = [
      user('u1'),
      assistant('a1', { tools: 1 }),
      legacyToolResponse('tr-1'),
      assistant('a2', { tools: 1 }),
      assistant('a3', { content: '最终总结' }),
    ]
    expect(findToolProcessRanges(withLegacy, { isLive: isRunning })).toEqual([
      { start: 1, end: 3, rounds: 2, toolCalls: 2, pendingConfirmations: 0 },
    ])
  })

  it('无前置工具时，已收尾纯文本最终回复后同运行再起工具回合，反向扫描不得倒吸已收尾最终回复', () => {
    const messages = [
      user('u1'),
      assistant('a1', { content: '已收尾的纯文本回复', generationId: 'g1', status: 'completed' }),
      assistant('a2', { tools: 1, generationId: 'g1', status: 'running' }),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 2, end: 2, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
  })

  it('完整流式演进：最终回复收尾落出后突发异步工具与二次工具调用，首段与首次最终回复全程不被改写', () => {
    const a1Done = assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' })
    const a2Running = assistant('a2', { content: '先汇报阶段结果', generationId: 'g1', status: 'running' })
    const a2Done = assistant('a2', { content: '先汇报阶段结果', generationId: 'g1', status: 'completed' })
    const asyncMsg = asyncToolResult('async-late')
    const a3Thinking = assistant('a3', { content: '收到异步结果，检查中', generationId: 'g2', status: 'running' })
    const a3ToolsRunning = assistant('a3', { tools: 1, content: '核验产物', generationId: 'g2', status: 'running' })
    const a3ToolsDone = assistant('a3', { tools: 1, content: '核验产物', generationId: 'g2', status: 'completed' })
    const a4Running = assistant('a4', { content: '全部完成', generationId: 'g2', status: 'running' })
    const a4Done = assistant('a4', { content: '全部完成', generationId: 'g2', status: 'completed' })

    expect(findToolProcessRanges([user('u1'), a1Done, a2Running], { isLive: isRunning })).toEqual([
      { start: 1, end: 2, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done, asyncMsg], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done, asyncMsg, a3Thinking], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done, asyncMsg, a3ToolsRunning], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 4, end: 4, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done, asyncMsg, a3ToolsDone, a4Running], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 4, end: 5, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
    expect(findToolProcessRanges([user('u1'), a1Done, a2Done, asyncMsg, a3ToolsDone, a4Done], { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 4, end: 4, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
  })

  it('用户消息仍然切开两段过程', () => {
    const messages = [
      user('u1'),
      assistant('a1', { tools: 1 }),
      user('u2'),
      assistant('a2', { tools: 1 }),
    ]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
      { start: 3, end: 3, rounds: 1, toolCalls: 1, pendingConfirmations: 0 },
    ])
  })

  it('没有工具调用的纯文本回合不产生区间', () => {
    const messages = [user('u1'), assistant('a1', { generationId: 'g1', status: 'completed' })]
    expect(findToolProcessRanges(messages, { isLive: isRunning })).toEqual([])
  })

  // 运行期间的逐步演化：区间只该在工具部件首次落下时开启一次，
  // 之后每来一条新的过渡消息都不能把它切开重开——那正是「反复展开收起」的来源。
  it('流式推进过程中区间保持同一段，不在每轮重新开启', () => {
    const steps: any[][] = [
      // 第一轮：只有思考，还没工具
      [user('u1'), assistant('a1', { generationId: 'g1', status: 'running' })],
      // 工具部件落下：过程开启，思考被收回过程开头
      [user('u1'), assistant('a1', { tools: 1, generationId: 'g1', status: 'running' })],
      // 第二轮开始：新消息先只有思考，仍属于同一次运行
      [user('u1'), assistant('a1', { tools: 1, generationId: 'g1', status: 'running' }), assistant('a2', { generationId: 'g1', status: 'running' })],
      // 第二轮工具落下
      [
        user('u1'),
        assistant('a1', { tools: 1, generationId: 'g1', status: 'running' }),
        assistant('a2', { tools: 1, generationId: 'g1', status: 'running' }),
      ],
      // 最终回复流式中：仍算过程内，整段保持展开
      [
        user('u1'),
        assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' }),
        assistant('a2', { tools: 1, generationId: 'g1', status: 'completed' }),
        assistant('a3', { generationId: 'g1', status: 'running' }),
      ],
    ]

    const seen = steps.map((messages) => findToolProcessRanges(messages, { isLive: isRunning }))
    expect(seen.map((ranges) => ranges.length)).toEqual([0, 1, 1, 1, 1])
    // 从开启那一刻起，起点与区间标识都不再变化
    expect(seen[1][0].start).toBe(1)
    expect(seen[2][0].start).toBe(1)
    expect(seen[3][0].start).toBe(1)
    expect(seen[4][0].start).toBe(1)

    // 收尾：最终回复落回过程外，过程只在这里收缩一次
    const settled = findToolProcessRanges(
      [
        user('u1'),
        assistant('a1', { tools: 1, generationId: 'g1', status: 'completed' }),
        assistant('a2', { tools: 1, generationId: 'g1', status: 'completed' }),
        assistant('a3', { generationId: 'g1', status: 'completed' }),
      ],
      { isLive: isRunning },
    )
    expect(settled).toEqual([{ start: 1, end: 2, rounds: 2, toolCalls: 2, pendingConfirmations: 0 }])
  })

  it('等待确认的工具调用单独计数', () => {
    const messages = [
      user('u1'),
      {
        id: 'a1',
        role: 'assistant',
        type: 'assistant',
        content: '',
        parts: [
          { id: 't1', type: 'tool', state: 'completed', result: { status: 'success' } },
          {
            id: 't2',
            type: 'tool',
            state: 'needs_confirmation',
            decision: { id: 'd1', status: 'needs_confirmation' },
          },
        ],
      },
    ]

    expect(findToolProcessRanges(messages)).toEqual([
      { start: 1, end: 1, rounds: 1, toolCalls: 2, pendingConfirmations: 1 },
    ])
  })
})

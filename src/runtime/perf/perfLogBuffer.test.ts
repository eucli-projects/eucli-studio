import { describe, expect, it } from 'vitest'

import { createPerfLogBuffer, type PerfLogBuffer, type PerfLogBufferOptions } from './perfLogBuffer'

type FakeTask = {
  readonly run: () => void
  readonly delayMs: number
  settled: boolean
}

/**
 * 假调度器：把定时器变成可手工触发的任务表。
 * 测试因此完全不依赖真实时钟，也不需要 vi.useFakeTimers 去猜微任务与定时器的先后。
 */
class FakeScheduler {
  private readonly tasks: FakeTask[] = []

  readonly schedule = (run: () => void, delayMs: number): FakeTask => {
    const task: FakeTask = { run, delayMs, settled: false }
    this.tasks.push(task)
    return task
  }

  readonly cancelSchedule = (handle: unknown): void => {
    const task = this.tasks.find((candidate) => candidate === handle)
    if (!task) throw new Error('cancelSchedule 收到不是本调度器发出的句柄')
    task.settled = true
  }

  /** 仍在排队中的任务（未取消、未触发）。 */
  pendingTasks(): FakeTask[] {
    return this.tasks.filter((task) => !task.settled)
  }

  /** 触发当前唯一排队中的任务，模拟定时器到点。 */
  fire(): void {
    const live = this.pendingTasks()
    if (live.length !== 1) throw new Error(`期望恰好 1 个排队定时器，实际 ${live.length}`)
    const [task] = live
    task.settled = true
    task.run()
  }
}

type Deferred = {
  promise: Promise<void>
  resolve: () => void
  reject: (error: unknown) => void
}

function createDeferred(): Deferred {
  let resolve: () => void = () => undefined
  let reject: (error: unknown) => void = () => undefined
  const promise = new Promise<void>((resolveFn, rejectFn) => {
    resolve = resolveFn
    reject = rejectFn
  })
  return { promise, resolve, reject }
}

/** 让投递（及其收尾）跑完：投递本身在微任务里开跑，收尾又跟在 flush 的 await 之后。 */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

type Harness = {
  buffer: PerfLogBuffer<number>
  scheduler: FakeScheduler
  batches: number[][]
  errors: unknown[]
}

type HarnessOverrides = Partial<PerfLogBufferOptions<number>>

function createHarness(overrides: HarnessOverrides = {}): Harness {
  const scheduler = new FakeScheduler()
  const batches: number[][] = []
  const errors: unknown[] = []
  const buffer = createPerfLogBuffer<number>({
    capacity: 100,
    flushThreshold: 100,
    flushDelayMs: 500,
    flush: async (items) => {
      batches.push([...items])
    },
    schedule: scheduler.schedule,
    cancelSchedule: scheduler.cancelSchedule,
    onError: (error) => errors.push(error),
    ...overrides,
  })
  return { buffer, scheduler, batches, errors }
}

describe('createPerfLogBuffer: 投递触发', () => {
  it('攒到 flushThreshold 时立刻投递一次，并撤掉兜底定时器', async () => {
    const gate = createDeferred()
    const { buffer, scheduler, batches } = createHarness({
      flushThreshold: 3,
      flush: async (items) => {
        batches.push([...items])
        await gate.promise
      },
    })

    buffer.push(1)
    buffer.push(2)
    // 未达阈值：先排一次节拍，且不能重复排。
    expect(scheduler.pendingTasks()).toHaveLength(1)
    expect(scheduler.pendingTasks()[0].delayMs).toBe(500)
    expect(batches).toEqual([])

    buffer.push(3)
    await flushMicrotasks()
    expect(batches).toEqual([[1, 2, 3]])
    expect(scheduler.pendingTasks()).toHaveLength(0)

    gate.resolve()
    await buffer.flushNow() // 复用同一次投递，等它收尾
    expect(buffer.stats()).toMatchObject({ pending: 0, flushed: 3, failures: 0 })
  })

  it('未达阈值时由定时器到点投递', async () => {
    const { buffer, scheduler, batches } = createHarness({ flushThreshold: 10 })

    buffer.push(1)
    buffer.push(2)
    expect(batches).toEqual([])

    scheduler.fire()
    await flushMicrotasks()

    expect(batches).toEqual([[1, 2]])
    expect(buffer.stats()).toMatchObject({ pending: 0, flushed: 2 })
    // 队列已空，收尾时不该再留一个空转定时器。
    expect(scheduler.pendingTasks()).toHaveLength(0)
  })
})

describe('createPerfLogBuffer: 容量与丢弃', () => {
  it('超过 capacity 丢最旧并计入 dropped', async () => {
    // flushThreshold 高于 capacity：靠定时器投递，便于观察溢出行为本身。
    const { buffer, scheduler, batches } = createHarness({ capacity: 3, flushThreshold: 4 })

    for (const value of [1, 2, 3, 4, 5]) buffer.push(value)
    expect(buffer.stats()).toMatchObject({ pending: 3, dropped: 2 })

    scheduler.fire()
    await flushMicrotasks()
    expect(batches).toEqual([[3, 4, 5]])
    expect(buffer.stats()).toMatchObject({ pending: 0, dropped: 2, flushed: 3 })
  })

  it('非法数字参数收敛到有界区间', async () => {
    const { buffer, scheduler, batches } = createHarness({
      capacity: 0, // 收敛成 1
      flushThreshold: 10,
      flushDelayMs: -5, // 收敛成 0
    })

    buffer.push(1)
    buffer.push(2)
    expect(buffer.stats()).toMatchObject({ pending: 1, dropped: 1 })
    expect(scheduler.pendingTasks()[0].delayMs).toBe(0)

    scheduler.fire()
    await flushMicrotasks()
    expect(batches).toEqual([[2]])
  })
})

describe('createPerfLogBuffer: 失败重试', () => {
  it('投递失败后条目回灌、记账、通知 onError，且不向调用方抛错', async () => {
    const boom = new Error('boom')
    let attempts = 0
    const { buffer, errors, batches } = createHarness({
      flush: async (items) => {
        attempts += 1
        if (attempts === 1) throw boom
        batches.push([...items])
      },
    })

    buffer.push(1)
    buffer.push(2)

    await expect(buffer.flushNow()).resolves.toBeUndefined()

    expect(buffer.stats()).toMatchObject({
      pending: 2,
      failures: 1,
      lastError: 'Error: boom',
      flushed: 0,
    })
    expect(errors).toEqual([boom])
    expect(batches).toEqual([])
  })

  it('失败后积压能由下一次投递成功送出', async () => {
    let attempts = 0
    const { buffer, batches } = createHarness({
      flush: async (items) => {
        attempts += 1
        if (attempts === 1) throw new Error('第一次必挂')
        batches.push([...items])
      },
    })

    buffer.push(1)
    buffer.push(2)
    await buffer.flushNow()
    await buffer.flushNow()

    expect(batches).toEqual([[1, 2]])
    expect(buffer.stats()).toMatchObject({ pending: 0, flushed: 2, failures: 1 })
  })

  it('失败回灌后仍受 capacity 约束，超出部分从最旧丢弃', async () => {
    const gate = createDeferred()
    const batches: number[][] = []
    let attempts = 0
    const { buffer } = createHarness({
      capacity: 3,
      flush: async (items) => {
        attempts += 1
        const snapshot = [...items]
        if (attempts === 1) {
          await gate.promise
          batches.push(snapshot)
          throw new Error('第一次必挂')
        }
        batches.push(snapshot)
      },
    })

    buffer.push(1)
    buffer.push(2)
    const inFlight = buffer.flushNow()
    await flushMicrotasks()

    // 投递在飞时继续攒：这批比失败回灌的 [1,2] 更新。
    buffer.push(3)
    buffer.push(4)
    buffer.push(5)
    expect(buffer.stats()).toMatchObject({ pending: 3 })

    gate.resolve()
    await inFlight

    // 回灌后应为 [1,2,3,4,5] → 收敛到容量 3，丢掉最旧的 1、2。
    expect(buffer.stats()).toMatchObject({ pending: 3, dropped: 2, failures: 1 })

    await buffer.flushNow()
    expect(batches).toEqual([[1, 2], [3, 4, 5]])
    expect(buffer.stats()).toMatchObject({ pending: 0, dropped: 2, flushed: 3, failures: 1 })
  })
})

describe('createPerfLogBuffer: 并发与销毁', () => {
  it('投递进行中再 flushNow 不会重复投递', async () => {
    const gate = createDeferred()
    let calls = 0
    const { buffer } = createHarness({
      flush: async () => {
        calls += 1
        await gate.promise
      },
    })

    buffer.push(1)
    const first = buffer.flushNow()
    const second = buffer.flushNow()

    expect(second).toBe(first) // 复用同一个 in-flight promise
    await flushMicrotasks()
    expect(calls).toBe(1)

    gate.resolve()
    await first
    expect(buffer.stats()).toMatchObject({ pending: 0, flushed: 1 })
  })

  it('dispose 后取消定时器、清空残留并计入 dropped，push 不再投递', async () => {
    const { buffer, scheduler, batches } = createHarness({ flushThreshold: 10 })

    buffer.push(1)
    buffer.push(2)
    expect(scheduler.pendingTasks()).toHaveLength(1)

    buffer.dispose()
    expect(scheduler.pendingTasks()).toHaveLength(0)

    buffer.push(3)
    await flushMicrotasks()

    expect(batches).toEqual([])
    expect(buffer.stats()).toMatchObject({ pending: 0, dropped: 3, flushed: 0 })
  })

  it('销毁后 flushNow 不会投递', async () => {
    const { buffer, batches } = createHarness({ flushThreshold: 10 })

    buffer.push(1)
    buffer.dispose()

    await expect(buffer.flushNow()).resolves.toBeUndefined()
    expect(batches).toEqual([])
    expect(buffer.stats()).toMatchObject({ pending: 0, dropped: 1 })
  })
})

describe('createPerfLogBuffer: 配置校验', () => {
  it('只注入定时器的一半时立刻失败', () => {
    expect(() =>
      createPerfLogBuffer<number>({
        capacity: 10,
        flushThreshold: 10,
        flushDelayMs: 10,
        flush: async () => undefined,
        schedule: () => undefined,
      }),
    ).toThrow(/schedule 与 cancelSchedule 必须成对提供/)
  })
})

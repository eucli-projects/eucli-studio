import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../../ui/scheduling/frameBudget'

/**
 * 有界批量缓冲：攒够条数或到点就投递，投递失败保留重试，超容量丢最旧。
 *
 * 为什么把它做成“只会调度、不认识宿主”的纯模块：
 * - 它服务的是一类通用需求（攒批上送），而不是某一种日志格式；真正的投递动作、
 *   定时器、错误上报全部由调用方注入（缺省复用受控底层调度原语），不碰 DOM、不碰 React，
 *   在 node 里就能把全部语义测穿。
 * - 观测不得改变宿主行为：投递失败、销毁后入队、超容量溢出，都会在 stats 里留痕，
 *   但绝不向调用方抛错——缓冲是旁路设施，它自己没有资格打断宿主的正常流程。
 */

export type PerfLogBufferOptions<T> = {
  /** 队列上限（含失败回灌后的总长）；超过时丢最旧。 */
  capacity: number
  /** 攒够多少条就立刻投递，不等定时器。 */
  flushThreshold: number
  /** 未达阈值时的兜底节拍：最多等这么久就把手上的条目投出去。 */
  flushDelayMs: number
  /** 实际投递动作；reject 表示本批投递失败，条目会被回灌重试。 */
  flush: (items: readonly T[]) => Promise<void>
  /** 定时器注入点，缺省 setTimeout。 */
  schedule?: (run: () => void, delayMs: number) => unknown
  /** 定时器取消注入点，缺省 clearTimeout。 */
  cancelSchedule?: (handle: unknown) => void
  /** 投递失败时的旁路通知；它自己抛错不影响缓冲状态。 */
  onError?: (error: unknown) => void
}

export type PerfLogBufferStats = {
  /** 还没投递出去的条目数（不含正在投递中的那一批）。 */
  pending: number
  /** 累计被丢弃的条目数：溢出丢弃 + 销毁丢弃 + 销毁后入队。 */
  dropped: number
  /** 累计成功投递的条目数。 */
  flushed: number
  /** 累计失败投递次数（不是条目数）。 */
  failures: number
  /** 最近一次失败的可读文本；没有失败过时为空串。 */
  lastError: string
}

export type PerfLogBuffer<T> = {
  push: (item: T) => void
  flushNow: () => Promise<void>
  dispose: () => void
  stats: () => PerfLogBufferStats
}

type Scheduler = {
  schedule: (run: () => void, delayMs: number) => unknown
  cancelSchedule: (handle: unknown) => void
}

/** 队列本来就空（或已销毁）时的统一返回值：没有投递发生，但调用方总能 await。 */
const RESOLVED: Promise<void> = Promise.resolve()

/**
 * 数字参数收敛：非有限值退到下限，其余向下取整后不低于下限。
 * 为什么连 NaN / Infinity 都要收：capacity = Infinity 等于“没有上限”，
 * 那会在内存里埋一颗无限增长的雷；这里宁可把它压成最小值，也不留“无界”分支。
 */
function normalizeCount(value: number, minimum: number): number {
  return Number.isFinite(value) ? Math.max(minimum, Math.floor(value)) : minimum
}

/** 把任意抛出物整理成可读文本：Error 取 name+message，字符串原样，其余交给 String。 */
function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message ? `${error.name}: ${error.message}` : error.name
  }
  return typeof error === 'string' ? error : String(error)
}

/**
 * 定时器成对解析。
 * 为什么只给一半就直接拒绝：只换 schedule 不换 cancelSchedule，句柄无人回收，
 * 定时器会在销毁后继续攥着闭包——这种残配置必须在创建时就顶回去，
 * 而不是等 dispose 之后才发现内存里有东西没关掉。
 */
function resolveScheduler<T>(options: PerfLogBufferOptions<T>): Scheduler {
  if (options.schedule && options.cancelSchedule) {
    return { schedule: options.schedule, cancelSchedule: options.cancelSchedule }
  }
  if (options.schedule || options.cancelSchedule) {
    throw new TypeError('createPerfLogBuffer: schedule 与 cancelSchedule 必须成对提供')
  }
  return {
    schedule: (run, delayMs) => scheduleTimeoutTask(run, delayMs),
    cancelSchedule: (handle) => (handle as ScheduledTimeoutHandle | undefined)?.cancel(),
  }
}

export function createPerfLogBuffer<T>(options: PerfLogBufferOptions<T>): PerfLogBuffer<T> {
  const capacity = normalizeCount(options.capacity, 1)
  const flushThreshold = normalizeCount(options.flushThreshold, 1)
  const flushDelayMs = normalizeCount(options.flushDelayMs, 0)
  const { schedule, cancelSchedule } = resolveScheduler(options)
  const onError = options.onError

  /** 待投递条目；长度永远 <= capacity。 */
  let queue: T[] = []
  let dropped = 0
  let flushed = 0
  let failures = 0
  let lastError = ''
  /**
   * 排队中的定时器。用盒子包一层，是为了把“schedule 返回 undefined 也算已排定”表达出来，
   * 否则无法区分“没排过”和“排了但句柄是 undefined”。
   */
  let timer: { handle: unknown } | null = null
  /** 正在进行的投递；并发 flushNow 复用它，保证同一批数据不会被投递两次。 */
  let inFlight: Promise<void> | null = null
  /**
   * 失败后的节拍刹车。
   * 失败会把条目原样放回队列，如果此时队列仍高于阈值就立刻重试，
   * “失败 → 回灌 → 达到阈值 → 再失败”会变成不受任何节流的热循环，
   * 所以失败之后只有定时器节拍（或调用方显式 flushNow）才允许再投一次。
   */
  let retryGated = false
  let disposed = false

  /** 从队首丢到不超过容量；push 溢出与失败回灌共用这一处，保证“丢最旧”只有一种实现。 */
  const trimOverflow = (): void => {
    while (queue.length > capacity) {
      queue.shift()
      dropped += 1
    }
  }

  const cancelTimer = (): void => {
    if (!timer) return
    const { handle } = timer
    timer = null
    cancelSchedule(handle)
  }

  const ensureTimer = (): void => {
    if (timer || disposed) return
    const box: { handle: unknown } = { handle: undefined }
    // 先占位再排定：调度器若同步回调 run，状态也已经是自洽的。
    timer = box
    box.handle = schedule(() => {
      if (timer === box) timer = null
      // 定时器节拍是失败后重新允许投递的入口。
      retryGated = false
      // 定时器回调没有调用方可以接收错误：失败已经写进 stats，
      // 这里再吞一层 rejection，避免回调里真抛出来时变成 unhandled rejection。
      void flushNow().catch(() => undefined)
    }, flushDelayMs)
  }

  const notifyError = (error: unknown): void => {
    if (!onError) return
    try {
      onError(error)
    } catch {
      // onError 是宿主的地盘，它自己炸了不能反过来改写缓冲的记账：失败已经记进 stats 了。
    }
  }

  /** 投递一份快照。契约是永不 reject：失败只回灌队列并记入 stats。 */
  const deliver = async (snapshot: readonly T[]): Promise<void> => {
    try {
      await options.flush(snapshot)
      flushed += snapshot.length
      retryGated = false
    } catch (error) {
      failures += 1
      lastError = formatError(error)
      retryGated = true
      if (disposed) {
        // 已经销毁，这批数据不会再有投递机会；丢弃必须能被 stats 看见，不能静默消失。
        dropped += snapshot.length
      } else {
        // 放回队首以维持“先来先投”的次序；若回灌后超出容量，同样从最旧的一端让位。
        queue = [...snapshot, ...queue]
        trimOverflow()
      }
      notifyError(error)
    } finally {
      inFlight = null
      // 每次收尾都重新推进一步：既接上投递期间新攒下的条目，也负责按阈值/节拍重新排定定时器。
      pump()
    }
  }

  const startFlush = (): Promise<void> => {
    if (inFlight) return inFlight
    const snapshot = queue
    queue = []
    cancelTimer()
    // 先把 inFlight 登记好，再让投递落到下一个微任务开跑：
    // 这样即使 flush 实现同步回头调用 push / flushNow，也不可能开出第二次投递。
    const settled = Promise.resolve().then(() => deliver(snapshot))
    inFlight = settled
    return settled
  }

  const flushNow = (): Promise<void> => {
    if (inFlight) return inFlight
    if (disposed) return RESOLVED
    if (queue.length === 0) return RESOLVED
    return startFlush()
  }

  /**
   * 决定“下一步做什么”的唯一入口：有空档就按阈值立刻投，没到阈值就排节拍，
   * 有投递在飞就让出（它收尾时会再调一次 pump）。所有状态迁移都收口在这里，
   * 免得 push / 收尾 / 定时器各写一套判断而互相打架。
   */
  const pump = (): void => {
    if (disposed || inFlight) return
    if (queue.length === 0) {
      cancelTimer()
      return
    }
    if (queue.length >= flushThreshold && !retryGated) {
      void startFlush()
      return
    }
    ensureTimer()
  }

  const push = (item: T): void => {
    if (disposed) {
      // 销毁后不再投递，但也不能装作没发生：丢弃必须能被 stats 看见。
      dropped += 1
      return
    }
    queue.push(item)
    trimOverflow()
    pump()
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    cancelTimer()
    // 残留条目不会再有投递机会，按丢弃如实记账，而不是静默清空。
    dropped += queue.length
    queue = []
    // 正在飞的那次投递无法撤回：成功照常计 flushed，失败则在 deliver 里计 dropped。
  }

  const stats = (): PerfLogBufferStats => ({
    pending: queue.length,
    dropped,
    flushed,
    failures,
    lastError,
  })

  return { push, flushNow, dispose, stats }
}

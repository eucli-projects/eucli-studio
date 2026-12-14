/**
 * 主线程卡顿采样器。
 *
 * 职责边界刻意收窄成一句话：看见卡顿 → 切成一次 episode → 交给注入的 onEpisode。
 * - 不知道日志格式、不写盘、不 import 项目内任何模块；
 * - 时钟、帧调度、长任务观察、可见性全部由外部注入，所以在 node 环境里可以用手驱帧测试。
 *
 * 所有时间单位均为毫秒。
 */

export type JankWatcherThresholds = {
  /** 单帧间隔达到该值即视为一次掉帧级卡顿，直接开/续一次 episode。 */
  frameGapMs: number
  /** 单帧间隔达到该值算一次慢帧，用于累积「连续慢帧」。 */
  slowFrameMs: number
  /** 连续慢帧达到该数量才切 episode，用来过滤孤立的偶发抖动。 */
  slowFrameCount: number
  /** 距最后一次异常帧超过该值（且期间有健康帧）就收尾。 */
  quietMs: number
  /** emit 之后该时长内不再开新 episode，避免同一波卡顿刷屏。 */
  cooldownMs: number
  /** 长任务观察项低于该时长直接忽略。 */
  longTaskMs: number
}

export type JankAttribution = { container?: string; script?: string; fn?: string }

export type JankEpisode = {
  /**
   * 这次卡顿的主导来源：frame-gap 表示帧间隔 / 连续慢帧是主因，long-task 表示长任务把整段时间压住了。
   * 它不描述「哪个采样器先发现的」——长任务并进一次掉帧 episode 之后，主导来源就变了。
   */
  kind: 'frame-gap' | 'long-task'
  startedAtMs: number
  durationMs: number
  worstFrameMs: number
  slowFrames: number
  /** 合并进这次 episode 的长任务条数；没有长任务就是 0。 */
  longTasks: number
  droppedFrames: number
  attribution?: JankAttribution
}

export type JankLongTaskEntry = { durationMs: number; attribution?: JankAttribution }

export type JankWatcherDeps = {
  /** 注入时钟，仅用于 episode 时间戳与冷却判定。 */
  now: () => number
  /** 注入帧调度，真实环境传 rAF，测试传手驱实现。 */
  requestFrame: (cb: (timestampMs: number) => void) => number
  cancelFrame: (handle: number) => void
  onEpisode: (episode: JankEpisode) => void
  thresholds: JankWatcherThresholds
  /** 一帧的理论预算，用于把帧间隔折算成丢帧数；非法值回落到 60Hz。 */
  frameBudgetMs?: number
  subscribeLongTasks?: (listener: (entry: JankLongTaskEntry) => void) => () => void
  subscribeVisibility?: (listener: (visible: boolean) => void) => () => void
  /** start() 时先问一次宿主是否可见，不可见就不排帧空转。 */
  isVisible?: () => boolean
}

export type JankWatcherStats = {
  /** 收到的帧回调次数。 */
  frames: number
  /** 已 emit 的 episode 条数。 */
  episodes: number
  /** 被采纳的长任务观察次数（低于 longTaskMs 的不计）。 */
  longTasks: number
  /** 最近一次 onEpisode 抛出的错误消息；空串代表没出过错。 */
  lastError: string
}

export type JankWatcher = {
  start: () => void
  stop: () => void
  isRunning: () => boolean
  stats: () => JankWatcherStats
}

/** 正在累积的 episode。与对外的 JankEpisode 分开：这里存的是采样过程量，收尾时才折算成对外结构。 */
type OpenEpisode = {
  startedAtMs: number
  /** 最后一次异常帧的时间戳，静默收尾以它为基准。 */
  lastSlowAtMs: number
  worstFrameMs: number
  slowFrames: number
  longTasks: number
  /**
   * 合并进来的长任务里，是否有哪一条不短于「当时的最差帧长」。
   * 必须合并时就判定：收尾时 worstFrameMs 已经被长任务本身抬高，再去比较就永远成立。
   */
  longTaskDominates: boolean
  droppedFrames: number
  attribution?: JankAttribution
}

/**
 * 连续慢帧串。必须攒满 slowFrameCount 才切 episode，所以要先缓冲整串的起点、峰值与掉帧数。
 * droppedFrames 必须逐帧累计：单帧慢帧的掉帧数很小（60ms 才丢 2 帧），
 * 但一串连续慢帧的体感恰恰是这些「每帧一点点」叠出来的。
 */
type SlowRun = { count: number; startedAtMs: number; worstMs: number; droppedFrames: number }

const DEFAULT_FRAME_BUDGET_MS = 1000 / 60

function resolveFrameBudgetMs(frameBudgetMs: number | undefined): number {
  // 预算 <= 0 / NaN 会把 droppedFrames 折算成 NaN 或负数，让整条记录失真。
  // 这里把非法值收敛到 60Hz 这一个唯一已知合理的默认值，而不是让脏数据流进 episode。
  if (frameBudgetMs === undefined) return DEFAULT_FRAME_BUDGET_MS
  if (!Number.isFinite(frameBudgetMs) || frameBudgetMs <= 0) return DEFAULT_FRAME_BUDGET_MS
  return frameBudgetMs
}

/**
 * 把一段时长折算成丢帧数：这段时间按预算本该出现 floor(时长 / 预算) 帧，
 * 实际只出现了 1 帧（当前这一帧），差出来的就是没画出来的帧。
 */
function estimateDroppedFrames(durationMs: number, frameBudgetMs: number): number {
  const dueFrames = Math.floor(durationMs / frameBudgetMs)
  return dueFrames > 1 ? dueFrames - 1 : 0
}

function toErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createJankWatcher(deps: JankWatcherDeps): JankWatcher {
  // 阈值在创建时快照：采样过程中改配置只会让同一波卡顿的判定前后不一致，没有意义。
  const thresholds: JankWatcherThresholds = { ...deps.thresholds }
  const frameBudgetMs = resolveFrameBudgetMs(deps.frameBudgetMs)
  const stats: JankWatcherStats = { frames: 0, episodes: 0, longTasks: 0, lastError: '' }

  let running = false
  let visible = true
  let frameHandle: number | null = null
  let prevFrameTsMs: number | null = null
  let openEpisode: OpenEpisode | null = null
  const slowRun: SlowRun = { count: 0, startedAtMs: 0, worstMs: 0, droppedFrames: 0 }
  // 冷却用注入时钟而不是帧时间戳：隐藏期间帧回调是停的，冷却必须照样流逝。
  // 它属于「emit 通道」而非某次采样会话，所以 start / stop 都不重置。
  let cooldownUntilMs = 0
  let unsubscribeLongTasks: (() => void) | null = null
  let unsubscribeVisibility: (() => void) | null = null

  function resetSlowRun(): void {
    slowRun.count = 0
    slowRun.startedAtMs = 0
    slowRun.worstMs = 0
    slowRun.droppedFrames = 0
  }

  function isCoolingDown(): boolean {
    return deps.now() < cooldownUntilMs
  }

  function scheduleFrame(): void {
    if (!running || !visible) return
    // 同一时刻只挂一个待发起的帧回调，handle 存下来供 stop / 隐藏时精确取消。
    if (frameHandle !== null) return
    frameHandle = deps.requestFrame(onFrame)
  }

  function cancelScheduledFrame(): void {
    const handle = frameHandle
    frameHandle = null
    if (handle !== null) deps.cancelFrame(handle)
  }

  function onFrame(timestampMs: number): void {
    frameHandle = null
    if (!running) return
    stats.frames += 1

    const prevTsMs = prevFrameTsMs
    prevFrameTsMs = timestampMs
    if (prevTsMs === null) {
      // 第一帧只建立基线：没有上一帧就没有 delta，任何 episode 都无从谈起。
      scheduleFrame()
      return
    }

    handleFrameDelta(timestampMs - prevTsMs, timestampMs)
    // onEpisode 里可能调用 stop()，scheduleFrame 自己会检查 running / visible。
    scheduleFrame()
  }

  function handleFrameDelta(deltaMs: number, timestampMs: number): void {
    if (deltaMs >= thresholds.frameGapMs) {
      handleGapFrame(deltaMs, timestampMs)
      return
    }
    if (deltaMs >= thresholds.slowFrameMs) {
      handleSlowFrame(deltaMs, timestampMs)
      return
    }
    handleSmoothFrame(timestampMs)
  }

  function handleGapFrame(deltaMs: number, timestampMs: number): void {
    // 一次大间隔本身就是中断：之前攒的慢帧串不能跨过它继续累计。
    resetSlowRun()
    const droppedFrames = estimateDroppedFrames(deltaMs, frameBudgetMs)

    if (openEpisode !== null) {
      extendOpenEpisode(deltaMs, timestampMs, droppedFrames)
      return
    }
    if (isCoolingDown()) return
    // startedAtMs 取「看见这一帧的时刻」：采样器只对自己真正观测到的帧负责，
    // 卡顿窗口的真实跨度由收尾时的 max(worstFrameMs, 跨度) 覆盖，不在这里倒推时间。
    openEpisode = {
      startedAtMs: timestampMs,
      lastSlowAtMs: timestampMs,
      worstFrameMs: deltaMs,
      slowFrames: 1,
      longTasks: 0,
      longTaskDominates: false,
      droppedFrames,
    }
  }

  function handleSlowFrame(deltaMs: number, timestampMs: number): void {
    // 慢帧同样在丢帧：它只是没够上「大间隔」那条线，不代表画面没被吃掉。
    // 大间隔分支在 handleFrameDelta 里已经 return，同一个 delta 不会被算两次。
    const droppedFrames = estimateDroppedFrames(deltaMs, frameBudgetMs)
    slowRun.count += 1
    if (slowRun.count === 1) slowRun.startedAtMs = timestampMs
    slowRun.worstMs = Math.max(slowRun.worstMs, deltaMs)
    slowRun.droppedFrames += droppedFrames

    if (openEpisode !== null) {
      // episode 已经在进行中：这一帧是它的延续，掉帧数继续累加。
      extendOpenEpisode(deltaMs, timestampMs, droppedFrames)
      // 这一帧已经并入 episode，慢帧串到此清账，否则收尾后它会被重复计入下一次 episode。
      resetSlowRun()
      return
    }
    if (slowRun.count < thresholds.slowFrameCount) return
    // 冷却期内不开新 episode，但计数照常维护：冷却一过，后续慢帧能立刻接上这一串。
    if (isCoolingDown()) return
    openEpisode = {
      // 整串慢帧都算 episode 的内容：起点回溯到第一帧，峰值取整串最大，
      // 这样「前几帧慢、最后一帧刚好够不上 gap」的真实观感不会被漏报。
      startedAtMs: slowRun.startedAtMs,
      lastSlowAtMs: timestampMs,
      worstFrameMs: slowRun.worstMs,
      slowFrames: slowRun.count,
      // 整串慢帧的掉帧数作为 episode 的初始值：升格之后这串帧已经全部属于它。
      droppedFrames: slowRun.droppedFrames,
      longTasks: 0,
      longTaskDominates: false,
    }
    resetSlowRun()
  }

  function handleSmoothFrame(timestampMs: number): void {
    resetSlowRun()
    if (openEpisode === null) return
    if (timestampMs - openEpisode.lastSlowAtMs < thresholds.quietMs) return
    // 静默到期：这一波卡顿结束了，收尾并进入冷却。
    finalizeOpenEpisode()
  }

  function extendOpenEpisode(deltaMs: number, timestampMs: number, droppedFrames: number): void {
    const episode = openEpisode
    if (episode === null) return
    episode.lastSlowAtMs = timestampMs
    episode.worstFrameMs = Math.max(episode.worstFrameMs, deltaMs)
    episode.slowFrames += 1
    episode.droppedFrames += droppedFrames
  }

  function finalizeOpenEpisode(): void {
    const episode = openEpisode
    if (episode === null) return
    openEpisode = null
    emitEpisode({
      // kind 表达「这次卡顿的主导来源」，不是「哪个采样器先发现的」：
      // 长任务把整段时间压住时，日志里必须一眼看得出主因是它，而不是零散掉帧。
      kind: episode.longTaskDominates ? 'long-task' : 'frame-gap',
      startedAtMs: episode.startedAtMs,
      // 这里的 max 是刻意的，不是兜底：单帧式卡顿的跨度可能正好为 0（起点与最后一次异常帧是同一帧），
      // 而用户真正感知到的是那一帧本身有多长，所以用 worstFrameMs 作为时长下界。
      durationMs: Math.max(episode.worstFrameMs, episode.lastSlowAtMs - episode.startedAtMs),
      worstFrameMs: episode.worstFrameMs,
      slowFrames: episode.slowFrames,
      longTasks: episode.longTasks,
      droppedFrames: episode.droppedFrames,
      attribution: episode.attribution,
    })
  }

  function emitEpisode(episode: JankEpisode): void {
    stats.episodes += 1
    cooldownUntilMs = deps.now() + thresholds.cooldownMs
    try {
      deps.onEpisode(episode)
    } catch (error) {
      // 采样器是纯旁路：下游装配 episode（日志、上报）出错绝不能把宿主的帧循环带死，
      // 所以这里不让异常逃逸，但必须留下痕迹供外部查 stats().lastError。
      stats.lastError = toErrorText(error)
    }
  }

  function handleLongTask(entry: JankLongTaskEntry): void {
    if (!running) return
    // 向上取整：长任务时长是浮点采样值，取整后 durationMs 与 droppedFrames 都不会低估。
    const taskMs = Math.ceil(entry.durationMs)
    if (taskMs < thresholds.longTaskMs) return
    stats.longTasks += 1

    if (openEpisode !== null) {
      // 长任务落在已开的 episode 内 = 同一波卡顿的一部分，只并入强度，不单独 emit。
      // 时长无需另存字段：收尾时 durationMs 取 max(worstFrameMs, 跨度)，这里并进 worstFrameMs 就成了时长下界。
      // 「当时的最差帧长」必须在更新之前比较：长任务不比帧卡顿短，就意味着这段时间是被它压住的，
      // 收尾时再比较的话 worstFrameMs 已被长任务自己抬高，条件永远成立，kind 也就失去信息量。
      if (taskMs >= openEpisode.worstFrameMs) openEpisode.longTaskDominates = true
      openEpisode.worstFrameMs = Math.max(openEpisode.worstFrameMs, taskMs)
      openEpisode.slowFrames += 1
      openEpisode.longTasks += 1
      if (entry.attribution) openEpisode.attribution = entry.attribution
      return
    }

    const emittedAtMs = deps.now()
    emitEpisode({
      kind: 'long-task',
      startedAtMs: emittedAtMs - taskMs,
      durationMs: taskMs,
      worstFrameMs: taskMs,
      slowFrames: 1,
      longTasks: 1,
      droppedFrames: estimateDroppedFrames(taskMs, frameBudgetMs),
      attribution: entry.attribution,
    })
  }

  function handleVisibility(nextVisible: boolean): void {
    if (!running) return
    if (nextVisible === visible) return
    visible = nextVisible

    if (visible) {
      // 隐藏期间帧回调是停的，沿用旧基线会算出一个巨大的假 delta：必须丢弃基线，让下一帧重新做基线。
      prevFrameTsMs = null
      scheduleFrame()
      return
    }

    // 要隐藏了：先把已经观测到的卡顿收尾（否则要等到下次可见才 emit，时间信息就失去意义），
    // 再停掉帧循环。长任务订阅与可见性订阅保持不动，隐藏期间它们依然要能看见东西。
    finalizeOpenEpisode()
    resetSlowRun()
    cancelScheduledFrame()
  }

  function start(): void {
    if (running) return
    running = true
    visible = deps.isVisible ? deps.isVisible() : true
    prevFrameTsMs = null
    openEpisode = null
    resetSlowRun()
    unsubscribeLongTasks = deps.subscribeLongTasks ? deps.subscribeLongTasks(handleLongTask) : null
    unsubscribeVisibility = deps.subscribeVisibility ? deps.subscribeVisibility(handleVisibility) : null
    // 宿主本来就不可见时不排帧：等可见性回调把它拉起来，避免在不可见期间空转。
    if (visible) scheduleFrame()
  }

  function stop(): void {
    if (!running) return
    // 先落 running = false：退订函数或 onEpisode 可能在途中重入 stop()，幂等性由这一行保证。
    running = false
    cancelScheduledFrame()

    const offLongTasks = unsubscribeLongTasks
    const offVisibility = unsubscribeVisibility
    // 先清引用再调用，保证每个退订函数只被执行一次（含重入场景）。
    unsubscribeLongTasks = null
    unsubscribeVisibility = null
    if (offLongTasks) offLongTasks()
    if (offVisibility) offVisibility()

    prevFrameTsMs = null
    resetSlowRun()
    // 未收尾的 episode 直接丢弃：stop 之后再回调 onEpisode，只会让调用方拿到过期数据。
    openEpisode = null
  }

  function isRunning(): boolean {
    return running
  }

  function statsSnapshot(): JankWatcherStats {
    // 返回副本：外部读到一半时采样还在继续，不能让它看到自相矛盾的中间态。
    return { ...stats }
  }

  return { start, stop, isRunning, stats: statsSnapshot }
}

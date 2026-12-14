import { describe, expect, it } from 'vitest'
import {
  createJankWatcher,
  type JankEpisode,
  type JankLongTaskEntry,
  type JankWatcher,
  type JankWatcherThresholds,
} from './perfJankWatcher'

// 测试用阈值：120ms 以上算掉帧级卡顿，50ms 以上算慢帧，连续 3 帧慢帧才切 episode。
const BASE_THRESHOLDS: JankWatcherThresholds = {
  frameGapMs: 120,
  slowFrameMs: 50,
  slowFrameCount: 3,
  quietMs: 200,
  cooldownMs: 1000,
  longTaskMs: 50,
}

/** 健康帧的间隔：既低于 slowFrameMs，也远低于 frameGapMs，用来推进「静默时间」。 */
const HEALTHY_FRAME_MS = 16

type HarnessOptions = {
  onEpisode?: (episode: JankEpisode) => void
  thresholds?: JankWatcherThresholds
}

function createHarness(options: HarnessOptions = {}) {
  let nowMs = 0
  let lastFrameTsMs = 0
  let nextHandle = 1
  let visible = true
  let onEpisode = options.onEpisode
  const pending = new Map<number, (timestampMs: number) => void>()
  const longTaskListeners = new Set<(entry: JankLongTaskEntry) => void>()
  const visibilityListeners = new Set<(visible: boolean) => void>()
  const episodes: JankEpisode[] = []
  const unsubscribeCounts = { longTasks: 0, visibility: 0 }

  const watcher: JankWatcher = createJankWatcher({
    now: () => nowMs,
    requestFrame: (cb) => {
      const handle = nextHandle
      nextHandle += 1
      pending.set(handle, cb)
      return handle
    },
    cancelFrame: (handle) => {
      pending.delete(handle)
    },
    onEpisode: (episode) => {
      episodes.push(episode)
      if (onEpisode) onEpisode(episode)
    },
    thresholds: options.thresholds ?? BASE_THRESHOLDS,
    frameBudgetMs: 1000 / 60,
    subscribeLongTasks: (listener) => {
      longTaskListeners.add(listener)
      return () => {
        unsubscribeCounts.longTasks += 1
        longTaskListeners.delete(listener)
      }
    },
    subscribeVisibility: (listener) => {
      visibilityListeners.add(listener)
      return () => {
        unsubscribeCounts.visibility += 1
        visibilityListeners.delete(listener)
      }
    },
    isVisible: () => visible,
  })

  /** 把控制权交给「浏览器」：推进时钟并触发当前挂起的那一帧。 */
  function pumpFrame(timestampMs: number): void {
    nowMs = timestampMs
    lastFrameTsMs = timestampMs
    const due = [...pending.values()]
    pending.clear()
    for (const cb of due) cb(timestampMs)
  }

  /** 用一串健康帧推进时间：静默收尾只会在帧回调里被判定，没帧就测不出来。 */
  function pumpHealthyUntil(timestampMs: number): void {
    let ts = lastFrameTsMs
    while (ts < timestampMs) {
      ts = Math.min(ts + HEALTHY_FRAME_MS, timestampMs)
      pumpFrame(ts)
    }
  }

  /** 模拟宿主把一条长任务观察丢过来。 */
  function emitLongTask(entry: JankLongTaskEntry, atMs?: number): void {
    if (atMs !== undefined) nowMs = atMs
    for (const listener of [...longTaskListeners]) listener(entry)
  }

  function setVisibility(nextVisible: boolean): void {
    visible = nextVisible
    for (const listener of [...visibilityListeners]) listener(nextVisible)
  }

  return {
    watcher,
    episodes,
    pumpFrame,
    pumpHealthyUntil,
    emitLongTask,
    setVisibility,
    setNow: (ms: number) => {
      nowMs = ms
    },
    setOnEpisode: (fn: (episode: JankEpisode) => void) => {
      onEpisode = fn
    },
    pendingFrames: () => pending.size,
    longTaskSubscribers: () => longTaskListeners.size,
    visibilitySubscribers: () => visibilityListeners.size,
    unsubscribeCounts: () => ({ ...unsubscribeCounts }),
  }
}

describe('perf jank watcher / 生命周期', () => {
  it('start 之前不注册任何东西，也不产生 episode', () => {
    const harness = createHarness()

    expect(harness.pendingFrames()).toBe(0)
    expect(harness.longTaskSubscribers()).toBe(0)
    expect(harness.visibilitySubscribers()).toBe(0)
    harness.pumpFrame(0)
    expect(harness.episodes).toHaveLength(0)
    expect(harness.watcher.stats()).toEqual({ frames: 0, episodes: 0, longTasks: 0, lastError: '' })
  })

  it('start / stop 幂等，stop 丢弃未收尾的 episode 且只退订一次', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.watcher.start()
    expect(harness.pendingFrames()).toBe(1)
    expect(harness.watcher.isRunning()).toBe(true)

    harness.pumpFrame(0)
    harness.pumpFrame(180) // 已经攒了一次卡顿，但还没到静默收尾
    expect(harness.episodes).toHaveLength(0)

    harness.watcher.stop()
    expect(harness.watcher.isRunning()).toBe(false)
    expect(harness.pendingFrames()).toBe(0)
    expect(harness.longTaskSubscribers()).toBe(0)
    expect(harness.visibilitySubscribers()).toBe(0)
    expect(harness.episodes).toHaveLength(0)

    harness.watcher.stop()
    expect(harness.unsubscribeCounts()).toEqual({ longTasks: 1, visibility: 1 })

    // 退订之后宿主再怎么投递，都不该回调 onEpisode。
    harness.emitLongTask({ durationMs: 300 }, 500)
    harness.setVisibility(false)
    expect(harness.episodes).toHaveLength(0)
  })

  it('onEpisode 抛错后只记 lastError，采样循环继续', () => {
    const harness = createHarness({
      onEpisode: () => {
        throw new Error('日志装配失败')
      },
    })
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)
    harness.pumpHealthyUntil(380) // 静默到期 → emit → 抛错

    expect(harness.watcher.stats().lastError).toBe('日志装配失败')
    expect(harness.watcher.stats().episodes).toBe(1)
    expect(harness.pendingFrames()).toBe(1)

    // 冷却过后第二波卡顿依然能被切出来，说明帧循环没被异常带死。
    harness.pumpHealthyUntil(1400)
    harness.pumpFrame(1580)
    harness.pumpHealthyUntil(1780)
    expect(harness.watcher.stats().episodes).toBe(2)
  })
})

describe('perf jank watcher / 帧采样', () => {
  it('单帧 180ms 切出一次 episode，worstFrameMs 记最差帧长', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0) // 基线
    harness.pumpFrame(180) // delta 180 >= frameGapMs

    expect(harness.episodes).toHaveLength(0) // 还没静默到期，不该提前 emit

    harness.pumpHealthyUntil(380) // 180 + quietMs
    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({
      kind: 'frame-gap',
      startedAtMs: 180,
      durationMs: 180,
      worstFrameMs: 180,
      slowFrames: 1,
      longTasks: 0,
      droppedFrames: 9, // floor(180 / 16.67) = 10 帧 → 丢了 9 帧
    })
    // 2 帧（0 / 180）+ 180 → 380 之间每 16ms 一帧共 13 帧
    expect(harness.watcher.stats().frames).toBe(15)
  })

  it('连续 3 帧 60ms 切出一次 episode：起点回溯到第一帧，掉帧数按每帧累计', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(60)
    harness.pumpFrame(120)
    expect(harness.episodes).toHaveLength(0) // 只有 2 帧，不够切
    harness.pumpFrame(180)
    harness.pumpHealthyUntil(380)

    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({
      kind: 'frame-gap',
      startedAtMs: 60,
      durationMs: 120, // max(worstFrameMs 60, 跨度 180 - 60)
      worstFrameMs: 60,
      slowFrames: 3,
      longTasks: 0,
      // 每帧 60ms 按 16.67ms 预算本该画 3 帧、实际 1 帧 → 每帧丢 2 帧，3 帧共 6。
      // 这条路径以前恒为 0，等于密集小卡顿的掉帧数从来没被记下来过。
      droppedFrames: 6,
    })
  })

  it('慢帧并进已开的 episode 时继续累加掉帧数', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180) // 大间隔开 episode：丢 9 帧
    harness.pumpFrame(240) // 60ms 慢帧并入：再丢 2 帧
    harness.pumpFrame(300) // 再一帧 60ms：再丢 2 帧
    harness.pumpHealthyUntil(520)

    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({ slowFrames: 3, droppedFrames: 13 })
  })

  it('3 帧 60ms 中间夹一帧 16ms 会打断慢帧串，不产生 episode', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(60)
    harness.pumpFrame(120)
    harness.pumpFrame(136) // 健康帧，慢帧串清零
    harness.pumpFrame(196)
    harness.pumpHealthyUntil(500)

    expect(harness.episodes).toHaveLength(0)
    expect(harness.watcher.stats().episodes).toBe(0)
  })

  it('静默到期收尾，冷却期内不再重复 emit', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)
    harness.pumpHealthyUntil(380)
    expect(harness.episodes).toHaveLength(1)

    // 冷却期（380 → 1380）内再来一次大间隔：不开 episode，也不 emit。
    harness.pumpFrame(560)
    harness.pumpHealthyUntil(740)
    expect(harness.episodes).toHaveLength(1)

    // 冷却结束后同样的卡顿又能切出 episode。
    harness.pumpHealthyUntil(1400)
    harness.pumpFrame(1580)
    expect(harness.episodes).toHaveLength(1)
    harness.pumpHealthyUntil(1780)
    expect(harness.episodes).toHaveLength(2)
  })
})

describe('perf jank watcher / 长任务', () => {
  it('长任务与已开的 episode 重叠时只 emit 一条，kind 改记主导来源为长任务', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)

    const attribution = { container: 'chat-panel', script: 'chatPanel.js', fn: 'renderMessages' }
    harness.emitLongTask({ durationMs: 250, attribution }, 260)
    expect(harness.episodes).toHaveLength(0) // 并入而不是另发一条

    harness.pumpHealthyUntil(460)
    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({
      // 250ms 长任务不短于当时的 180ms 最差帧长 → 这一波卡顿的主因是长任务。
      kind: 'long-task',
      startedAtMs: 180,
      durationMs: 250, // max(worstFrameMs 250, 跨度 0)
      worstFrameMs: 250,
      slowFrames: 2, // 1 帧 + 1 次重叠长任务
      longTasks: 1,
      droppedFrames: 9,
      attribution,
    })
    expect(harness.watcher.stats().longTasks).toBe(1)
  })

  it('400ms 长任务压住帧卡顿时事件记为 long-task 且 longTasks=1', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)
    harness.emitLongTask({ durationMs: 400 }, 300)
    harness.pumpHealthyUntil(560)

    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({ kind: 'long-task', longTasks: 1, worstFrameMs: 400, durationMs: 400 })
  })

  it('纯掉帧场景 kind 保持 frame-gap 且 longTasks 为 0', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)
    harness.pumpHealthyUntil(380)

    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({ kind: 'frame-gap', longTasks: 0 })
  })

  it('没有开着的 episode 时长任务独立 emit 一条 long-task', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(16)
    expect(harness.episodes).toHaveLength(0)

    harness.emitLongTask({ durationMs: 120 }, 1000)
    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0]).toMatchObject({
      kind: 'long-task',
      startedAtMs: 880, // now() - durationMs
      durationMs: 120,
      worstFrameMs: 120,
      slowFrames: 1,
      longTasks: 1,
      droppedFrames: 6, // floor(120 / 16.67) = 7 帧 → 丢了 6 帧
    })
  })

  it('低于 longTaskMs 的长任务被忽略', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)

    harness.emitLongTask({ durationMs: 40 }, 100)
    expect(harness.episodes).toHaveLength(0)
    expect(harness.watcher.stats().longTasks).toBe(0)
  })
})

describe('perf jank watcher / 可见性', () => {
  it('隐藏时立刻收尾并停帧，恢复后不产生巨大假 delta', () => {
    const harness = createHarness()
    harness.watcher.start()
    harness.pumpFrame(0)
    harness.pumpFrame(180)

    harness.setNow(2000)
    harness.setVisibility(false)
    expect(harness.episodes).toHaveLength(1)
    expect(harness.episodes[0].worstFrameMs).toBe(180)
    expect(harness.pendingFrames()).toBe(0) // 帧循环已停
    expect(harness.longTaskSubscribers()).toBe(1) // 长任务观察保留
    expect(harness.visibilitySubscribers()).toBe(1)

    // 隐藏期间的长任务仍然被看见。
    harness.emitLongTask({ durationMs: 300 }, 2100)
    expect(harness.episodes).toHaveLength(2)
    expect(harness.episodes[1].kind).toBe('long-task')

    harness.setNow(60000)
    harness.setVisibility(true)
    expect(harness.pendingFrames()).toBe(1)

    harness.pumpFrame(60180) // 恢复后的第一帧只做基线
    expect(harness.episodes).toHaveLength(2)
    harness.pumpFrame(60196) // delta 16 → 健康帧
    expect(harness.episodes).toHaveLength(2)
  })
})

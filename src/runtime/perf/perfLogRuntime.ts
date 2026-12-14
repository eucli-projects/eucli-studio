/**
 * 性能日志运行时：把「卡顿采样 → 事件 → 有界批量投递」装配成一个可开关的对象。
 *
 * 分层关系（每层都不认识邻层的内部）：
 *   perfJankWatcher  只判定卡顿，产出 episode
 *   perfLogContext   提供卡顿发生时的现场快照
 *   domain/perfLog   事件结构与单行 JSON 格式的唯一事实源
 *   perfLogBuffer    攒批、限容、失败回灌重试
 *   perfLogClient    RPC 参数整形与回执归一化
 *
 * 本模块是唯一把它们连起来的地方：它自己不含判定逻辑、不含格式细节、不含重试策略，
 * 因此任何一个环节换实现都不需要改这里以外的代码。
 */

import {
  createPerfLogEvent,
  createPerfLogSessionLine,
  estimateDroppedFrames,
  serializePerfLogLine,
  type PerfLogSettings,
  type PerfLogThresholds,
} from '../../domain/perfLog'
import type { PerfLogClient, PerfLogLimits } from './perfLogClient'
import { createPerfLogContext, readPageVisibility, type PerfLogContext } from './perfLogContext'
import { createPerfLogBuffer, type PerfLogBuffer } from './perfLogBuffer'
import { createJankWatcher, type JankAttribution, type JankEpisode, type JankLongTaskEntry } from './perfJankWatcher'
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../../ui/scheduling/frameSlicedQueue'

export type PerfLogRuntimeOptions = {
  client: PerfLogClient
  readState: () => any
  thresholds: PerfLogThresholds
  limits: PerfLogLimits
  /** 用户当前的观测设置：会话行要如实写下「这份日志是按什么设置采的」。 */
  settings: PerfLogSettings
  metadata: { appVersion: string; platform: string; devicePixelRatio: number; hardwareConcurrency: number }
  /** 落盘时间戳用的墙钟；缺省 Date.now。采样节拍不受它影响（见 monotonicNow）。 */
  now?: () => number
}

export type PerfLogRuntimeStats = {
  /** 本会话已投递的 jank 事件条数（不含会话行）。 */
  emitted: number
  pending: number
  dropped: number
  flushed: number
  failures: number
  lastError: string
}

export type PerfLogRuntimeStatus = {
  records: number
  bytes: number
  files: number
  dir: string
  /**
   * 读后端状态失败或后端自己报了错时的文案；空串代表一切正常。
   * 写盘失败会带上「什么时候失败的」——没有时间，三天前的旧错误在面板上看起来和刚才的一模一样。
   */
  error: string
}

export type PerfLogRuntime = {
  start: () => void
  stop: () => void
  isRunning: () => boolean
  flush: () => Promise<void>
  stats: () => PerfLogRuntimeStats
  status: () => Promise<PerfLogRuntimeStatus>
  clear: () => Promise<void>
  injectJank: (durationMs: number) => void
  /**
   * 现场快照读取口：诊断入口要回答「下一条事件会带上什么现场」，
   * 而这个快照必须来自运行时持有的那一个实例，否则诊断看到的不是真实采样现场。
   */
  context: () => PerfLogContext
}

/**
 * 后端单批硬上限是 200 行（backend-go/perf_log.go 的 perfLogMaxLinesPerAppend），
 * 缓冲容量直接取同一个数字：一次投递的快照永远不可能超过后端上限。
 * 不在这里做运行期切批 —— 切批中途失败会把已经写进文件的那几批整份重投一遍。
 */
const BUFFER_CAPACITY = 200
/**
 * 阈值只用来让「密集期」尽快落盘；真正的节拍是 FLUSH_DELAY_MS。
 * 卡顿事件本身稀疏（冷却期内同一波卡顿只记一条），攒 2s 再写能把磁盘写次数压到可忽略。
 */
const FLUSH_THRESHOLD = 20
const FLUSH_DELAY_MS = 2000
const FRAME_BUDGET_MS = 1000 / 60

const NOOP = (): void => {}

/**
 * 帧采样节拍用单调时钟：系统时钟被调整（NTP 校时 / 用户改时间）时不会跳变，
 * 否则一次校时就会在帧间隔里造出一个巨大的假 delta。
 */
function monotonicNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
}

/**
 * 帧采样必须有真实的 rAF。通过受控底层帧调度原语排帧：
 * 没有真实帧循环（node / worker）时返回 0 而不排帧，绝不用定时器伪造帧节拍。
 */
function requestFrame(callback: (timestampMs: number) => void): number {
  return scheduleAnimationFrame(callback)
}

function cancelFrame(handle: number): void {
  cancelScheduledAnimationFrame(handle)
}

function subscribeDocumentVisibility(listener: (visible: boolean) => void): () => void {
  if (typeof document === 'undefined') return NOOP
  const onChange = (): void => listener(readPageVisibility() === 'visible')
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * 长任务归因：PerformanceObserver 给出的 attribution 是「容器」信息（iframe / script / window），
 * 不含函数名。有就带上、没有就不写，绝不猜一个函数名出来。
 */
function longTaskAttribution(entry: PerformanceEntry): JankAttribution | undefined {
  const raw = (entry as { attribution?: unknown }).attribution
  const first = Array.isArray(raw) ? raw[0] : null
  if (!first || typeof first !== 'object') return undefined
  const detail = first as Record<string, unknown>
  const attribution: JankAttribution = {}
  const container = textOf(detail.containerName) || textOf(detail.containerId) || textOf(detail.containerType)
  const script = textOf(detail.containerSrc)
  if (container) attribution.container = container
  if (script) attribution.script = script
  return attribution.container || attribution.script ? attribution : undefined
}

/**
 * 只在引擎明确支持 longtask 时订阅：不支持却强行 observe() 会直接抛错（Safari / 部分 WebView）。
 * 退化结果是「只有帧采样」，而不是让整个运行时启动失败。
 */
function subscribeLongTasks(listener: (entry: JankLongTaskEntry) => void): () => void {
  if (typeof PerformanceObserver === 'undefined') return NOOP
  const supported = (PerformanceObserver as { supportedEntryTypes?: unknown }).supportedEntryTypes
  if (!Array.isArray(supported) || !supported.includes('longtask')) return NOOP
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      listener({ durationMs: entry.duration, attribution: longTaskAttribution(entry) })
    }
  })
  observer.observe({ entryTypes: ['longtask'] })
  return () => observer.disconnect()
}

function toErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 面板文案里的时间：`YYYY-MM-DD HH:mm`（本地时区）。
 * 只到分钟：面板是一行字，秒和毫秒只是噪声，而「几点几分出的问题」已经够对表了。
 * 不复用 domain 的落盘时间格式：那条是机器可解析的 ISO 串，这条是给人看的。
 */
function formatErrorClock(atMs: number): string {
  const date = new Date(atMs)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 后端报的写盘 / 淘汰失败 → 面板上那一行文案。空错误直接给空串，面板据此不显示这一行。 */
export function describePerfLogBackendError(lastError: string, lastErrorAt: number): string {
  if (!lastError) return ''
  return `${formatErrorClock(lastErrorAt)} 写盘失败：${lastError}`
}

/** 外部数值一律收敛成合法毫秒：诊断入口是给人手敲的，非法输入只能按 0 处理，不能把运行时炸掉。 */
function toDurationMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

export function createPerfLogRuntime(options: PerfLogRuntimeOptions): PerfLogRuntime {
  const client = options.client
  const wallClock = options.now ?? Date.now
  const context = createPerfLogContext({ readState: options.readState })
  // 阈值、保留策略与设置都在创建时快照：采样途中改配置只会让同一份日志前后口径不一致。
  const thresholds: PerfLogThresholds = { ...options.thresholds }
  const limits: PerfLogLimits = { ...options.limits }
  const settings: PerfLogSettings = { ...options.settings }
  const metadata = { ...options.metadata }

  let running = false
  let emitted = 0

  function createBuffer(): PerfLogBuffer<string> {
    return createPerfLogBuffer<string>({
      capacity: BUFFER_CAPACITY,
      flushThreshold: FLUSH_THRESHOLD,
      flushDelayMs: FLUSH_DELAY_MS,
      // 投递失败的重试与记账全归缓冲：这里不做二次包裹，否则失败会被记成两笔。
      flush: async (lines) => {
        await client.append([...lines], limits)
      },
    })
  }

  /** 当前缓冲。clear() 会整体换一只新的：旧缓冲里的待投递行属于刚被删掉的文件。 */
  let buffer: PerfLogBuffer<string> = createBuffer()

  /**
   * 唯一装配点：真实卡顿与诊断注入都必须走它，产出的才是同一种日志。
   * 没有返回值：投递与否只由 running 与缓冲状态决定，调用方不需要、也无法据此改自己的状态。
   */
  function emitEpisode(episode: JankEpisode): void {
    // 停止之后不再记录：watcher 已经断开，注入也必须遵守同一个开关，
    // 否则诊断注入会在应用停止观测之后继续往磁盘里写行。
    if (!running) return
    const event = createPerfLogEvent({
      kind: episode.kind,
      durationMs: episode.durationMs,
      worstFrameMs: episode.worstFrameMs,
      slowFrames: episode.slowFrames,
      // longTasks 是「这次卡顿里有几条长任务」：kind 已经说明主导来源，
      // 这个数字说明强度——0 条不会写进日志（见 domain/perfLog 的序列化）。
      longTasks: episode.longTasks,
      droppedFrames: episode.droppedFrames,
      atMs: wallClock(),
      monotonicMs: monotonicNow(),
      ctx: context.snapshot(),
      thresholds: { frameGapMs: thresholds.frameGapMs, slowFrameMs: thresholds.slowFrameMs },
      attribution: episode.attribution,
    })
    buffer.push(serializePerfLogLine(event))
    emitted += 1
  }

  const watcher = createJankWatcher({
    now: monotonicNow,
    requestFrame,
    cancelFrame,
    onEpisode: emitEpisode,
    thresholds,
    frameBudgetMs: FRAME_BUDGET_MS,
    subscribeLongTasks,
    subscribeVisibility: subscribeDocumentVisibility,
    isVisible: () => readPageVisibility() === 'visible',
  })

  function start(): void {
    if (running) return
    running = true
    // 一次 start 就是一份新的采样会话：records 报的必须和这条会话行对得上。
    emitted = 0
    // 会话行先入队：之后任何一行都能在同一个文件里找到它在什么环境和什么设置下采的。
    buffer.push(
      createPerfLogSessionLine({
        startedAtMs: wallClock(),
        appVersion: metadata.appVersion,
        platform: metadata.platform,
        devicePixelRatio: metadata.devicePixelRatio,
        hardwareConcurrency: metadata.hardwareConcurrency,
        settings,
        thresholds,
      }),
    )
    watcher.start()
  }

  function stop(): void {
    if (!running) return
    running = false
    watcher.stop()
    // 收尾冲一次但不等待：stop 可能发生在页面卸载路径上，不能把宿主卡住。
    // 失败只留在缓冲的 stats 里（failures / lastError），残留行会在下一次 start 时随节拍重投。
    void buffer.flushNow()
  }

  function isRunning(): boolean {
    return running
  }

  function flush(): Promise<void> {
    return buffer.flushNow()
  }

  function stats(): PerfLogRuntimeStats {
    const current = buffer.stats()
    return {
      emitted,
      pending: current.pending,
      dropped: current.dropped,
      flushed: current.flushed,
      failures: current.failures,
      lastError: current.lastError,
    }
  }

  async function status(): Promise<PerfLogRuntimeStatus> {
    // 状态查询是给 UI / 诊断入口读的：异常必须变成 error 文本返回，不能让面板因为读状态而崩。
    try {
      const backend = await client.status()
      return {
        records: emitted,
        bytes: backend.bytes,
        files: backend.files,
        dir: backend.dir,
        error: describePerfLogBackendError(backend.lastError, backend.lastErrorAt),
      }
    } catch (error) {
      return { records: emitted, bytes: 0, files: 0, dir: '', error: toErrorText(error) }
    }
  }

  async function clear(): Promise<void> {
    // 清空失败要让调用方知道（面板要如实报错），所以这里不吞异常。
    await client.clear()
    emitted = 0
    // 待投递的旧行属于刚被删掉的文件：换一只空缓冲，旧缓冲连同定时器一起销毁。
    // 否则下一次 flush 会把它们写进新文件，用户看到的「已清空」就等于没清。
    const stale = buffer
    buffer = createBuffer()
    stale.dispose()
  }

  function injectJank(durationMs: number): void {
    const duration = toDurationMs(durationMs)
    // 与真实帧采样产出同一种 episode：同一个 emitEpisode、同一条事件构造与投递。
    // 归因里留下注入标记，事后分析能把自测产生的卡顿和用户真实体感分开。
    emitEpisode({
      kind: 'frame-gap',
      startedAtMs: monotonicNow() - duration,
      durationMs: duration,
      worstFrameMs: duration,
      slowFrames: 1,
      longTasks: 0,
      droppedFrames: estimateDroppedFrames(duration, FRAME_BUDGET_MS),
      attribution: { fn: 'injectJank' },
    })
  }

  return { start, stop, isRunning, flush, stats, status, clear, injectJank, context: () => context.snapshot() }
}

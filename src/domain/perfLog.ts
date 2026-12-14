// 性能日志的纯事实层：把采样到的数字变成结构化事件与单行 JSON 文本。
// 这里刻意不碰 DOM / React / 文件 IO / 定时器，也不 import 项目内任何模块：
// 采样器、落盘层、设置面板都可以随时替换，而「一条日志长什么样」必须只有一个答案，
// 离线分析脚本才能直接照抄这些字段定义。

export const PERF_LOG_SCHEMA_VERSION = 1

export type PerfLogSensitivity = 'sensitive' | 'standard' | 'relaxed'

export const PERF_LOG_SENSITIVITY_VALUES: readonly PerfLogSensitivity[] = ['sensitive', 'standard', 'relaxed']
export const PERF_LOG_SENSITIVITY_DEFAULT: PerfLogSensitivity = 'standard'

// 中文标签放在领域层而不是 UI 层：下拉框顺序、取值顺序、阈值表三者必须永远同序，
// 一旦分散到两处，加档位时就一定会漏改一边。
export const PERF_LOG_SENSITIVITY_LABELS: Record<PerfLogSensitivity, string> = {
  sensitive: '灵敏',
  standard: '标准',
  relaxed: '迟钝',
}

export type PerfLogThresholds = {
  frameGapMs: number
  slowFrameMs: number
  slowFrameCount: number
  quietMs: number
  cooldownMs: number
  longTaskMs: number
}

// 三档阈值的唯一事实源，装配层禁止再写一份数字。
// 灵敏档贴着 60Hz 的两三帧（50ms 单帧 / 34ms 慢帧），用来定位轻微抖动；
// 标准档是「用户能明显察觉」的粗线；迟钝档只抓成片掉帧，避免低端机满屏噪声。
const PERF_LOG_THRESHOLDS: Record<PerfLogSensitivity, PerfLogThresholds> = {
  sensitive: { frameGapMs: 50, slowFrameMs: 34, slowFrameCount: 3, quietMs: 800, cooldownMs: 1000, longTaskMs: 50 },
  standard: { frameGapMs: 100, slowFrameMs: 50, slowFrameCount: 3, quietMs: 1000, cooldownMs: 1000, longTaskMs: 50 },
  relaxed: { frameGapMs: 200, slowFrameMs: 100, slowFrameCount: 5, quietMs: 1500, cooldownMs: 1500, longTaskMs: 100 },
}

// 只认精确匹配，不做大小写或近义词的模糊归一：
// 脏值悄悄落成某个档位会让阈值变得不可预期，比直接回落默认档更难解释日志。
export function normalizePerfLogSensitivity(value: unknown): PerfLogSensitivity {
  const matched = PERF_LOG_SENSITIVITY_VALUES.find((candidate) => candidate === value)
  return matched ?? PERF_LOG_SENSITIVITY_DEFAULT
}

// 返回新对象而不是共享引用：装配层会在此基础上按单项覆盖，改坏了共享表会污染全局。
export function perfLogThresholdsOf(value: unknown): PerfLogThresholds {
  return { ...PERF_LOG_THRESHOLDS[normalizePerfLogSensitivity(value)] }
}

// 存储上限的护栏：低于下限存不下一次有意义的回溯，高于上限会把用户磁盘吃到自己身上。
export const PERF_LOG_MAX_TOTAL_MB_MIN = 64
export const PERF_LOG_MAX_TOTAL_MB_DEFAULT = 256
export const PERF_LOG_MAX_TOTAL_MB_MAX = 2048

export const PERF_LOG_MAX_FILES_MIN = 8
export const PERF_LOG_MAX_FILES_DEFAULT = 120
export const PERF_LOG_MAX_FILES_MAX = 1000

export const PERF_LOG_MAX_AGE_DAYS_MIN = 1
export const PERF_LOG_MAX_AGE_DAYS_DEFAULT = 30
export const PERF_LOG_MAX_AGE_DAYS_MAX = 365

export type PerfLogSettings = {
  enabled: boolean
  sensitivity: PerfLogSensitivity
  maxTotalMb: number
  maxFiles: number
  maxAgeDays: number
}

function finiteNumberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clampedIntegerOf(value: unknown, min: number, max: number, fallback: number): number {
  const raw = finiteNumberOf(value)
  if (raw === null) return fallback
  return Math.round(Math.min(max, Math.max(min, raw)))
}

/**
 * 设置项的归一化入口。入参是持久化数据，可能是旧版本写的、被手改过的、或缺字段的，
 * 所以按「有限数 → 范围收敛，非数 → 默认值」处理，而不是相信调用方已经给对。
 */
export function normalizePerfLogSettings(raw: unknown): PerfLogSettings {
  const source: Record<string, unknown> = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    // 开关只认严格 true：'true' / 1 都不算打开，诊断开关不留解释空间。
    enabled: source.enabled === true,
    sensitivity: normalizePerfLogSensitivity(source.sensitivity),
    maxTotalMb: clampedIntegerOf(
      source.maxTotalMb,
      PERF_LOG_MAX_TOTAL_MB_MIN,
      PERF_LOG_MAX_TOTAL_MB_MAX,
      PERF_LOG_MAX_TOTAL_MB_DEFAULT,
    ),
    maxFiles: clampedIntegerOf(source.maxFiles, PERF_LOG_MAX_FILES_MIN, PERF_LOG_MAX_FILES_MAX, PERF_LOG_MAX_FILES_DEFAULT),
    maxAgeDays: clampedIntegerOf(
      source.maxAgeDays,
      PERF_LOG_MAX_AGE_DAYS_MIN,
      PERF_LOG_MAX_AGE_DAYS_MAX,
      PERF_LOG_MAX_AGE_DAYS_DEFAULT,
    ),
  }
}

export type PerfLogEventKind = 'frame-gap' | 'long-task' | 'event-loop-lag'

export type PerfLogAttribution = { container?: string; script?: string; fn?: string }

export type PerfLogInput = {
  kind: PerfLogEventKind
  durationMs: number
  worstFrameMs?: number
  slowFrames?: number
  longTasks?: number
  droppedFrames?: number
  atMs?: number
  monotonicMs?: number
  ctx?: Record<string, unknown>
  attribution?: PerfLogAttribution
  thresholds?: Partial<Pick<PerfLogThresholds, 'frameGapMs' | 'slowFrameMs'>>
  id?: string
}

export type PerfLogJankEvent = {
  type: 'jank'
  schema: number
  id: string
  at: string
  atMs: number
  monotonicMs: number
  kind: PerfLogEventKind
  durationMs: number
  worstFrameMs: number
  slowFrames: number
  // 只在真有长任务并进这次卡顿时才出现：缺省即 0，老日志照样按「没有长任务」解析。
  longTasks?: number
  droppedFrames: number
  thresholds: { frameGapMs: number; slowFrameMs: number }
  ctx: Record<string, unknown>
  attribution?: PerfLogAttribution
}

function finiteOf(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function countOf(value: number | undefined): number {
  return Math.max(0, Math.round(finiteOf(value, 0)))
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function padNumber(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

/**
 * 本地时区 ISO 串（YYYY-MM-DDTHH:mm:ss.SSS+HH:MM）。
 * 不用 toISOString：那是 UTC，读日志的人按本地钟点对表时会整整错开一个时区（东八区差 8 小时），
 * 而性能排查几乎总是「我几点几分点了什么」，对不上的时间戳等于没有时间戳。
 */
function toLocalIsoString(ms: number): string {
  const date = new Date(ms)
  const offsetMinutes = -date.getTimezoneOffset()
  const offsetAbs = Math.abs(offsetMinutes)
  const offsetText = `${offsetMinutes < 0 ? '-' : '+'}${padNumber(Math.trunc(offsetAbs / 60), 2)}:${padNumber(offsetAbs % 60, 2)}`
  const dayText = `${padNumber(date.getFullYear(), 4)}-${padNumber(date.getMonth() + 1, 2)}-${padNumber(date.getDate(), 2)}`
  const timeText = `${padNumber(date.getHours(), 2)}:${padNumber(date.getMinutes(), 2)}:${padNumber(date.getSeconds(), 2)}.${padNumber(date.getMilliseconds(), 3)}`
  return `${dayText}T${timeText}${offsetText}`
}

const EVENT_ID_SEQUENCE_MODULO = 36 ** 3
let eventIdSequence = 0

// 同一毫秒里常常连着产出好几条事件（一次卡顿会连带帧间隔与长任务），
// 所以序号由模块自增而不是随机：同毫秒内必不重复，人也一眼能看出先后。
// 时钟取整到毫秒，避免注入的假时钟带小数时 base36 出现小数点。
function nextEventId(clockMs: number): string {
  eventIdSequence = (eventIdSequence + 1) % EVENT_ID_SEQUENCE_MODULO
  return `jk-${Math.trunc(clockMs).toString(36)}-${padNumber(eventIdSequence, 3)}`
}

// 归因字段是给人 grep 的锚点：空串既不指向组件也不指向脚本，只会给每行日志加噪声，
// 所以没值的项直接不写。
function attributionOf(value: PerfLogAttribution | undefined): PerfLogAttribution | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const attribution: PerfLogAttribution = {}
  const container = textOf(value.container)
  const script = textOf(value.script)
  const fn = textOf(value.fn)
  if (container) attribution.container = container
  if (script) attribution.script = script
  if (fn) attribution.fn = fn
  return Object.keys(attribution).length > 0 ? attribution : undefined
}

// 事件只吃两个阈值覆盖（当场判定是否卡顿的口径），其余档位参数由设置层统一决定；
// 缺项回落默认档，保证单看一行日志也能自解释。
function resolveEventThresholds(
  overrides: Partial<Pick<PerfLogThresholds, 'frameGapMs' | 'slowFrameMs'>> | undefined,
): PerfLogJankEvent['thresholds'] {
  const base = perfLogThresholdsOf(PERF_LOG_SENSITIVITY_DEFAULT)
  return {
    frameGapMs: finiteOf(overrides?.frameGapMs, base.frameGapMs),
    slowFrameMs: finiteOf(overrides?.slowFrameMs, base.slowFrameMs),
  }
}

/**
 * 采样数字 → 一条卡顿事件。
 * 数值口径：非有限值一律取 0（NaN 写进日志只会让分析脚本集体中毒），
 * 时长取整到毫秒（日志精度就是毫秒），帧数取整且不许为负。
 */
export function createPerfLogEvent(input: PerfLogInput, deps: { now?: () => number } = {}): PerfLogJankEvent {
  const clockMs = Math.trunc((deps.now ?? Date.now)())
  // atMs 没有「合法地等于 0」的情形（那是 1970），所以非有限值等同于未提供，直接读时钟。
  // 顺带取整：at 只能表达整毫秒，atMs 留小数就会和 at 对不上。
  const atMs = Math.round(finiteOf(input.atMs, clockMs))
  const longTasks = countOf(input.longTasks)
  const base: PerfLogJankEvent = {
    type: 'jank',
    schema: PERF_LOG_SCHEMA_VERSION,
    id: textOf(input.id) || nextEventId(clockMs),
    at: toLocalIsoString(atMs),
    atMs,
    monotonicMs: finiteOf(input.monotonicMs, 0),
    kind: input.kind,
    durationMs: Math.round(finiteOf(input.durationMs, 0)),
    worstFrameMs: Math.round(finiteOf(input.worstFrameMs, 0)),
    slowFrames: countOf(input.slowFrames),
    // 0 和「没有这个字段」是同一件事：不写出去，单行更紧凑，老日志解析也不受影响。
    ...(longTasks > 0 ? { longTasks } : {}),
    droppedFrames: countOf(input.droppedFrames),
    thresholds: resolveEventThresholds(input.thresholds),
    // 事件记录的是「那一刻的事实」：浅拷贝一层，避免调用方之后改同一个 ctx 对象把历史事实改掉。
    ctx: { ...input.ctx },
  }
  const attribution = attributionOf(input.attribution)
  return attribution ? { ...base, attribution } : base
}

const DEFAULT_FRAME_BUDGET_MS = 1000 / 60

/**
 * 掉帧估算：把一段被卡住的时间换算成「本该画出多少帧」。
 * 减 1 是因为跨过预算线的那一帧仍然会被画出来，卡顿只吃掉它之后的帧。
 * budget 非法时按 60Hz 处理而不是抛错：采样器在低端机上给出 NaN 时，
 * 宁可记一个保守数字，也不要让观测动作本身变成故障。
 */
export function estimateDroppedFrames(durationMs: number, budgetMs: number): number {
  const budget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_FRAME_BUDGET_MS
  return Math.max(0, Math.floor(finiteOf(durationMs, 0) / budget) - 1)
}

const CIRCULAR_MARK = '[circular]'

/**
 * 把任意载荷转成 JSON 可序列化的纯数据。
 * 观测链路自己不能成为故障源：调用方塞进来的函数、undefined、循环引用都不许让写日志这一步抛错，
 * 否则一次载荷异常会连带丢掉这条事件，甚至把调用栈一起打断。
 * 只有「祖先引用」才算环（靠 finally 里的 delete 界定），兄弟节点重复引用是正常数据，不该被标记。
 */
function toJsonSafe(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null) return null
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value
    case 'number':
      // NaN / Infinity 过 JSON 会变成 null，读日志的人会误以为「这里没有值」，保留成字符串更接近事实。
      return Number.isFinite(value) ? value : String(value)
    case 'bigint':
      return `${value}n`
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined
    default:
      break
  }
  const record = value as object
  if (seen.has(record)) return CIRCULAR_MARK
  seen.add(record)
  try {
    // Date 的自有可枚举属性为空，不特判就会在日志里退化成 {}。
    if (record instanceof Date) return toLocalIsoString(record.getTime())
    if (Array.isArray(record)) {
      return record.map((item) => {
        const safe = toJsonSafe(item, seen)
        // 数组不能塌陷，缺位用 null 占住，保证下标与原始数据对齐。
        return safe === undefined ? null : safe
      })
    }
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(record)) {
      const safe = toJsonSafe(item, seen)
      if (safe !== undefined) out[key] = safe
    }
    return out
  } finally {
    seen.delete(record)
  }
}

/**
 * 一条事件一行 JSON。
 * 键顺序按 PerfLogJankEvent 的声明顺序手写，不做字母排序：
 * 日志多半是直接翻看和逐行 diff 的，语义顺序稳定比字典序好读。
 */
export function serializePerfLogLine(event: PerfLogJankEvent): string {
  const payload: Record<string, unknown> = {
    type: event.type,
    schema: event.schema,
    id: event.id,
    at: event.at,
    atMs: event.atMs,
    monotonicMs: event.monotonicMs,
    kind: event.kind,
    durationMs: event.durationMs,
    worstFrameMs: event.worstFrameMs,
    slowFrames: event.slowFrames,
    // longTasks 紧跟在 slowFrames 之后：它解释的正是「这串慢帧里有没有长任务」。
    // 只在有值时才写出去——纯掉帧事件不该多出一个 "longTasks":0，老日志解析也不受影响。
    ...(event.longTasks ? { longTasks: event.longTasks } : {}),
    droppedFrames: event.droppedFrames,
    thresholds: {
      frameGapMs: event.thresholds.frameGapMs,
      slowFrameMs: event.thresholds.slowFrameMs,
    },
    ctx: toJsonSafe(event.ctx, new WeakSet<object>()),
  }
  if (event.attribution) payload.attribution = toJsonSafe(event.attribution, new WeakSet<object>())
  // JSON 会把字符串里的换行转义成 \n，结果天然单行；这是「一行一条」格式的硬前提。
  return JSON.stringify(payload)
}

export type PerfLogSessionInput = {
  startedAtMs?: number
  appVersion?: string
  platform?: string
  devicePixelRatio?: number
  hardwareConcurrency?: number
  settings?: PerfLogSettings
  thresholds?: PerfLogThresholds
}

/**
 * 会话行：一次运行一条，写明「这份日志是在什么环境下采的」，否则事后无法判断某条卡顿该不该被采信。
 * 缺字段用空串 / 0 而不是 null：下游是 JSONL 加简单解析，缺值类型统一才不会到处判空。
 */
export function createPerfLogSessionLine(input: PerfLogSessionInput): string {
  const atMs = Math.round(finiteOf(input.startedAtMs, Date.now()))
  const settings = normalizePerfLogSettings(input.settings)
  // 没显式给阈值就按设置里的灵敏度档位推导，保证会话行与事件行写的永远是同一套数字。
  const thresholds = input.thresholds ?? perfLogThresholdsOf(settings.sensitivity)
  return JSON.stringify({
    type: 'session',
    schema: PERF_LOG_SCHEMA_VERSION,
    at: toLocalIsoString(atMs),
    atMs,
    appVersion: textOf(input.appVersion),
    platform: textOf(input.platform),
    devicePixelRatio: finiteOf(input.devicePixelRatio, 0),
    hardwareConcurrency: finiteOf(input.hardwareConcurrency, 0),
    settings,
    thresholds: {
      frameGapMs: thresholds.frameGapMs,
      slowFrameMs: thresholds.slowFrameMs,
      slowFrameCount: thresholds.slowFrameCount,
      quietMs: thresholds.quietMs,
      cooldownMs: thresholds.cooldownMs,
      longTaskMs: thresholds.longTaskMs,
    },
  })
}

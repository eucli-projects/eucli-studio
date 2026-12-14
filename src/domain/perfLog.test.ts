import { describe, expect, it } from 'vitest'
import {
  PERF_LOG_MAX_AGE_DAYS_DEFAULT,
  PERF_LOG_MAX_AGE_DAYS_MAX,
  PERF_LOG_MAX_AGE_DAYS_MIN,
  PERF_LOG_MAX_FILES_DEFAULT,
  PERF_LOG_MAX_FILES_MAX,
  PERF_LOG_MAX_FILES_MIN,
  PERF_LOG_MAX_TOTAL_MB_DEFAULT,
  PERF_LOG_MAX_TOTAL_MB_MAX,
  PERF_LOG_MAX_TOTAL_MB_MIN,
  PERF_LOG_SCHEMA_VERSION,
  PERF_LOG_SENSITIVITY_DEFAULT,
  PERF_LOG_SENSITIVITY_LABELS,
  PERF_LOG_SENSITIVITY_VALUES,
  createPerfLogEvent,
  createPerfLogSessionLine,
  estimateDroppedFrames,
  normalizePerfLogSensitivity,
  normalizePerfLogSettings,
  perfLogThresholdsOf,
  serializePerfLogLine,
} from './perfLog'

// 期望的时间串在测试里独立拼一遍：不 import 内部私有格式化函数，
// 否则就是「用实现验证实现」，格式一旦跑偏测试也照样绿。
function localIsoText(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  const offsetMinutes = -date.getTimezoneOffset()
  const offsetAbs = Math.abs(offsetMinutes)
  const offset = `${offsetMinutes < 0 ? '-' : '+'}${pad(Math.trunc(offsetAbs / 60))}:${pad(offsetAbs % 60)}`
  const day = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
  return `${day}T${time}${offset}`
}

const SENSITIVE_THRESHOLDS = {
  frameGapMs: 50,
  slowFrameMs: 34,
  slowFrameCount: 3,
  quietMs: 800,
  cooldownMs: 1000,
  longTaskMs: 50,
}
const STANDARD_THRESHOLDS = {
  frameGapMs: 100,
  slowFrameMs: 50,
  slowFrameCount: 3,
  quietMs: 1000,
  cooldownMs: 1000,
  longTaskMs: 50,
}
const RELAXED_THRESHOLDS = {
  frameGapMs: 200,
  slowFrameMs: 100,
  slowFrameCount: 5,
  quietMs: 1500,
  cooldownMs: 1500,
  longTaskMs: 100,
}

const JANK_KEYS = [
  'type',
  'schema',
  'id',
  'at',
  'atMs',
  'monotonicMs',
  'kind',
  'durationMs',
  'worstFrameMs',
  'slowFrames',
  'droppedFrames',
  'thresholds',
  'ctx',
  'attribution',
]

const SESSION_KEYS = [
  'type',
  'schema',
  'at',
  'atMs',
  'appVersion',
  'platform',
  'devicePixelRatio',
  'hardwareConcurrency',
  'settings',
  'thresholds',
]

describe('schema 与灵敏度档位', () => {
  it('schema 版本从 1 起步，默认档为标准', () => {
    expect(PERF_LOG_SCHEMA_VERSION).toBe(1)
    expect(PERF_LOG_SENSITIVITY_DEFAULT).toBe('standard')
    expect([...PERF_LOG_SENSITIVITY_VALUES]).toEqual(['sensitive', 'standard', 'relaxed'])
  })

  it('中文标签与取值一一对应', () => {
    expect(PERF_LOG_SENSITIVITY_LABELS).toEqual({ sensitive: '灵敏', standard: '标准', relaxed: '迟钝' })
  })

  it('只认精确值，其余一律回落标准档', () => {
    expect(normalizePerfLogSensitivity('sensitive')).toBe('sensitive')
    expect(normalizePerfLogSensitivity('relaxed')).toBe('relaxed')
    for (const dirty of [undefined, null, '', 'Sensitive', 'normal', '标准', 42, {}, ['standard']]) {
      expect(normalizePerfLogSensitivity(dirty)).toBe('standard')
    }
  })
})

describe('阈值三档', () => {
  it('三档数值写死为唯一事实源', () => {
    expect(perfLogThresholdsOf('sensitive')).toEqual(SENSITIVE_THRESHOLDS)
    expect(perfLogThresholdsOf('standard')).toEqual(STANDARD_THRESHOLDS)
    expect(perfLogThresholdsOf('relaxed')).toEqual(RELAXED_THRESHOLDS)
  })

  it('未知档位回落标准档', () => {
    expect(perfLogThresholdsOf('turbo')).toEqual(STANDARD_THRESHOLDS)
    expect(perfLogThresholdsOf(undefined)).toEqual(STANDARD_THRESHOLDS)
  })

  it('每次都是副本，调用方改动不会污染共享表', () => {
    const thresholds = perfLogThresholdsOf('standard')
    thresholds.frameGapMs = 1
    expect(perfLogThresholdsOf('standard')).toEqual(STANDARD_THRESHOLDS)
    expect(thresholds).not.toBe(perfLogThresholdsOf('standard'))
  })
})

describe('设置归一化', () => {
  it('缺省给出默认设置，键顺序固定', () => {
    const settings = normalizePerfLogSettings(undefined)
    expect(settings).toEqual({
      enabled: false,
      sensitivity: 'standard',
      maxTotalMb: 256,
      maxFiles: 120,
      maxAgeDays: 30,
    })
    expect(Object.keys(settings)).toEqual(['enabled', 'sensitivity', 'maxTotalMb', 'maxFiles', 'maxAgeDays'])
  })

  it('越界值收敛到区间端点', () => {
    const settings = normalizePerfLogSettings({ maxTotalMb: 1, maxFiles: 1, maxAgeDays: 1 })
    expect(settings.maxTotalMb).toBe(PERF_LOG_MAX_TOTAL_MB_MIN)
    expect(settings.maxFiles).toBe(PERF_LOG_MAX_FILES_MIN)
    expect(settings.maxAgeDays).toBe(PERF_LOG_MAX_AGE_DAYS_MIN)
    const upper = normalizePerfLogSettings({ maxTotalMb: 99999, maxFiles: 99999, maxAgeDays: 99999 })
    expect(upper.maxTotalMb).toBe(PERF_LOG_MAX_TOTAL_MB_MAX)
    expect(upper.maxFiles).toBe(PERF_LOG_MAX_FILES_MAX)
    expect(upper.maxAgeDays).toBe(PERF_LOG_MAX_AGE_DAYS_MAX)
  })

  it('非数值回落默认，而不是落到下限', () => {
    const settings = normalizePerfLogSettings({ maxTotalMb: Number.NaN, maxFiles: '9999', maxAgeDays: Number.POSITIVE_INFINITY })
    expect(settings.maxTotalMb).toBe(PERF_LOG_MAX_TOTAL_MB_DEFAULT)
    expect(settings.maxFiles).toBe(PERF_LOG_MAX_FILES_DEFAULT)
    expect(settings.maxAgeDays).toBe(PERF_LOG_MAX_AGE_DAYS_DEFAULT)
    expect(normalizePerfLogSettings(null)).toEqual(normalizePerfLogSettings(undefined))
  })

  it('小数取整到整数档位', () => {
    expect(normalizePerfLogSettings({ maxTotalMb: 128.6 }).maxTotalMb).toBe(129)
  })

  it('开关只认严格 true', () => {
    expect(normalizePerfLogSettings({ enabled: true }).enabled).toBe(true)
    for (const dirty of [false, 'true', 1, '1', null, undefined]) {
      expect(normalizePerfLogSettings({ enabled: dirty }).enabled).toBe(false)
    }
  })

  it('灵敏度走同一套归一化', () => {
    expect(normalizePerfLogSettings({ sensitivity: 'relaxed' }).sensitivity).toBe('relaxed')
    expect(normalizePerfLogSettings({ sensitivity: 'nope' }).sensitivity).toBe('standard')
  })
})

describe('事件字段与数值口径', () => {
  it('时长四舍五入到整毫秒，帧数取整且不为负', () => {
    const event = createPerfLogEvent({
      kind: 'frame-gap',
      durationMs: 12.6,
      worstFrameMs: 33.5,
      slowFrames: 2.4,
      droppedFrames: -3,
      atMs: 1_700_000_000_000,
      monotonicMs: 123.456,
    })
    expect(event.type).toBe('jank')
    expect(event.schema).toBe(PERF_LOG_SCHEMA_VERSION)
    expect(event.kind).toBe('frame-gap')
    expect(event.durationMs).toBe(13)
    expect(event.worstFrameMs).toBe(34)
    expect(event.slowFrames).toBe(2)
    expect(event.droppedFrames).toBe(0)
    expect(event.atMs).toBe(1_700_000_000_000)
    // monotonicMs 是原始时钟读数，不参与取整规则。
    expect(event.monotonicMs).toBe(123.456)
  })

  it('非有限值一律取 0', () => {
    const event = createPerfLogEvent({
      kind: 'long-task',
      durationMs: Number.NaN,
      worstFrameMs: Number.POSITIVE_INFINITY,
      slowFrames: Number.NaN,
      droppedFrames: Number.NEGATIVE_INFINITY,
      monotonicMs: Number.NaN,
    })
    expect([event.durationMs, event.worstFrameMs, event.slowFrames, event.droppedFrames, event.monotonicMs]).toEqual([
      0, 0, 0, 0, 0,
    ])
  })

  it('缺省 ctx 是空对象，且事件记的是当时的快照', () => {
    const ctx: Record<string, unknown> = { action: 'send' }
    const event = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, ctx })
    expect(createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 }).ctx).toEqual({})
    ctx.action = 'changed'
    expect(event.ctx).toEqual({ action: 'send' })
  })

  it('缺省不写归因字段，空串归因被丢弃', () => {
    const plain = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 })
    expect('attribution' in plain).toBe(false)
    const blank = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, attribution: { container: '  ', script: '' } })
    expect('attribution' in blank).toBe(false)
    const named = createPerfLogEvent({
      kind: 'frame-gap',
      durationMs: 80,
      attribution: { container: ' ChatList ', script: ' main.js', fn: 'render' },
    })
    expect(named.attribution).toEqual({ container: 'ChatList', script: 'main.js', fn: 'render' })
  })
})

describe('at 与 id', () => {
  it('at 是本地时区 ISO 串，不是 UTC', () => {
    const event = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, atMs: 1_700_000_001_123 })
    expect(event.at).toBe(localIsoText(1_700_000_001_123))
    expect(event.at).not.toContain('Z')
    // 带偏移量的串必须能被 Date 原样解析回同一个时刻。
    expect(new Date(event.at).getTime()).toBe(1_700_000_001_123)
  })

  it('atMs 缺省取注入时钟，给值则取整', () => {
    const fromClock = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 }, { now: () => 1_700_000_000_456.7 })
    expect(fromClock.atMs).toBe(1_700_000_000_456)
    const given = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, atMs: 1234.6 }, { now: () => 9_999 })
    expect(given.atMs).toBe(1235)
    expect(given.at).toBe(localIsoText(1235))
  })

  it('id 缺省为 jk-<时钟 base36>-<三位序号>', () => {
    const event = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 }, { now: () => 1_700_000_000_123 })
    expect(event.id.startsWith(`jk-${(1_700_000_000_123).toString(36)}-`)).toBe(true)
    expect(event.id).toMatch(/^jk-[0-9a-z]+-[0-9a-z]{3}$/)
  })

  it('同毫秒多次调用 id 不重复', () => {
    const ids = new Set<string>()
    for (let index = 0; index < 50; index += 1) {
      ids.add(createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 }, { now: () => 1_700_000_000_123 }).id)
    }
    expect(ids.size).toBe(50)
  })

  it('显式 id 优先，空白 id 视为未提供', () => {
    expect(createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, id: 'custom-1' }).id).toBe('custom-1')
    expect(createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, id: '   ' }).id).toMatch(/^jk-[0-9a-z]+-[0-9a-z]{3}$/)
  })
})

describe('事件阈值覆盖', () => {
  it('缺省写标准档的两个阈值', () => {
    expect(createPerfLogEvent({ kind: 'frame-gap', durationMs: 80 }).thresholds).toEqual({ frameGapMs: 100, slowFrameMs: 50 })
  })

  it('单项覆盖只改自己，非法覆盖回落默认', () => {
    const overridden = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, thresholds: { frameGapMs: 250 } })
    expect(overridden.thresholds).toEqual({ frameGapMs: 250, slowFrameMs: 50 })
    const invalid = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, thresholds: { frameGapMs: Number.NaN, slowFrameMs: 0 } })
    expect(invalid.thresholds).toEqual({ frameGapMs: 100, slowFrameMs: 0 })
  })
})

describe('estimateDroppedFrames', () => {
  it('按帧预算换算并减一，最小为 0', () => {
    expect(estimateDroppedFrames(100, 10)).toBe(9)
    expect(estimateDroppedFrames(10, 10)).toBe(0)
    expect(estimateDroppedFrames(5, 10)).toBe(0)
    expect(estimateDroppedFrames(0, 10)).toBe(0)
  })

  it('非法预算按 60Hz 处理', () => {
    for (const budget of [Number.NaN, 0, -5, Number.NEGATIVE_INFINITY]) {
      expect(estimateDroppedFrames(200, budget)).toBe(estimateDroppedFrames(200, 1000 / 60))
    }
  })

  it('非法时长取 0', () => {
    expect(estimateDroppedFrames(Number.NaN, 10)).toBe(0)
    expect(estimateDroppedFrames(Number.POSITIVE_INFINITY, 10)).toBe(0)
  })
})

describe('单行序列化', () => {
  it('键顺序与类型声明一致', () => {
    const event = createPerfLogEvent({ kind: 'long-task', durationMs: 120, attribution: { fn: 'dock' } })
    expect(Object.keys(JSON.parse(serializePerfLogLine(event)))).toEqual(JANK_KEYS)
    const withoutAttribution = createPerfLogEvent({ kind: 'long-task', durationMs: 120 })
    expect(Object.keys(JSON.parse(serializePerfLogLine(withoutAttribution)))).toEqual(
      JANK_KEYS.filter((key) => key !== 'attribution'),
    )
  })

  it('结果永远是单行', () => {
    const event = createPerfLogEvent({ kind: 'long-task', durationMs: 120, ctx: { note: 'a\nb\r\nc' } })
    const line = serializePerfLogLine(event)
    expect(line).not.toContain('\n')
    expect(line).not.toContain('\r')
    expect(JSON.parse(line).ctx).toEqual({ note: 'a\nb\r\nc' })
  })

  it('longTasks 有值才写，且紧跟 slowFrames', () => {
    const event = createPerfLogEvent({ kind: 'long-task', durationMs: 400, slowFrames: 2, longTasks: 1, droppedFrames: 3 })
    const payload = JSON.parse(serializePerfLogLine(event))
    const keys = Object.keys(payload)
    expect(keys.indexOf('longTasks')).toBe(keys.indexOf('slowFrames') + 1)
    expect(payload.longTasks).toBe(1)

    // 0 / 缺省 / 非法值都不写出去：老日志不需要这个字段，解析端按「没有长任务」处理即可。
    for (const zeroish of [0, undefined, Number.NaN, -5]) {
      const plain = createPerfLogEvent({ kind: 'frame-gap', durationMs: 80, longTasks: zeroish })
      expect('longTasks' in plain).toBe(false)
      expect('longTasks' in JSON.parse(serializePerfLogLine(plain))).toBe(false)
    }
  })

  it('ctx 里的 undefined / 函数 / 符号被省略而不是抛错', () => {
    const event = createPerfLogEvent({
      kind: 'long-task',
      durationMs: 120,
      ctx: { kept: 1, missing: undefined, handler: () => 1, tag: Symbol('x') },
    })
    expect(JSON.parse(serializePerfLogLine(event)).ctx).toEqual({ kept: 1 })
  })

  it('循环引用降级成字符串而不是抛错', () => {
    const ctx: Record<string, unknown> = { name: 'dock' }
    ctx.self = ctx
    // 直接喂给序列化层：这里验的是「环必须被降级」，与 createPerfLogEvent 的快照拷贝无关。
    const base = createPerfLogEvent({ kind: 'long-task', durationMs: 120 })
    expect(JSON.parse(serializePerfLogLine({ ...base, ctx })).ctx).toEqual({ name: 'dock', self: '[circular]' })
  })

  it('兄弟节点重复引用不算环', () => {
    const shared = { rows: 3 }
    const event = createPerfLogEvent({ kind: 'long-task', durationMs: 120, ctx: { left: shared, right: shared } })
    expect(JSON.parse(serializePerfLogLine(event)).ctx).toEqual({ left: { rows: 3 }, right: { rows: 3 } })
  })

  it('数组缺位用 null 占住，下标不塌陷', () => {
    const event = createPerfLogEvent({
      kind: 'long-task',
      durationMs: 120,
      ctx: { frames: [1, undefined, () => 1, 4] },
    })
    expect(JSON.parse(serializePerfLogLine(event)).ctx).toEqual({ frames: [1, null, null, 4] })
  })

  it('NaN 与 Date 保留可读信息', () => {
    const event = createPerfLogEvent({
      kind: 'long-task',
      durationMs: 120,
      ctx: { lag: Number.NaN, startedAt: new Date(0) },
    })
    expect(JSON.parse(serializePerfLogLine(event)).ctx).toEqual({ lag: 'NaN', startedAt: localIsoText(0) })
  })
})

describe('会话行', () => {
  it('固定字段齐全，缺失项用空串 / 0 而不是 null', () => {
    const line = createPerfLogSessionLine({ startedAtMs: 1_700_000_001_123 })
    const parsed = JSON.parse(line)
    expect(Object.keys(parsed)).toEqual(SESSION_KEYS)
    expect(parsed.type).toBe('session')
    expect(parsed.schema).toBe(PERF_LOG_SCHEMA_VERSION)
    expect(parsed.at).toBe(localIsoText(1_700_000_001_123))
    expect(parsed.atMs).toBe(1_700_000_001_123)
    expect(parsed.appVersion).toBe('')
    expect(parsed.platform).toBe('')
    expect(parsed.devicePixelRatio).toBe(0)
    expect(parsed.hardwareConcurrency).toBe(0)
    expect(parsed.settings).toEqual(normalizePerfLogSettings(undefined))
    expect(parsed.thresholds).toEqual(STANDARD_THRESHOLDS)
    expect(line).not.toContain('null')
    expect(line).not.toContain('\n')
  })

  it('原样带上环境信息', () => {
    const parsed = JSON.parse(
      createPerfLogSessionLine({
        startedAtMs: 1_700_000_001_123,
        appVersion: '0.6.1',
        platform: 'win32',
        devicePixelRatio: 1.5,
        hardwareConcurrency: 8,
      }),
    )
    expect([parsed.appVersion, parsed.platform, parsed.devicePixelRatio, parsed.hardwareConcurrency]).toEqual([
      '0.6.1',
      'win32',
      1.5,
      8,
    ])
  })

  it('阈值跟着设置里的灵敏度档位走', () => {
    const sensitive = JSON.parse(createPerfLogSessionLine({ settings: normalizePerfLogSettings({ sensitivity: 'sensitive' }) }))
    expect(sensitive.thresholds).toEqual(SENSITIVE_THRESHOLDS)
    const relaxed = JSON.parse(
      createPerfLogSessionLine({ settings: { enabled: true, sensitivity: 'relaxed', maxTotalMb: 256, maxFiles: 120, maxAgeDays: 30 } }),
    )
    expect(relaxed.thresholds).toEqual(RELAXED_THRESHOLDS)
    expect(relaxed.settings.enabled).toBe(true)
  })

  it('显式阈值优先于档位推导', () => {
    const parsed = JSON.parse(
      createPerfLogSessionLine({ settings: normalizePerfLogSettings({ sensitivity: 'relaxed' }), thresholds: RELAXED_THRESHOLDS }),
    )
    expect(parsed.thresholds).toEqual(RELAXED_THRESHOLDS)
    const custom = JSON.parse(createPerfLogSessionLine({ thresholds: { ...STANDARD_THRESHOLDS, longTaskMs: 66 } }))
    expect(custom.thresholds.longTaskMs).toBe(66)
  })

  it('未给 startedAtMs 时取当前时间', () => {
    const before = Date.now()
    const parsed = JSON.parse(createPerfLogSessionLine({}))
    expect(parsed.atMs).toBeGreaterThanOrEqual(before)
    expect(parsed.atMs).toBeLessThanOrEqual(Date.now())
    expect(parsed.at).toBe(localIsoText(parsed.atMs))
  })
})

import { describe, expect, it } from 'vitest'

import { normalizePerfLogSettings, perfLogThresholdsOf, type PerfLogSettings } from '../../domain/perfLog'
import type { PerfLogBackendStatus, PerfLogClient, PerfLogLimits } from './perfLogClient'
import { createPerfLogRuntime, type PerfLogRuntimeOptions } from './perfLogRuntime'

type AppendCall = { lines: string[]; limits: PerfLogLimits }

type FakeClient = {
  client: PerfLogClient
  appends: AppendCall[]
  /** 所有投递过的行，按投递顺序摊平。 */
  lines: () => string[]
  setAppendFailing: (next: boolean) => void
}

const LIMITS: PerfLogLimits = { maxTotalMb: 256, maxFiles: 120, maxAgeDays: 30 }
const SETTINGS: PerfLogSettings = normalizePerfLogSettings({ enabled: true, sensitivity: 'standard' })

function createFakeClient(options: { statusRejectsWith?: unknown; backendStatus?: PerfLogBackendStatus } = {}): FakeClient {
  const appends: AppendCall[] = []
  let appendFailing = false

  const client: PerfLogClient = {
    append: async (lines, limits) => {
      // 先记账再决定成败：用例要能看见「被尝试投递过什么」。
      appends.push({ lines: [...lines], limits: { ...limits } })
      if (appendFailing) throw new Error('磁盘已满')
      return { written: lines.length, dropped: 0, file: 'perf-1.jsonl', bytes: lines.join('').length }
    },
    status: async () => {
      if (options.statusRejectsWith !== undefined) throw options.statusRejectsWith
      return (
        options.backendStatus ?? {
          dir: '/logs',
          files: 2,
          bytes: 4096,
          currentFile: 'perf-2.jsonl',
          lastError: '',
          lastErrorAt: 0,
        }
      )
    },
    clear: async () => ({ removed: 2, bytes: 4096 }),
  }

  return {
    client,
    appends,
    lines: () => appends.flatMap((call) => call.lines),
    setAppendFailing: (next: boolean) => {
      appendFailing = next
    },
  }
}

function createRuntime(client: PerfLogClient, overrides: Partial<PerfLogRuntimeOptions> = {}) {
  return createPerfLogRuntime({
    client,
    // 现场快照与本次用例无关：这里给一个空状态，会话字段自然是 null。
    readState: () => ({}),
    thresholds: perfLogThresholdsOf('standard'),
    limits: LIMITS,
    settings: SETTINGS,
    metadata: { appVersion: '0.0.0-test', platform: 'test', devicePixelRatio: 1, hardwareConcurrency: 4 },
    ...overrides,
  })
}

/** jsonl 的硬前提：一条一行、每行都是合法 JSON。 */
function expectSingleLineJson(lines: string[]): void {
  for (const line of lines) {
    expect(line.includes('\n')).toBe(false)
    expect(line.includes('\r')).toBe(false)
    expect(() => JSON.parse(line)).not.toThrow()
  }
}

/**
 * 面板错误文案里的时间：本地时区 `YYYY-MM-DD HH:mm`。
 * 期望值在测试里独立拼一遍：不 import 实现里的格式化函数，否则就是「用实现验证实现」。
 */
function localClockText(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

describe('perfLogRuntime 会话行', () => {
  it('start 只落一条会话行，重复 start 不会重复落', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    runtime.start()
    runtime.start()
    // flush 会顺手取消攒批定时器，用例结束后不留悬挂的 2s 定时器。
    await runtime.flush()
    runtime.stop()

    const lines = fake.lines()
    expect(lines.length).toBe(1)
    expectSingleLineJson(lines)

    const session = JSON.parse(lines[0])
    expect(session.type).toBe('session')
    expect(session.appVersion).toBe('0.0.0-test')
    expect(session.platform).toBe('test')
    // 会话行里的阈值就是本次采样用的阈值：两者必须同源。
    expect(session.thresholds).toEqual(perfLogThresholdsOf('standard'))
  })

  it('会话行如实写下用户设置，不写归一化默认值', async () => {
    const fake = createFakeClient()
    const settings: PerfLogSettings = normalizePerfLogSettings({ enabled: true, sensitivity: 'sensitive' })
    const runtime = createRuntime(fake.client, { settings, thresholds: perfLogThresholdsOf('sensitive') })

    runtime.start()
    await runtime.flush()
    runtime.stop()

    const session = JSON.parse(fake.lines()[0])
    expect(session.settings).toEqual(settings)
    expect(session.settings.enabled).toBe(true)
    expect(session.settings.sensitivity).toBe('sensitive')
  })
})

describe('perfLogRuntime 卡顿事件', () => {
  it('injectJank 走同一条装配通路，产出一条 jank 行', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    runtime.start()
    await runtime.flush()
    runtime.injectJank(300)
    await runtime.flush()

    const jank = JSON.parse(fake.lines()[1])
    expect(jank.type).toBe('jank')
    expect(jank.kind).toBe('frame-gap')
    expect(Math.abs(jank.durationMs - 300)).toBeLessThanOrEqual(1)
    // 注入必须能被识别出来，否则自测产生的卡顿会混进真实体感数据里。
    expect(jank.attribution.fn).toBe('injectJank')
    // 纯掉帧事件不写 longTasks：单行更紧凑，老日志解析也不受影响。
    expect('longTasks' in jank).toBe(false)
    expect(runtime.stats().emitted).toBe(1)

    runtime.stop()
  })

  it('非法时长按 0 处理且不抛', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    runtime.start()
    await runtime.flush()
    expect(() => runtime.injectJank(Number.NaN)).not.toThrow()
    expect(() => runtime.injectJank(-5)).not.toThrow()
    await runtime.flush()

    const lines = fake.lines().slice(1).map((line) => JSON.parse(line))
    expect(lines.map((event) => event.durationMs)).toEqual([0, 0])
    expectSingleLineJson(fake.lines())

    runtime.stop()
  })
})

describe('perfLogRuntime 投递失败', () => {
  it('append 失败只记账不抛，恢复后能重投成功', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    fake.setAppendFailing(true)
    runtime.start()
    await runtime.flush()

    expect(runtime.stats().failures).toBe(1)
    expect(runtime.stats().lastError).toContain('磁盘已满')
    // 失败的会话行被回灌，等下一次节拍重投，不丢。
    expect(runtime.stats().pending).toBe(1)

    fake.setAppendFailing(false)
    await runtime.flush()

    expect(runtime.stats().failures).toBe(1)
    expect(runtime.stats().flushed).toBe(1)
    expect(runtime.stats().pending).toBe(0)

    runtime.stop()
  })
})

describe('perfLogRuntime 状态查询', () => {
  it('后端读状态报错时转成 error 文本返回，不抛给调用方', async () => {
    const fake = createFakeClient({ statusRejectsWith: new Error('后端未就绪') })
    const runtime = createRuntime(fake.client)

    await expect(runtime.status()).resolves.toEqual({ records: 0, bytes: 0, files: 0, dir: '', error: '后端未就绪' })
  })

  it('正常状态下把后端事实与带时间的写盘错误一起报回', async () => {
    const failedAt = 1_700_000_000_000
    const fake = createFakeClient({
      backendStatus: {
        dir: '/logs/perf',
        files: 3,
        bytes: 900,
        currentFile: 'perf-3.jsonl',
        lastError: '目录不可写',
        lastErrorAt: failedAt,
      },
    })
    const runtime = createRuntime(fake.client)

    const status = await runtime.status()
    expect(status).toEqual({
      records: 0,
      bytes: 900,
      files: 3,
      dir: '/logs/perf',
      error: `${localClockText(failedAt)} 写盘失败：目录不可写`,
    })
    // 面板文案必须带可读的日期时间，否则用户分不清「刚崩的」和「三天前崩过一次」。
    expect(status.error).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} 写盘失败：/)
  })

  it('后端没有错误时 error 是空串，不显示任何残留文案', async () => {
    const fake = createFakeClient({ backendStatus: { dir: '/logs', files: 1, bytes: 10, currentFile: 'perf-1.jsonl', lastError: '', lastErrorAt: 0 } })
    const runtime = createRuntime(fake.client)

    expect((await runtime.status()).error).toBe('')
  })
})

describe('perfLogRuntime 清空', () => {
  it('clear 把本会话计数归零，且待投递的旧行不会被写回新文件', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    runtime.start()
    runtime.injectJank(100)
    fake.setAppendFailing(true)
    await runtime.flush()
    expect(runtime.stats().pending).toBe(2)

    await runtime.clear()
    expect(runtime.stats().emitted).toBe(0)
    // records 是面板看到的那个数字：它必须跟着本会话计数一起归零。
    expect((await runtime.status()).records).toBe(0)
    // 旧缓冲连同待投递的行一起销毁：刚被删掉的文件内容不该在下次 flush 时复活。
    expect(runtime.stats().pending).toBe(0)

    const callsBefore = fake.appends.length
    fake.setAppendFailing(false)
    await runtime.flush()
    expect(fake.appends.length).toBe(callsBefore)

    runtime.stop()
  })
})

describe('perfLogRuntime 停机', () => {
  it('stop 之后再 injectJank 不投递，isRunning 为 false', async () => {
    const fake = createFakeClient()
    const runtime = createRuntime(fake.client)

    runtime.start()
    await runtime.flush()
    runtime.stop()
    expect(runtime.isRunning()).toBe(false)
    await runtime.flush()

    const callsBefore = fake.appends.length
    runtime.injectJank(500)
    await runtime.flush()

    expect(fake.appends.length).toBe(callsBefore)
    expect(runtime.stats().emitted).toBe(0)
  })
})

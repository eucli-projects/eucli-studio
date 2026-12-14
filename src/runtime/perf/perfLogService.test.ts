import { describe, expect, it, vi } from 'vitest'
import { refreshScopes } from '../../domain/uiRefreshScope'
import type { PerfLogClient } from './perfLogClient'
import type { PerfLogRuntime, PerfLogRuntimeOptions, PerfLogRuntimeStatus } from './perfLogRuntime'
import { createPerfLogService } from './perfLogService'

const METADATA = {
  appVersion: '0.7.8',
  platform: 'Win32',
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
}

function createFakeController(initialPerfLog: Record<string, unknown> = {}) {
  const state: any = {
    loading: false,
    data: {
      settings: {
        perfLog: initialPerfLog,
      },
    },
  }
  const scopeListeners = new Map<string, Set<() => void>>()
  return {
    state,
    controller: {
      getState: () => state,
      subscribeScope: (scope: string, listener: () => void) => {
        let set = scopeListeners.get(scope)
        if (!set) {
          set = new Set()
          scopeListeners.set(scope, set)
        }
        set.add(listener)
        return () => {
          set?.delete(listener)
        }
      },
    },
    emitScope: (scope: string) => {
      for (const listener of Array.from(scopeListeners.get(scope) || [])) {
        listener()
      }
    },
  }
}

function createFakeClient(overrides: Partial<PerfLogClient> = {}): PerfLogClient {
  return {
    append: vi.fn(async () => ({ written: 1, dropped: 0, file: 'perf-1.jsonl', bytes: 100 })),
    status: vi.fn(async () => ({
      dir: 'C:/data/perf-logs',
      files: 2,
      bytes: 4096,
      currentFile: 'perf-1.jsonl',
      lastError: '',
      lastErrorAt: 0,
    })),
    clear: vi.fn(async () => ({ removed: 2, bytes: 4096 })),
    ...overrides,
  }
}

function createFakeRuntimeFactory() {
  const created: Array<{
    options: PerfLogRuntimeOptions
    runtime: PerfLogRuntime
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    clear: ReturnType<typeof vi.fn>
    status: ReturnType<typeof vi.fn>
  }> = []

  const factory = vi.fn((options: PerfLogRuntimeOptions): PerfLogRuntime => {
    const start = vi.fn()
    const stop = vi.fn()
    const clear = vi.fn(async () => undefined)
    const status = vi.fn(
      async (): Promise<PerfLogRuntimeStatus> => ({
        records: 5,
        bytes: 8192,
        files: 3,
        dir: 'C:/data/perf-logs',
        error: '',
      }),
    )
    const runtime: PerfLogRuntime = {
      start,
      stop,
      isRunning: () => true,
      flush: async () => undefined,
      stats: () => ({ emitted: 5, pending: 0, dropped: 0, flushed: 5, failures: 0, lastError: '' }),
      status,
      clear,
      injectJank: vi.fn(),
      context: () => ({
        visibility: 'visible',
        heapUsedMb: null,
        dpr: 1,
        hardwareConcurrency: 8,
        renders: {},
        switch: null,
        session: null,
      }),
    }
    created.push({ options, runtime, start, stop, clear, status })
    return runtime
  })

  return { factory, created }
}

describe('createPerfLogService', () => {
  it('默认关闭时不启动采样运行时，但仍能读取磁盘日志状态、打开目录与清空', async () => {
    const { controller } = createFakeController({ enabled: false })
    const client = createFakeClient()
    const openDir = vi.fn(async () => undefined)
    const { factory } = createFakeRuntimeFactory()
    const installDiagnostics = vi.fn(() => vi.fn())

    const service = createPerfLogService({
      controller,
      client,
      metadata: METADATA,
      openDir,
      createRuntime: factory,
      installDiagnostics,
    })

    expect(factory).not.toHaveBeenCalled()
    expect(service.getRuntime()).toBeNull()
    expect(service.getSnapshot().running).toBe(false)

    const status = await service.refreshStatus()
    expect(status).toEqual({
      records: 0,
      bytes: 4096,
      files: 2,
      dir: 'C:/data/perf-logs',
      error: '',
    })
    expect(service.getSnapshot().status).toEqual(status)

    await service.openDir()
    expect(openDir).toHaveBeenCalledTimes(1)

    await service.clear()
    expect(client.clear).toHaveBeenCalledTimes(1)
    expect(service.getSnapshot().clearing).toBe(false)

    service.dispose()
  })

  it('响应 settings 变更启停与重建运行时，并按先停后摘顺序卸载诊断入口', async () => {
    const { state, controller, emitScope } = createFakeController({ enabled: false })
    const client = createFakeClient()
    const { factory, created } = createFakeRuntimeFactory()
    const events: string[] = []
    const installDiagnostics = vi.fn(() => {
      const idx = created.length
      events.push(`install:${idx}`)
      return () => events.push(`uninstall:${idx}`)
    })

    const service = createPerfLogService({
      controller,
      client,
      metadata: METADATA,
      openDir: async () => undefined,
      createRuntime: (opts) => {
        const rt = factory(opts)
        const idx = created.length
        const origStop = rt.stop
        rt.stop = () => {
          events.push(`stop:${idx}`)
          origStop()
        }
        return rt
      },
      installDiagnostics,
    })

    // 1. 开启采样
    state.data.settings.perfLog = { enabled: true, sensitivity: 'standard', maxTotalMb: 256, maxFiles: 120, maxAgeDays: 30 }
    emitScope(refreshScopes.settings())
    expect(created).toHaveLength(1)
    expect(created[0].start).toHaveBeenCalledTimes(1)
    expect(service.getSnapshot().running).toBe(true)

    // 2. 相同配置重复通知不重建
    emitScope(refreshScopes.settings())
    expect(created).toHaveLength(1)

    // 3. 修改灵敏度：先停旧运行时、摘诊断，再建新运行时
    state.data.settings.perfLog = { enabled: true, sensitivity: 'sensitive', maxTotalMb: 256, maxFiles: 120, maxAgeDays: 30 }
    emitScope(refreshScopes.settings())
    expect(created).toHaveLength(2)
    expect(created[1].options.settings.sensitivity).toBe('sensitive')
    expect(events).toEqual(['install:1', 'stop:1', 'uninstall:1', 'install:2'])

    // 4. 关闭采样并释放服务
    state.data.settings.perfLog = { enabled: false, sensitivity: 'sensitive', maxTotalMb: 256, maxFiles: 120, maxAgeDays: 30 }
    emitScope(refreshScopes.settings())
    expect(service.getRuntime()).toBeNull()
    expect(service.getSnapshot().running).toBe(false)
    expect(events).toEqual(['install:1', 'stop:1', 'uninstall:1', 'install:2', 'stop:2', 'uninstall:2'])

    service.dispose()
  })

  it('首次 UI 订阅自动触发状态加载，打开目录或清空失败会把错误落到快照', async () => {
    const { controller } = createFakeController({ enabled: false })
    const client = createFakeClient({
      clear: vi.fn(async () => {
        throw new Error('磁盘只读')
      }),
    })
    const openDir = vi.fn(async () => {
      throw new Error('当前宿主不支持打开目录')
    })

    const service = createPerfLogService({
      controller,
      client,
      metadata: METADATA,
      openDir,
    })

    const listener = vi.fn()
    const unsubscribe = service.subscribe(listener)
    // 等待 subscribe 触发的首次异步状态读取完成
    await Promise.resolve()
    await Promise.resolve()
    expect(service.getSnapshot().status?.files).toBe(2)
    expect(listener).toHaveBeenCalled()

    await service.openDir()
    expect(service.getSnapshot().status?.error).toContain('当前宿主不支持打开目录')

    await service.clear()
    expect(service.getSnapshot().clearing).toBe(false)
    expect(service.getSnapshot().status?.error).toContain('磁盘只读')

    unsubscribe()
    service.dispose()
  })

  it('dispose 后停止活动运行时并忽略后续设置通知', () => {
    const { state, controller, emitScope } = createFakeController({ enabled: true })
    const client = createFakeClient()
    const { factory, created } = createFakeRuntimeFactory()
    const uninstall = vi.fn()

    const service = createPerfLogService({
      controller,
      client,
      metadata: METADATA,
      openDir: async () => undefined,
      createRuntime: factory,
      installDiagnostics: () => uninstall,
    })

    expect(created).toHaveLength(1)
    service.dispose()
    expect(created[0].stop).toHaveBeenCalledTimes(1)
    expect(uninstall).toHaveBeenCalledTimes(1)

    state.data.settings.perfLog = { enabled: true, sensitivity: 'relaxed' }
    emitScope(refreshScopes.settings())
    expect(created).toHaveLength(1)
  })
})

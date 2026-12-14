/**
 * 性能日志生命周期服务：连接 controller 设置域、采样运行时与设置页外部订阅。
 *
 * 为什么把它放在宿主运行时而不是 React hook（useEffect）：
 * - 采样生命周期归属应用运行时（冷壳层重渲染、设置页切页都不该打断或重建采样）；
 * - 零 useEffect：通过订阅 controller 的 settings / appData 地址驱动运行时启停与换代；
 * - 设置页通过 useSyncExternalStore 订阅本服务快照，并在关闭记录时也能查看现有日志占用、
 *   打开日志目录或清空磁盘上的历史日志。
 */

import {
  normalizePerfLogSettings,
  perfLogThresholdsOf,
  type PerfLogSettings,
} from '../../domain/perfLog'
import { refreshScopes } from '../../domain/uiRefreshScope'
import { installPerfLogDiagnostics } from '../../diagnostics/perfLog.diagnostics'
import type { PerfLogClient } from './perfLogClient'
import {
  createPerfLogRuntime,
  describePerfLogBackendError,
  type PerfLogRuntime,
  type PerfLogRuntimeOptions,
  type PerfLogRuntimeStatus,
} from './perfLogRuntime'

export type PerfLogServiceController = {
  getState: () => any
  subscribeScope: (scope: string, listener: () => void) => () => void
}

export type PerfLogServiceSnapshot = {
  status: PerfLogRuntimeStatus | null
  clearing: boolean
  running: boolean
}

export type PerfLogService = {
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => PerfLogServiceSnapshot
  refreshStatus: () => Promise<PerfLogRuntimeStatus>
  clear: () => Promise<void>
  openDir: () => Promise<void>
  getRuntime: () => PerfLogRuntime | null
  dispose: () => void
}

export type PerfLogServiceOptions = {
  controller: PerfLogServiceController
  client: PerfLogClient
  metadata: PerfLogRuntimeOptions['metadata']
  openDir: () => Promise<void>
  createRuntime?: (options: PerfLogRuntimeOptions) => PerfLogRuntime
  installDiagnostics?: (deps: { runtime: PerfLogRuntime }) => () => void
}

const ZERO_STATUS: PerfLogRuntimeStatus = { records: 0, bytes: 0, files: 0, dir: '', error: '' }

function toErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function runtimeKeyOf(settings: PerfLogSettings): string {
  if (!settings.enabled) return 'disabled'
  return `${settings.sensitivity}|${settings.maxTotalMb}|${settings.maxFiles}|${settings.maxAgeDays}`
}

export function createPerfLogService(options: PerfLogServiceOptions): PerfLogService {
  const {
    controller,
    client,
    metadata,
    openDir: openDirAction,
    createRuntime = createPerfLogRuntime,
    installDiagnostics = installPerfLogDiagnostics,
  } = options

  const listeners = new Set<() => void>()
  let disposed = false
  let activeRuntime: PerfLogRuntime | null = null
  let uninstallDiagnostics: (() => void) | null = null
  let currentKey = ''
  let statusLoadedOnce = false
  let statusSeq = 0
  let snapshot: PerfLogServiceSnapshot = {
    status: null,
    clearing: false,
    running: false,
  }

  function notifyListeners(): void {
    for (const listener of Array.from(listeners)) {
      listener()
    }
  }

  function updateSnapshot(patch: Partial<PerfLogServiceSnapshot>): void {
    const next: PerfLogServiceSnapshot = { ...snapshot, ...patch }
    if (
      next.status === snapshot.status &&
      next.clearing === snapshot.clearing &&
      next.running === snapshot.running
    ) {
      return
    }
    snapshot = next
    notifyListeners()
  }

  function reportError(error: unknown): void {
    if (disposed) return
    const prev = snapshot.status ?? ZERO_STATUS
    updateSnapshot({ status: { ...prev, error: toErrorText(error) } })
  }

  async function readStatusFromHost(runtime: PerfLogRuntime | null): Promise<PerfLogRuntimeStatus> {
    if (runtime) return runtime.status()
    try {
      const backend = await client.status()
      return {
        records: 0,
        bytes: backend.bytes,
        files: backend.files,
        dir: backend.dir,
        error: describePerfLogBackendError(backend.lastError, backend.lastErrorAt),
      }
    } catch (error) {
      return { ...ZERO_STATUS, error: toErrorText(error) }
    }
  }

  async function refreshStatus(): Promise<PerfLogRuntimeStatus> {
    if (disposed) return snapshot.status ?? ZERO_STATUS
    statusLoadedOnce = true
    const seq = ++statusSeq
    const next = await readStatusFromHost(activeRuntime)
    if (!disposed && seq === statusSeq) {
      updateSnapshot({ status: next })
    }
    return next
  }

  function teardownRuntime(): void {
    const prevRuntime = activeRuntime
    const prevUninstall = uninstallDiagnostics
    activeRuntime = null
    uninstallDiagnostics = null
    // 先停采样再摘诊断入口：反过来会有一小段时间入口指向已停止的运行时。
    prevRuntime?.stop()
    prevUninstall?.()
  }

  function syncFromController(): void {
    if (disposed) return
    const rawSettings = controller.getState()?.data?.settings?.perfLog
    const settings = normalizePerfLogSettings(rawSettings)
    const nextKey = runtimeKeyOf(settings)
    if (nextKey === currentKey) return
    currentKey = nextKey

    teardownRuntime()

    if (settings.enabled) {
      const runtime = createRuntime({
        client,
        metadata,
        readState: () => controller.getState(),
        thresholds: perfLogThresholdsOf(settings.sensitivity),
        limits: {
          maxTotalMb: settings.maxTotalMb,
          maxFiles: settings.maxFiles,
          maxAgeDays: settings.maxAgeDays,
        },
        settings,
      })
      activeRuntime = runtime
      runtime.start()
      uninstallDiagnostics = installDiagnostics({ runtime })
    }

    updateSnapshot({ running: !!activeRuntime })
    if (listeners.size > 0) {
      void refreshStatus()
    }
  }

  const unsubSettings = controller.subscribeScope(refreshScopes.settings(), syncFromController)
  const unsubAppData = controller.subscribeScope(refreshScopes.appData(), syncFromController)
  // 构造完成后立刻对齐一次：用户上次退出前已开启观测时，启动即刻生效。
  syncFromController()

  function subscribe(listener: () => void): () => void {
    if (disposed) return () => {}
    listeners.add(listener)
    if (!statusLoadedOnce) {
      void refreshStatus()
    }
    return () => {
      listeners.delete(listener)
    }
  }

  function getSnapshot(): PerfLogServiceSnapshot {
    return snapshot
  }

  async function clear(): Promise<void> {
    if (disposed || snapshot.clearing) return
    updateSnapshot({ clearing: true })
    try {
      if (activeRuntime) {
        await activeRuntime.clear()
      } else {
        await client.clear()
      }
      await refreshStatus()
    } catch (error) {
      reportError(error)
    } finally {
      if (!disposed) {
        updateSnapshot({ clearing: false })
      }
    }
  }

  async function openDir(): Promise<void> {
    if (disposed) return
    try {
      await openDirAction()
    } catch (error) {
      reportError(error)
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    unsubSettings()
    unsubAppData()
    teardownRuntime()
    listeners.clear()
  }

  return {
    subscribe,
    getSnapshot,
    refreshStatus,
    clear,
    openDir,
    getRuntime: () => activeRuntime,
    dispose,
  }
}

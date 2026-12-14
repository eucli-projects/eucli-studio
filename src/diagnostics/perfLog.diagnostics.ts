/**
 * 性能日志的开发期诊断入口：挂到 window.__eucliStudioDiagnostics.perfLog。
 *
 * 为什么只有这一层碰 window：运行时本身是纯装配，不认识宿主全局；
 * 控制台入口是「人临时调试用的东西」，集中在一个文件里，运行时与面板都不用为它让路。
 */

import type { PerfLogRuntime, PerfLogRuntimeStats, PerfLogRuntimeStatus } from '../runtime/perf/perfLogRuntime'
import { EUCLI_STUDIO_DIAGNOSTICS_KEY } from '../runtime/eucliStudioGlobals'

export type PerfLogDiagnostics = {
  stats: () => PerfLogRuntimeStats
  status: () => Promise<PerfLogRuntimeStatus>
  clear: () => Promise<void>
  flush: () => Promise<void>
  injectJank: (durationMs: number) => void
  context: () => ReturnType<PerfLogRuntime['context']>
  help: () => string[]
}

const HELP_LINES = [
  'perfLog.stats()           当前会话计数：emitted / pending / dropped / flushed / failures / lastError',
  'perfLog.status()          读后端落盘状态（目录 / 文件数 / 字节 / 最近错误），失败也返回 error 文本',
  'perfLog.clear()           删除全部性能日志并把本会话计数归零',
  'perfLog.flush()           立即把待投递的行写盘（不等攒批节拍）',
  'perfLog.injectJank(300)   注入一次 300ms 的假卡顿，走与真实卡顿完全相同的装配通路',
  'perfLog.context()         看一眼「现在这条事件会带上什么现场」：可见性 / 堆 / dpr / 渲染计数 / 会话',
  'perfLog.help()            重新打印这份说明',
]

/**
 * 安装入口。调用方负责只在用户开启观测时调用：
 * 诊断对象本身不启动采样，start / stop 由运行时自己管。
 *
 * 现场快照只认运行时自己那一个 context 实例（runtime.context()）：
 * 在这里另建一份等价实例，读到的就不是「本次采样真实会用的现场」。
 *
 * 返回卸载函数：设置变化会重建运行时，旧运行时必须从全局入口退场，
 * 否则控制台里留下的是一个已经停止采样的对象，它的计数与现场永远不会再变。
 */
export function installPerfLogDiagnostics(deps: { runtime: PerfLogRuntime }): () => void {
  const diagnostics: PerfLogDiagnostics = {
    stats: () => deps.runtime.stats(),
    status: () => deps.runtime.status(),
    clear: () => deps.runtime.clear(),
    flush: () => deps.runtime.flush(),
    injectJank: (durationMs: number) => deps.runtime.injectJank(durationMs),
    context: () => deps.runtime.context(),
    // 返回副本：控制台里拿到的是快照，不会被后续改动影响。
    help: () => [...HELP_LINES],
  }
  const root = ((window as any)[EUCLI_STUDIO_DIAGNOSTICS_KEY] ||= {}) as Record<string, any>
  root.perfLog = diagnostics
  return () => {
    // 只摘自己装的那一份：期间若已被新运行时覆盖，删除会把别人的入口一起干掉。
    if (root.perfLog === diagnostics) delete root.perfLog
  }
}

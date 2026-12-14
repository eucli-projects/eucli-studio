import { normalizePerfLogSettings, type PerfLogSettings } from '../../domain/perfLog'
import { refreshScopes } from '../../domain/uiRefreshScope'
import type { AiChatShowToast } from '../../gateway/capabilities'

/** 容量上限的增量补丁：面板一次只提交被改动的那一个字段。 */
export type PerfLogLimitsPatch = { maxTotalMb?: number; maxFiles?: number; maxAgeDays?: number }

/**
 * 性能日志设置的唯一写入口。
 *
 * 三个动作共用一条通路：读当前设置 → 领域归一化 → 写回 → 落盘 → 通知 settings 地址。
 * 动作层不自带默认值与范围规则：归一化只在 domain/perfLog 里有一份，
 * 否则「面板显示的值」与「落盘的值」会各自漂移。
 */
export function createPerfLogActions(deps: {
  state: any
  emitScope: (scope: string) => void
  saveMeta: () => Promise<any>
  showToast?: AiChatShowToast
}) {
  const { state, emitScope, saveMeta, showToast } = deps

  function writePerfLogSettings(patch: Partial<PerfLogSettings>): void {
    // 数据尚未加载时没有「用户设置」可写：这是调用前置条件，不是兜底吞错。
    if (!state.data) return
    if (!state.data.settings || typeof state.data.settings !== 'object') state.data.settings = {} as any
    const current = normalizePerfLogSettings((state.data.settings as any).perfLog)
    ;(state.data.settings as any).perfLog = normalizePerfLogSettings({ ...current, ...patch })
    // 保存失败必须可见：面板显示的是内存值，静默失败会让用户以为设置已经生效。
    void saveMeta().catch((error: any) => {
      showToast?.(String(error?.message || error || '保存性能日志设置失败'), { kind: 'error' })
    })
    emitScope(refreshScopes.settings())
  }

  return {
    setPerfLogEnabled: (enabled: any) => writePerfLogSettings({ enabled }),
    setPerfLogSensitivity: (value: any) => writePerfLogSettings({ sensitivity: value }),
    setPerfLogLimits: (patch: PerfLogLimitsPatch) => writePerfLogSettings(patch),
  }
}

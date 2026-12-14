import * as React from 'react'
import { Stack, Typography } from '@mui/material'
import {
  PERF_LOG_SENSITIVITY_LABELS,
  PERF_LOG_SENSITIVITY_VALUES,
  normalizePerfLogSettings,
} from '../../domain/perfLog'
import type { PerfLogRuntimeStatus } from '../../runtime/perf/perfLogRuntime'
import type { PerfLogService, PerfLogServiceSnapshot } from '../../runtime/perf/perfLogService'
import { PerfLogSettingsPanel, type PerfLogPanelPreset } from './PerfLogSettingsPanel'

// 档位取值与中文标签都来自 domain/perfLog：UI 只做映射，绝不另立一份取值表。
const PRESETS: readonly PerfLogPanelPreset[] = PERF_LOG_SENSITIVITY_VALUES.map((value) => ({
  value,
  label: PERF_LOG_SENSITIVITY_LABELS[value],
}))

/**
 * 运行时未接入（浏览器 / 测试宿主，或宿主还没起来）时的状态。
 * 用零值而不是 null：面板的三项数字照常可读，同时由容器显式说明「运行时未接入」，
 * 而不是停在一个永远读不完的「读取中…」。
 */
const STATUS_WITHOUT_RUNTIME: PerfLogRuntimeStatus = { records: 0, bytes: 0, files: 0, dir: '', error: '' }

const OFFLINE_SNAPSHOT: PerfLogServiceSnapshot = {
  status: STATUS_WITHOUT_RUNTIME,
  clearing: false,
  running: false,
}

const NOOP_SUBSCRIBE = () => () => {}
const GET_OFFLINE_SNAPSHOT = () => OFFLINE_SNAPSHOT

/**
 * 性能日志设置页的容器：把 controller 设置事实与外部性能日志服务快照翻译成面板 props。
 * 通过 useSyncExternalStore 订阅外部服务，不使用 useEffect，也不直接接触 Tauri 适配层。
 */
export function PerfLogSettingsSection(props: { controller: any; service?: PerfLogService | null }) {
  const { controller, service } = props
  const state = controller.getState()
  // 设置不依赖运行时：宿主没接入时用户仍能先把档位与配额配好。
  const settings = normalizePerfLogSettings(state?.data?.settings?.perfLog)

  const snapshot = React.useSyncExternalStore(
    service ? service.subscribe : NOOP_SUBSCRIBE,
    service ? service.getSnapshot : GET_OFFLINE_SNAPSHOT,
    service ? service.getSnapshot : GET_OFFLINE_SNAPSHOT,
  )

  return (
    <Stack spacing={1}>
      {service ? null : (
        <Typography variant="caption" color="text.secondary">
          运行时未接入（当前宿主没有本机后台）：设置仍可编辑并保存，状态读取与清空需要本机后台。
        </Typography>
      )}
      <PerfLogSettingsPanel
        loading={!!state?.loading}
        settings={settings}
        presets={PRESETS}
        status={snapshot.status}
        clearing={snapshot.clearing}
        actionsDisabled={!service}
        // 设置类动作统一走 controller：写回落盘与刷新地址都由动作层负责。
        onToggle={(enabled) => controller.actions.setPerfLogEnabled(enabled)}
        onSensitivity={(value) => controller.actions.setPerfLogSensitivity(value)}
        onLimitsCommit={(patch) => controller.actions.setPerfLogLimits(patch)}
        onRefreshStatus={service ? () => void service.refreshStatus() : undefined}
        onOpenDir={() => void service?.openDir()}
        onClear={() => void service?.clear()}
      />
    </Stack>
  )
}

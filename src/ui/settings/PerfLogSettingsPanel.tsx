import * as React from 'react'
import {
  Box,
  Button,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import { DependableDialog } from '../components/DependableOverlay'
import { SettingsHeading, SettingsPill, SettingsSection, SettingsSurface } from './SettingsSurfaces'

// 本面板是纯展示层：设置、状态、动作全部走 props。
// 这样它既可以被设置页复用，也能在测试里脱离 controller 单独渲染。

export type PerfLogPanelSettings = {
  enabled: boolean
  sensitivity: string
  maxTotalMb: number
  maxFiles: number
  maxAgeDays: number
}

export type PerfLogPanelStatus = {
  records: number
  bytes: number
  files: number
  dir: string
  error: string
} | null

export type PerfLogPanelPreset = { value: string; label: string }

export type PerfLogSettingsPanelProps = {
  loading: boolean
  settings: PerfLogPanelSettings
  presets: readonly PerfLogPanelPreset[]
  status: PerfLogPanelStatus
  clearing: boolean
  /**
   * 宿主没有接入运行时（浏览器 / 测试宿主，或宿主还没起来）时为 true：
   * 设置本身与运行时无关、照常可编辑，但「清空日志」「打开文件夹」这两个动作没有落点，
   * 必须显式禁用 —— 让按钮可点却什么都不发生，等于把失败藏起来。
   */
  actionsDisabled?: boolean
  onToggle: (enabled: boolean) => void
  onSensitivity: (value: string) => void
  onLimitsCommit: (patch: { maxTotalMb?: number; maxFiles?: number; maxAgeDays?: number }) => void
  onOpenDir: () => void
  onClear: () => void
  onRefreshStatus?: () => void
}

// 用量按 MB 显示并保留一位小数：性能日志的量级下更细的精度读者用不上，位数越多越难读。
function formatMegabytes(bytes: number) {
  const value = Number(bytes)
  const mb = Number.isFinite(value) && value > 0 ? value / (1024 * 1024) : 0
  return `${mb.toFixed(1)} MB`
}

// 限额输入是「先输入、再提交」两段式：敲字时只改草稿，失焦或回车才提交，
// 避免每敲一个字符就往设置里写一次；未编辑时直接展示外部生效值，无需额外同步副作用。
function useLimitDraft(value: number, onCommit: (next: number) => void) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const text = draft ?? String(value)

  const commit = () => {
    if (draft === null) return
    const next = Number(draft)
    setDraft(null)
    // 空串、非数字、0 与负数都不是合法上限：不提交，直接把显示恢复成生效值。
    if (!Number.isInteger(next) || next <= 0) return
    if (next !== value) onCommit(next)
  }

  return { text, setText: (next: string) => setDraft(next), commit }
}

// 一条限额：左侧标签、中间数字框、右侧单位。三条限额结构一致，所以抽成一个字段组件，
// 各自持有自己的草稿，互不干扰。
function LimitField(props: {
  label: string
  unit: string
  value: number
  disabled: boolean
  onCommit: (next: number) => void
}) {
  const { label, unit, value, disabled, onCommit } = props
  const draft = useLimitDraft(value, onCommit)

  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <Typography variant="caption" color="text.secondary" sx={{ minWidth: 64 }}>
        {label}
      </Typography>
      <TextField
        size="small"
        type="number"
        value={draft.text}
        onChange={(event) => draft.setText(event.target.value)}
        onBlur={draft.commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') draft.commit()
        }}
        // 标签在左侧排版，输入框内不再重复一遍标签；aria-label 保证无视觉标签时仍可被读出与定位。
        slotProps={{ htmlInput: { min: 1, step: 1, 'aria-label': label } }}
        disabled={disabled}
        sx={{ width: 96, '& input': { textAlign: 'right' } }}
      />
      <Typography variant="caption" color="text.secondary">
        {unit}
      </Typography>
    </Stack>
  )
}

// 状态区的一项数字：上小字标题，下加粗数值，横向并排不抢主线信息。
function StatusMetric(props: { label: string; text: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {props.label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 900 }}>
        {props.text}
      </Typography>
    </Box>
  )
}

export function PerfLogSettingsPanel(props: PerfLogSettingsPanelProps) {
  const {
    loading,
    settings,
    presets,
    status,
    clearing,
    actionsDisabled,
    onToggle,
    onSensitivity,
    onLimitsCommit,
    onOpenDir,
    onClear,
    onRefreshStatus,
  } = props
  const actionsBlocked = loading || !!actionsDisabled
  // 清空日志是不可恢复的破坏性动作：先收一个明确确认，避免误点直接删文件。
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const error = String(status?.error || '').trim()

  return (
    <SettingsSurface>
      <Stack spacing={1.5}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="flex-start">
            <SettingsHeading title="性能日志" />
            <SettingsPill tone={settings.enabled ? 'selected' : 'muted'}>
              {settings.enabled ? '记录中' : '已停止'}
            </SettingsPill>
          </Stack>
          {/* 这句是用户决定开不开的依据，所以独立成行让它能换行，不和标题挤在同一行被截断。 */}
          <Typography variant="caption" color="text.secondary">
            只在检测到卡顿时写一条，平时不产生日志；开启后会占用极小的常驻开销。
          </Typography>
        </Box>

        <SettingsSection>
          <Stack spacing={1.25}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 900 }}>
                  记录性能日志
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  关闭时记录器完全不运行；开启后只在卡顿发生时落一条。
                </Typography>
              </Box>
              <Switch
                size="small"
                checked={settings.enabled}
                onChange={(event) => onToggle(!!event.target.checked)}
                disabled={loading}
              />
            </Stack>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              alignItems={{ xs: 'stretch', sm: 'center' }}
            >
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 900 }}>
                  触发灵敏度
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  档位越高越敏感，轻微卡顿也会记一条。
                </Typography>
              </Box>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={settings.sensitivity}
                onChange={(_event, value) => {
                  // exclusive 模式下点已选中的档位会回传 null，那不是一次改档，忽略。
                  if (value) onSensitivity(String(value))
                }}
                disabled={loading}
              >
                {presets.map((preset) => (
                  <ToggleButton key={preset.value} value={preset.value}>
                    {preset.label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Stack>
          </Stack>
        </SettingsSection>

        <SettingsSection>
          <Stack spacing={1.25}>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 900 }}>
                容量上限
              </Typography>
              <Typography variant="caption" color="text.secondary">
                分别限制总量、文件数与保留天数；超过上限时最旧的日志先被清掉。
              </Typography>
            </Box>
            <LimitField
              label="总量"
              unit="MB"
              value={settings.maxTotalMb}
              disabled={loading}
              onCommit={(maxTotalMb) => onLimitsCommit({ maxTotalMb })}
            />
            <LimitField
              label="文件数"
              unit="个"
              value={settings.maxFiles}
              disabled={loading}
              onCommit={(maxFiles) => onLimitsCommit({ maxFiles })}
            />
            <LimitField
              label="保留天数"
              unit="天"
              value={settings.maxAgeDays}
              disabled={loading}
              onCommit={(maxAgeDays) => onLimitsCommit({ maxAgeDays })}
            />
          </Stack>
        </SettingsSection>

        <SettingsSection tone="muted">
          {status ? (
            <Stack spacing={1}>
              <Stack direction="row" spacing={2.5} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
                {/* records 是本次采样会话的条数（后端没有历史总量字段），标签必须说清口径。 */}
                <StatusMetric label="本次会话已记录" text={`${status.records} 条`} />
                <StatusMetric label="占用" text={formatMegabytes(status.bytes)} />
                <StatusMetric label="文件" text={`${status.files} 个`} />
              </Stack>
              {/* 目录要能被选中复制：排查问题时要把它贴到文件管理器或命令行里。 */}
              <TextField
                size="small"
                label="日志目录"
                value={status.dir}
                fullWidth
                slotProps={{ input: { readOnly: true, sx: { fontFamily: 'monospace', fontSize: 13 } } }}
              />
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">
              读取中…
            </Typography>
          )}
        </SettingsSection>

        {error ? (
          <SettingsSection tone="danger">
            <Typography variant="body2" color="error" sx={{ fontWeight: 800 }}>
              最近一次写盘错误：{error}
            </Typography>
          </SettingsSection>
        ) : null}

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
          {onRefreshStatus ? (
            <Button variant="text" onClick={onRefreshStatus} disabled={actionsBlocked}>
              刷新状态
            </Button>
          ) : null}
          <Button variant="text" onClick={onOpenDir} disabled={actionsBlocked}>
            打开文件夹
          </Button>
          <Button
            variant="text"
            color="error"
            onClick={() => setConfirmOpen(true)}
            disabled={actionsBlocked || clearing}
          >
            {clearing ? '清理中…' : '清空日志'}
          </Button>
        </Stack>
      </Stack>

      <DependableDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>清空性能日志</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            删除后不可恢复，并且只删除性能日志，不动会话、角色等其它数据。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>取消</Button>
          <Button
            variant="contained"
            color="error"
            disableElevation
            onClick={() => {
              setConfirmOpen(false)
              onClear()
            }}
          >
            确认清空
          </Button>
        </DialogActions>
      </DependableDialog>
    </SettingsSurface>
  )
}

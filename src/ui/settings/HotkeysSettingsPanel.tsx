import * as React from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import KeyboardOutlinedIcon from '@mui/icons-material/KeyboardOutlined'
import {
  HOTKEY_ACTION_DEFINITIONS,
  HOTKEY_GROUP_LABELS,
  HOTKEY_GROUP_ORDER,
  hasMainHotkeyModifier,
  hotkeyActionDefinition,
  hotkeyFromKeyEvent,
  resolveHotkeyBindings,
  type HotkeyActionDefinition,
  type HotkeyActionId,
} from '../../domain/hotkeys'
import type { AiChatToastOptions } from '../../gateway/capabilities'
import { useEvent } from '../hooks/useEvent'
import { SettingsHeading, SettingsPill, SettingsSection, SettingsSurface } from './SettingsSurfaces'

type HotkeysSettingsPanelProps = {
  controller: any
  loading: boolean
  data: any
  /** 仅当设置页打开且停留在「快捷键」分类时允许处于录制态。 */
  active?: boolean
}

function HotkeyBindingRow(props: {
  definition: HotkeyActionDefinition
  hotkey: string
  recording: boolean
  feedback: string
  disabled: boolean
  onToggleRecord: () => void
  onClear: () => void
}) {
  const { definition, hotkey, recording, feedback, disabled, onToggleRecord, onClear } = props
  return (
    <Box
      data-hotkey-action={definition.id}
      sx={{
        p: 1.25,
        borderRadius: 2,
        bgcolor: recording ? 'var(--studio-primary-soft)' : 'var(--studio-paper-muted)',
        boxShadow: recording ? 'var(--studio-focus)' : 'none',
        transition: 'background-color .16s ease, box-shadow .16s ease',
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.25}
        alignItems={{ xs: 'stretch', sm: 'center' }}
      >
        <SettingsHeading
          title={definition.label}
          description={definition.description}
        />

        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexShrink: 0 }}>
          <SettingsPill
            tone={recording ? 'selected' : hotkey ? 'info' : 'muted'}
            sx={{
              minWidth: 108,
              justifyContent: 'center',
              px: 1.25,
              minHeight: 30,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
              letterSpacing: '0.02em',
            }}
          >
            {recording ? '按下组合键…' : hotkey || '未设置'}
          </SettingsPill>

          <Button
            size="small"
            variant={recording ? 'contained' : 'text'}
            color={recording ? 'primary' : 'inherit'}
            aria-label={recording ? `取消录制${definition.label}` : `录制${definition.label}快捷键`}
            onClick={onToggleRecord}
            disabled={disabled}
            sx={{ borderRadius: 999, px: 1.5, minWidth: 64, fontWeight: 800 }}
          >
            {recording ? '取消' : '录制'}
          </Button>

          <Button
            size="small"
            variant="text"
            color="inherit"
            aria-label={`清除${definition.label}快捷键`}
            onClick={onClear}
            disabled={disabled || !hotkey}
            sx={{ borderRadius: 999, px: 1.25, minWidth: 52, fontWeight: 700 }}
          >
            清除
          </Button>
        </Stack>
      </Stack>

      {recording ? (
        <Typography variant="caption" color="primary.main" sx={{ display: 'block', mt: 0.75, fontWeight: 700 }}>
          正在录制：请按下 Ctrl / Alt / Meta + 任意键完成绑定，按 Esc 取消。
        </Typography>
      ) : null}

      {feedback ? (
        <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.5, fontWeight: 700 }}>
          {feedback}
        </Typography>
      ) : null}
    </Box>
  )
}

export function HotkeysSettingsPanel(props: HotkeysSettingsPanelProps) {
  const { controller, loading, data, active = true } = props
  const bindings = resolveHotkeyBindings(data?.settings)

  const [recordingActionId, setRecordingActionId] = React.useState<HotkeyActionId | null>(null)
  const [feedbackByAction, setFeedbackByAction] = React.useState<{ actionId: HotkeyActionId | null; text: string }>({
    actionId: null,
    text: '',
  })
  const cleanupRef = React.useRef<(() => void) | null>(null)
  const activeRef = React.useRef(active)
  activeRef.current = active

  const toast = useEvent((message: string, options?: AiChatToastOptions) => {
    controller?.capabilities?.ui?.showToast?.(message, options)
  })

  const stopRecording = useEvent(() => {
    const cleanup = cleanupRef.current
    cleanupRef.current = null
    cleanup?.()
    setRecordingActionId(null)
  })

  // 切离快捷键分类或离开设置页、组件卸载时立即摘除全局按键捕获，避免静默劫持按键。
  React.useLayoutEffect(() => {
    if (!active) stopRecording()
  }, [active, stopRecording])

  React.useLayoutEffect(() => () => stopRecording(), [stopRecording])

  const toggleRecord = useEvent((actionId: HotkeyActionId) => {
    if (recordingActionId === actionId) {
      stopRecording()
      setFeedbackByAction({ actionId: null, text: '' })
      return
    }

    stopRecording()
    setFeedbackByAction({ actionId: null, text: '' })
    setRecordingActionId(actionId)

    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current) {
        stopRecording()
        return
      }
      if (e.defaultPrevented || (e as any).isComposing) return

      if (String(e.key || '') === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        stopRecording()
        setFeedbackByAction({ actionId: null, text: '' })
        toast('已取消录制', { kind: 'success' })
        return
      }

      const hk = hotkeyFromKeyEvent(e)
      if (!hk) return

      if (!hasMainHotkeyModifier(e)) {
        e.preventDefault()
        e.stopPropagation()
        const msg = '请使用 Ctrl / Alt / Meta + 任意键'
        setFeedbackByAction({ actionId, text: msg })
        toast(msg, { kind: 'error' })
        return
      }

      e.preventDefault()
      e.stopPropagation()

      const result = controller?.actions?.setHotkeyBinding?.(actionId, hk)
      if (result && result.ok === false && result.conflictActionId) {
        const conflictLabel = hotkeyActionDefinition(result.conflictActionId).label
        setFeedbackByAction({
          actionId,
          text: `快捷键 ${result.hotkey} 已被「${conflictLabel}」占用，请换一个组合键`,
        })
        return
      }

      stopRecording()
      setFeedbackByAction({ actionId: null, text: '' })
      toast(`快捷键已设置：${result?.hotkey || hk}`, { kind: 'success' })
    }

    window.addEventListener('keydown', onKeyDown, true)
    cleanupRef.current = () => window.removeEventListener('keydown', onKeyDown, true)
  })

  const clearBinding = useEvent((actionId: HotkeyActionId) => {
    if (recordingActionId === actionId) stopRecording()
    setFeedbackByAction({ actionId: null, text: '' })
    controller?.actions?.setHotkeyBinding?.(actionId, '')
  })

  return (
    <SettingsSurface>
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} alignItems="center">
          <KeyboardOutlinedIcon fontSize="small" sx={{ color: 'primary.main' }} />
          <Typography sx={{ fontWeight: 900 }}>快捷键</Typography>
        </Stack>

        <Typography variant="caption" color="text.secondary">
          默认留空，按需录制。建议使用 Ctrl / Alt / Meta 搭配字母或数字键；同一组合键不会重复分配给多个动作。
        </Typography>

        {HOTKEY_GROUP_ORDER.map((group) => {
          const items = HOTKEY_ACTION_DEFINITIONS.filter((def) => def.group === group)
          if (!items.length) return null
          return (
            <SettingsSection key={group}>
              <Stack spacing={1}>
                <Typography variant="body2" sx={{ fontWeight: 900 }}>
                  {HOTKEY_GROUP_LABELS[group]}
                </Typography>

                <Stack spacing={0.85}>
                  {items.map((def) => (
                    <HotkeyBindingRow
                      key={def.id}
                      definition={def}
                      hotkey={bindings[def.id]}
                      recording={active && recordingActionId === def.id}
                      feedback={feedbackByAction.actionId === def.id ? feedbackByAction.text : ''}
                      disabled={loading}
                      onToggleRecord={() => toggleRecord(def.id)}
                      onClear={() => clearBinding(def.id)}
                    />
                  ))}
                </Stack>
              </Stack>
            </SettingsSection>
          )
        })}
      </Stack>
    </SettingsSurface>
  )
}

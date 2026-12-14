import * as React from 'react'
import { Box, Button, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import SaveIcon from '@mui/icons-material/Save'
import BoltIcon from '@mui/icons-material/Bolt'
import { TOOL_PARALLEL_LIMIT_DEFAULTS } from '../../controller/toolParallelLimitConfig'
import { isToolParallelLimitConfigDirty } from '../../domain/settingsDirty'
import { useEvent } from '../hooks/useEvent'
import { colorMixVar } from '../colorThemeStyles'
import { SettingsHeading, SettingsPill, SettingsSaveBadge, SettingsSection, SettingsSurface } from './SettingsSurfaces'

// SessionToolParallelLimitSection 是「会话设置 - 工具并行调用上限」分区：
// 配置事实与并发控制全在内核，这里只做无副作用的草稿展示、编辑与提交。
export function SessionToolParallelLimitSection(props: {
  controller: any
  loading: boolean
  toolParallelLimitConfig: any
}) {
  const { controller, loading, toolParallelLimitConfig } = props
  const box = toolParallelLimitConfig && typeof toolParallelLimitConfig === 'object' ? toolParallelLimitConfig : {}
  const draft = box.draft && typeof box.draft === 'object' ? box.draft : {}
  const value = box.value && typeof box.value === 'object' ? box.value : {}
  const busy = loading || !!box.loading || !!box.saving
  const dirty = isToolParallelLimitConfigDirty(box)

  const refresh = useEvent(() => controller.actions.refreshToolParallelLimitConfig?.(true))
  const save = useEvent(() => controller.actions.saveToolParallelLimitConfig?.())
  const reset = useEvent(() => controller.actions.resetToolParallelLimitConfigDraftToDefaults?.())
  const setDraft = useEvent((next: string) =>
    controller.actions.setToolParallelLimitConfigDraft?.('maxParallelTools', next),
  )

  const savedText = limitText(value.maxParallelTools)

  return (
    <SettingsSurface>
      <Stack spacing={1.5}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
            <Box
              sx={{
                width: 42,
                height: 42,
                borderRadius: 2,
                bgcolor: colorMixVar('--studio-primary', 10),
                color: 'primary.main',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <BoltIcon fontSize="small" />
            </Box>
            <SettingsHeading
              title="工具并行调用上限"
              description="控制单批工具调用时最多同时运行的工具数量；超出的调用自动排队等待空位，改完后立即对下一批生效。"
              descriptionVariant="body2"
            />
          </Stack>

          <Stack direction="row" spacing={1} justifyContent="flex-end">
            <Button startIcon={<RefreshIcon />} variant="text" onClick={refresh} disabled={busy}>
              {box.loading ? '刷新中…' : '刷新'}
            </Button>
            <Button startIcon={<RestartAltIcon />} variant="text" color="inherit" onClick={reset} disabled={busy}>
              默认值
            </Button>
            <SettingsSaveBadge dirty={dirty}>
              <Button startIcon={<SaveIcon />} variant="contained" onClick={save} disabled={busy}>
                {box.saving ? '保存中…' : '保存'}
              </Button>
            </SettingsSaveBadge>
          </Stack>
        </Stack>

        <SettingsSection>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                <Typography sx={{ fontWeight: 900 }}>同时运行上限</Typography>
                <SettingsPill>默认 {TOOL_PARALLEL_LIMIT_DEFAULTS.defaultLimit} 个</SettingsPill>
                {savedText ? <SettingsPill tone="info">已保存 {savedText}</SettingsPill> : null}
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                同一批里的工具按此上限并发执行；正在执行中的批次不受影响，排队等待时长不计入“同步工具自动转异步”计时。
              </Typography>
              <Typography variant="caption" color="text.secondary">
                范围：≥ {TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit} 的整数（最大不设上限）。
              </Typography>
            </Box>
            <TextField
              size="small"
              type="number"
              value={String(draft.maxParallelTools ?? '')}
              onChange={(event) => setDraft(event.target.value)}
              inputProps={{
                min: TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit,
                step: 1,
                'aria-label': '同时运行上限（个）',
              }}
              InputProps={{ endAdornment: <InputAdornment position="end">个</InputAdornment> }}
              disabled={busy}
              sx={{ width: { xs: '100%', sm: 180 } }}
            />
          </Stack>
        </SettingsSection>

        {box.error ? <Typography variant="body2" color="error">{String(box.error || '')}</Typography> : null}
        {box.saveError ? <Typography variant="body2" color="error">{String(box.saveError || '')}</Typography> : null}
      </Stack>
    </SettingsSurface>
  )
}

function limitText(value: unknown) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit) return ''
  return `${n} 个`
}

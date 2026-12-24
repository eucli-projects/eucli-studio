import * as React from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material'
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined'
import { DependableDialog } from '../components/DependableOverlay'
import { capabilityAccessLabel, capabilityDeliveryLabel } from '../../domain/toolCapability'
import type { ArtifactReleaseCandidate } from '../../domain/release'
import { SettingsListItem, SettingsPill } from './SettingsSurfaces'

type ToolInstallConfirmDialogProps = {
  open: boolean
  action: 'install' | 'update'
  candidate: ArtifactReleaseCandidate | null
  onCancel: () => void
  onConfirm: () => void
}

// ToolInstallConfirmDialog 在商店发起 AI 工具下载前由视窗主动展示能力清单二次确认；
// Box 只被动提供商店候选与能力事实，不感知此弹窗。
export function ToolInstallConfirmDialog(props: ToolInstallConfirmDialogProps) {
  const { open, action, candidate, onCancel, onConfirm } = props
  if (!open || !candidate) return null
  const toolId = String(candidate.artifact?.id || '').trim()
  const version = String(candidate.latestVersion || '').trim()
  const isUpdate = action === 'update'
  const capabilities = Array.isArray(candidate.capabilities) ? candidate.capabilities : []
  const declared = candidate.capabilitiesDeclared === true

  return (
    <DependableDialog open={open} onClose={onCancel} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <VerifiedUserOutlinedIcon fontSize="small" color="primary" />
        {isUpdate ? '确认更新 AI 工具' : '确认安装 AI 工具'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.25} sx={{ mt: 0.5 }}>
          <Typography variant="body2">
            即将{isUpdate ? '更新' : '安装'}工具 <strong>{toolId}</strong>
            {version ? `（v${version}）` : ''}。
          </Typography>
          {declared && capabilities.length > 0 ? (
            <Stack spacing={0.75}>
              <Typography variant="caption" color="text.secondary">
                该工具声明使用以下宿主能力，确认后将默认全部开启；安装完成后随时可在「AI 工具管理」设置页逐项关闭。
              </Typography>
              {capabilities.map((capability) => {
                const key = `${capability.id}:${capability.access}`
                const deliveryText = capabilityDeliveryLabel(capability.delivery)
                return (
                  <SettingsListItem key={key} sx={{ p: 1, bgcolor: 'background.paper' }}>
                    <Stack spacing={0.25} sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                        <Typography variant="body2" sx={{ fontWeight: 900 }}>{capability.name || capability.id}</Typography>
                        <SettingsPill>{capabilityAccessLabel(capability.access)}</SettingsPill>
                        {deliveryText ? <SettingsPill tone="info">{deliveryText}</SettingsPill> : null}
                      </Stack>
                      {capability.description ? <Typography variant="caption" color="text.secondary">{capability.description}</Typography> : null}
                    </Stack>
                  </SettingsListItem>
                )
              })}
            </Stack>
          ) : declared ? (
            <Typography variant="caption" color="text.secondary">
              该工具未声明任何宿主能力，可放心继续。
            </Typography>
          ) : (
            <Typography variant="caption" color="text.secondary">
              该版本商店索引未附带能力清单；确认后将下载并核验工具包，安装完成后可在「AI 工具管理」设置页查看并控制其全部能力开关。
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onCancel}>取消</Button>
        <Button variant="contained" onClick={onConfirm}>
          {isUpdate ? '确认并更新' : '确认并安装'}
        </Button>
      </DialogActions>
    </DependableDialog>
  )
}

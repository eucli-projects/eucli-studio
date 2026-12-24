import * as React from 'react'
import { FormControlLabel, Stack, Switch, Typography } from '@mui/material'
import { capabilityAccessLabel, capabilityDeliveryLabel } from '../../domain/toolCapability'
import { SettingsListItem, SettingsPill, SettingsSection } from './SettingsSurfaces'

type ToolCapabilityGrantsSectionProps = {
  controller: any
  tool: any
  tools: any
}

// ToolCapabilityGrantsSection 按工具的能力声明渲染统一能力开关：
// 注入型与索取型能力一视同仁、默认全部开启，关闭某项后宿主不再向工具提供对应能力。
export function ToolCapabilityGrantsSection(props: ToolCapabilityGrantsSectionProps) {
  const { controller, tool, tools } = props
  const capabilities = (Array.isArray(tool?.capabilities) ? tool.capabilities : []).filter(
    (capability: any) => capability && typeof capability === 'object' && String(capability.id || '').trim() && String(capability.access || '').trim(),
  )
  if (!capabilities.length) return null
  const grants = tools?.capabilityGrantsDraft && typeof tools.capabilityGrantsDraft === 'object' ? tools.capabilityGrantsDraft : {}
  return (
    <SettingsSection>
      <Stack spacing={1.25}>
        <Typography sx={{ fontWeight: 900 }}>能力授权</Typography>
        <Typography variant="caption" color="text.secondary">
          工具声明使用以下宿主能力，默认全部开启；关闭某项开关后，宿主将不再为该工具提供对应能力。
        </Typography>
        <Stack spacing={0.75}>
          {capabilities.map((capability: any) => {
            const key = `${String(capability.id || '').trim()}:${String(capability.access || '').trim()}`
            if (!key || key === ':') return null
            const checked = grants[key] !== false
            const deliveryText = capabilityDeliveryLabel(capability.delivery)
            return (
              <SettingsListItem key={key} sx={{ p: 1, bgcolor: 'background.paper' }}>
                <FormControlLabel
                  sx={{ m: 0, width: '100%' }}
                  control={<Switch size="small" checked={checked} onChange={(event) => controller.actions.setToolCapabilityGrant?.(key, event.target.checked)} />}
                  label={
                    <Stack spacing={0.25} sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
                        <Typography variant="body2" sx={{ fontWeight: 900 }}>{String(capability.name || capability.id || '')}</Typography>
                        <SettingsPill>{capabilityAccessLabel(capability.access)}</SettingsPill>
                        {deliveryText ? <SettingsPill tone="info">{deliveryText}</SettingsPill> : null}
                      </Stack>
                      {capability.description ? <Typography variant="caption" color="text.secondary">{String(capability.description)}</Typography> : null}
                    </Stack>
                  }
                />
              </SettingsListItem>
            )
          })}
        </Stack>
      </Stack>
    </SettingsSection>
  )
}

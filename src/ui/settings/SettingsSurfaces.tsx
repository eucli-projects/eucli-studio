import * as React from 'react'
import { Box, Paper, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material'

type SurfaceTone = 'default' | 'muted' | 'selected' | 'danger' | 'info'

type SurfaceProps = {
  children: React.ReactNode
  sx?: SxProps<Theme>
  style?: React.CSSProperties
}

type SectionProps = SurfaceProps & {
  tone?: SurfaceTone
}

function sxList(sx?: SxProps<Theme>) {
  if (!sx) return []
  return Array.isArray(sx) ? sx : [sx]
}

function toneBackground(tone: SurfaceTone) {
  if (tone === 'selected') return 'var(--studio-primary-soft)'
  if (tone === 'danger') return 'color-mix(in srgb, var(--studio-danger) 10%, transparent)'
  if (tone === 'info') return 'var(--studio-secondary-soft)'
  if (tone === 'muted') return 'var(--studio-paper-muted)'
  return 'var(--studio-field)'
}

const settingsFormControlSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 2,
    bgcolor: 'var(--studio-field)',
    boxShadow: 'var(--studio-shadow-soft)',
    transition: 'background-color .16s ease, box-shadow .16s ease',
    '& .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&:hover': {
      bgcolor: 'var(--studio-field-hover)',
      boxShadow: 'var(--studio-shadow-soft)',
    },
    '&:hover .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&.Mui-focused': {
      bgcolor: 'var(--studio-field-focus)',
      boxShadow: 'var(--studio-focus)',
    },
    '&.Mui-focused .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&.Mui-disabled': {
      bgcolor: 'var(--studio-paper-muted)',
      boxShadow: 'none',
    },
    '&.Mui-disabled .MuiOutlinedInput-notchedOutline': { border: 0 },
  },
  '& .MuiInputLabel-root': {
    color: 'text.secondary',
    fontWeight: 700,
  },
  '& .MuiInputLabel-root.Mui-focused': {
    color: 'primary.main',
  },
  '& .MuiFormHelperText-root': {
    mx: 0.5,
  },
  '& .MuiSelect-icon': {
    color: 'text.secondary',
  },
}

const SettingsSurfaceHostedContext = React.createContext(false)

// 供设置页右侧统一外框挂载：由外框统一承担圆角裁切与外部阴影，
// 内层 SettingsSurface 退化为无阴影、无重复底色的布局承托，杜绝滚动视口裁切出直角阴影残角。
export function SettingsSurfaceHostProvider(props: { children: React.ReactNode }) {
  return (
    <SettingsSurfaceHostedContext.Provider value={true}>
      {props.children}
    </SettingsSurfaceHostedContext.Provider>
  )
}

export function SettingsSurface(props: SurfaceProps) {
  const hosted = React.useContext(SettingsSurfaceHostedContext)
  return (
    <Paper
      elevation={0}
      data-settings-surface-hosted={hosted ? '1' : '0'}
      sx={[
        {
          p: { xs: 1.5, sm: 1.75 },
          borderRadius: hosted ? 0 : 3,
          color: 'var(--studio-text-primary)',
          bgcolor: hosted ? 'transparent' : 'var(--studio-settings-surface)',
          backgroundImage: 'none',
          boxShadow: hosted ? 'none' : 'var(--studio-settings-surface-shadow)',
          ...settingsFormControlSx,
        },
        ...sxList(props.sx),
      ]}
    >
      {props.children}
    </Paper>
  )
}

export const SettingsSection = React.forwardRef<HTMLDivElement, SectionProps>(function SettingsSection(props, ref) {
  const tone = props.tone || 'default'
  return (
    <Box
      ref={ref}
      style={props.style}
      sx={[
        {
          p: { xs: 1.25, sm: 1.5 },
          borderRadius: 2.5,
          bgcolor: toneBackground(tone),
          boxShadow: tone === 'selected' ? 'var(--studio-focus)' : 'var(--studio-shadow-soft)',
          ...settingsFormControlSx,
        },
        ...sxList(props.sx),
      ]}
    >
      {props.children}
    </Box>
  )
})

export const SettingsListItem = React.forwardRef<HTMLDivElement, SectionProps>(function SettingsListItem(props, ref) {
  return <SettingsSection ref={ref} tone={props.tone || 'default'} sx={[{ p: 1.25 }, ...sxList(props.sx)]}>{props.children}</SettingsSection>
})

export function SettingsHeading(props: {
  title: React.ReactNode
  description?: React.ReactNode
  descriptionVariant?: 'body2' | 'caption'
  titleAddon?: React.ReactNode
  sx?: SxProps<Theme>
}) {
  return (
    <Box sx={[{ minWidth: 0, flex: 1 }, ...sxList(props.sx)]}>
      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 900, minWidth: 0 }} noWrap>
          {props.title}
        </Typography>
        {props.titleAddon}
      </Stack>
      {props.description ? (
        <Typography component="div" variant={props.descriptionVariant || 'caption'} color="text.secondary" noWrap>
          {props.description}
        </Typography>
      ) : null}
    </Box>
  )
}

export function SettingsPill(props: { children: React.ReactNode; tone?: SurfaceTone; sx?: SxProps<Theme> }) {
  return (
    <Box
      component="span"
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: 24,
          px: 1,
          borderRadius: 999,
          bgcolor: toneBackground(props.tone || 'muted'),
          color: props.tone === 'danger' ? 'error.main' : props.tone === 'selected' ? 'primary.main' : 'text.secondary',
          fontSize: 12,
          fontWeight: 800,
          lineHeight: 1,
        },
        ...sxList(props.sx),
      ]}
    >
      {props.children}
    </Box>
  )
}

// 统一保存按钮右上角未保存黄点：全部设置页与设置内弹窗共用同一视觉原语。
export function SettingsSaveBadge(props: {
  dirty: boolean
  children: React.ReactNode
  title?: string
  fullWidth?: boolean
}) {
  const { dirty, children, title = '有未保存的修改', fullWidth = false } = props
  return (
    <Box
      sx={{
        position: 'relative',
        display: fullWidth ? 'flex' : 'inline-flex',
        width: fullWidth ? '100%' : undefined,
        flexShrink: 0,
      }}
    >
      {children}
      {dirty ? (
        <Tooltip title={title}>
          <Box
            component="span"
            data-testid="unsaved-dot"
            aria-label={title}
            sx={{
              position: 'absolute',
              top: -3,
              right: -3,
              width: 8,
              height: 8,
              borderRadius: '50%',
              bgcolor: 'warning.main',
              boxShadow: '0 0 0 2px var(--studio-field)',
              pointerEvents: 'none',
            }}
          />
        </Tooltip>
      ) : null}
    </Box>
  )
}

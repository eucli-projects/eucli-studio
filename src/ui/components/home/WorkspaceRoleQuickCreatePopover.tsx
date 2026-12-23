import * as React from 'react'
import { Box, Button, List, ListItemAvatar, ListItemButton, ListItemText, Typography } from '@mui/material'
import { roleDefaultModelRef } from '../../../domain/roleModelCandidates'
import { SOFT_POPOVER_ITEM_SX, SOFT_POPOVER_LIST_SX, SOFT_POPOVER_PAPER_SX } from '../../softPopoverStyles'
import { CustomScrollArea } from '../CustomScrollArea'
import { DependablePopover } from '../DependableOverlay'
import { EntityAvatar } from '../avatar/EntityAvatar'

// 工作区快捷新建悬浮窗：Ctrl+点击工作区卡片，或点工作区卡片/工作区面包屑的「+」时弹出，
// 选择其中一个角色后立即为该「工作区 × 角色」新建会话并自动加入工作桌面。
export function WorkspaceRoleQuickCreatePopover(props: {
  anchorEl: HTMLElement | null
  workspaceName: string
  roles: readonly any[]
  formatModelRefText: (modelRef: any) => string
  onClose: () => void
  onPickRole: (roleId: string) => void
  onOpenWorkspaceSettings: () => void
}) {
  const {
    anchorEl,
    workspaceName,
    roles,
    formatModelRefText,
    onClose,
    onPickRole,
    onOpenWorkspaceSettings,
  } = props

  return (
    <DependablePopover
      open={!!anchorEl}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      PaperProps={{ sx: SOFT_POPOVER_PAPER_SX }}
    >
      <Box sx={{ px: 1.75, pt: 1.25, pb: 0.5 }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 800 }}>
          在「{workspaceName}」新建会话 · 选择角色
        </Typography>
      </Box>

      <CustomScrollArea hostSx={{ width: 320, maxHeight: '60vh' }} scrollSx={{ maxHeight: '60vh' }}>
        {roles.length ? (
          <List dense sx={SOFT_POPOVER_LIST_SX}>
            {roles.map((role: any) => {
              const roleId = String(role?.id || '')
              const name = String(role?.name || '角色')
              const modelText = formatModelRefText(roleDefaultModelRef(role)) || '未配置模型'
              return (
                <ListItemButton
                  key={roleId}
                  onClick={() => {
                    onClose()
                    onPickRole(roleId)
                  }}
                  sx={SOFT_POPOVER_ITEM_SX}
                >
                  <ListItemAvatar>
                    <EntityAvatar kind="role" image={String(role?.avatarImage || '')} size={36} />
                  </ListItemAvatar>
                  <ListItemText
                    sx={{ minWidth: 0 }}
                    primary={
                      <Typography noWrap sx={{ fontWeight: 800, fontSize: 13 }}>
                        {name}
                      </Typography>
                    }
                    secondary={
                      <Typography noWrap variant="caption" color="text.secondary">
                        {modelText}
                      </Typography>
                    }
                  />
                </ListItemButton>
              )
            })}
          </List>
        ) : (
          <Box sx={{ px: 1.75, pb: 1.75, pt: 0.75 }}>
            <Typography variant="body2" color="text.secondary">
              当前工作区还没有注册角色。
            </Typography>
            <Button
              size="small"
              variant="contained"
              disableElevation
              sx={{ mt: 1.25, borderRadius: 2 }}
              onClick={() => {
                onClose()
                onOpenWorkspaceSettings()
              }}
            >
              去注册角色
            </Button>
          </Box>
        )}
      </CustomScrollArea>
    </DependablePopover>
  )
}

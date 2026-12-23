import * as React from 'react'
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import SettingsIcon from '@mui/icons-material/Settings'
import { roleDefaultModelRef } from '../../../domain/roleModelCandidates'
import { workspaceUnavailableDirectoryCount } from '../../../domain/workspaceHealth'
import { workspaceIconImageSrc } from '../../../domain/workspaceIcon'
import { workspaceRolesInScope } from '../../../domain/workspaceRoleScope'
import { colorMixVar } from '../../colorThemeStyles'
import { matchesSearchQuery } from '../../utils/text'
import { EntityAvatar } from '../avatar/EntityAvatar'

const GRID_SX = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(236px, 1fr))',
  gap: 1.5,
}

const CARD_SX = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: 1.25,
  p: 1.5,
  borderRadius: 2.5,
  bgcolor: colorMixVar('--studio-paper', 74),
  cursor: 'pointer',
  userSelect: 'none',
  outline: 'none',
  transition: 'background-color 140ms ease, transform 140ms ease',
  '&:hover': {
    bgcolor: colorMixVar('--studio-primary', 10),
    transform: 'translateY(-1px)',
  },
  '&:focus-visible': {
    boxShadow: '0 10px 24px rgba(15,23,42,.14)',
  },
}

export function HomeRoleGrid(props: {
  roles: readonly any[]
  searchText: string
  scope: 'role' | 'workspace'
  formatModelRefText: (modelRef: any) => string
  onDrillDown: (roleId: string) => void
  onQuickCreate: (roleId: string) => void
  onOpenEditor: (roleId: string) => void
  onOpenSettings: (tab: 'roles' | 'workspaces') => void
}) {
  const {
    roles,
    searchText,
    scope,
    formatModelRefText,
    onDrillDown,
    onQuickCreate,
    onOpenEditor,
    onOpenSettings,
  } = props

  const visibleRoles = React.useMemo(
    () => roles.filter((role: any) => matchesSearchQuery(searchText, [role?.name])),
    [roles, searchText],
  )

  if (!roles.length) {
    const isWorkspace = scope === 'workspace'
    return (
      <Box sx={{ py: 4, px: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {isWorkspace ? '当前工作区还没有注册角色。' : '还没有角色。'}
        </Typography>
        <Button
          size="small"
          variant="contained"
          disableElevation
          sx={{ mt: 1.5, borderRadius: 2 }}
          onClick={() => onOpenSettings(isWorkspace ? 'workspaces' : 'roles')}
        >
          {isWorkspace ? '去注册角色' : '去创建角色'}
        </Button>
      </Box>
    )
  }

  if (!visibleRoles.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 4, px: 1 }}>
        没有匹配的角色。
      </Typography>
    )
  }

  return (
    <Box sx={GRID_SX}>
      {visibleRoles.map((role: any) => {
        const roleId = String(role?.id || '')
        const name = String(role?.name || '角色')
        const modelText = formatModelRefText(roleDefaultModelRef(role)) || '未配置模型'
        return (
          <Box
            key={roleId}
            role="button"
            tabIndex={0}
            data-home-role-card={roleId}
            aria-label={name}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey) {
                event.preventDefault()
                onQuickCreate(roleId)
                return
              }
              onDrillDown(roleId)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              if (event.ctrlKey || event.metaKey) onQuickCreate(roleId)
              else onDrillDown(roleId)
            }}
            sx={CARD_SX}
          >
            <EntityAvatar kind="role" image={String(role?.avatarImage || '')} size={44} />

            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
              <Typography noWrap sx={{ fontSize: 14, fontWeight: 900, color: 'text.primary' }}>
                {name}
              </Typography>
              <Typography noWrap variant="caption" color="text.secondary">
                {modelText}
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
              <Tooltip title="新建会话并加入工作桌面（也可 Ctrl+点击卡片）">
                <IconButton
                  size="small"
                  aria-label={`新建 ${name} 会话`}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    onQuickCreate(roleId)
                  }}
                  sx={{
                    color: 'primary.main',
                    bgcolor: colorMixVar('--studio-primary', 10),
                    '&:hover': { bgcolor: colorMixVar('--studio-primary', 20) },
                  }}
                >
                  <AddRoundedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="角色设置">
                <IconButton
                  size="small"
                  aria-label={`设置 ${name}`}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    onOpenEditor(roleId)
                  }}
                  sx={{ color: 'text.secondary' }}
                >
                  <SettingsIcon fontSize="inherit" />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

export function HomeWorkspaceGrid(props: {
  workspaces: readonly any[]
  roles: readonly any[]
  searchText: string
  onDrillDown: (workspaceId: string) => void
  onQuickCreate: (workspaceId: string, anchorEl: HTMLElement) => void
  onOpenEditor: (workspaceId: string) => void
  onOpenSettings: (tab: 'workspaces') => void
}) {
  const { workspaces, roles, searchText, onDrillDown, onQuickCreate, onOpenEditor, onOpenSettings } = props

  const visibleWorkspaces = React.useMemo(
    () => workspaces.filter((ws: any) => matchesSearchQuery(searchText, [ws?.name])),
    [workspaces, searchText],
  )

  if (!workspaces.length) {
    return (
      <Box sx={{ py: 4, px: 1 }}>
        <Typography variant="body2" color="text.secondary">
          还没有工作区。
        </Typography>
        <Button
          size="small"
          variant="contained"
          disableElevation
          sx={{ mt: 1.5, borderRadius: 2 }}
          onClick={() => onOpenSettings('workspaces')}
        >
          去创建工作区
        </Button>
      </Box>
    )
  }

  if (!visibleWorkspaces.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 4, px: 1 }}>
        没有匹配的工作区。
      </Typography>
    )
  }

  return (
    <Box sx={GRID_SX}>
      {visibleWorkspaces.map((workspace: any) => {
        const workspaceId = String(workspace?.id || '')
        const name = String(workspace?.name || '工作区')
        const directoryCount = Array.isArray(workspace?.directories) ? workspace.directories.length : 0
        const unavailableCount = workspaceUnavailableDirectoryCount(workspace)
        const roleCount = workspaceRolesInScope(workspace, roles as any[]).length
        const summary = directoryCount
          ? `${directoryCount} 个目录${unavailableCount ? ` · ${unavailableCount} 个失效` : ''} · ${roleCount} 个角色`
          : `${roleCount} 个角色`
        return (
          <Box
            key={workspaceId}
            role="button"
            tabIndex={0}
            data-home-workspace-card={workspaceId}
            aria-label={name}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey) {
                event.preventDefault()
                onQuickCreate(workspaceId, event.currentTarget)
                return
              }
              onDrillDown(workspaceId)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              if (event.ctrlKey || event.metaKey) onQuickCreate(workspaceId, event.currentTarget)
              else onDrillDown(workspaceId)
            }}
            sx={CARD_SX}
          >
            <EntityAvatar kind="workspace" image={workspaceIconImageSrc(workspace?.icon)} size={44} />

            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
              <Typography noWrap sx={{ fontSize: 14, fontWeight: 900, color: 'text.primary' }}>
                {name}
              </Typography>
              <Typography noWrap variant="caption" color={unavailableCount ? 'error' : 'text.secondary'}>
                {summary}
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
              <Tooltip title="选择角色并新建工作区会话（也可 Ctrl+点击卡片）">
                <IconButton
                  size="small"
                  aria-label={`在 ${name} 新建会话`}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    onQuickCreate(workspaceId, event.currentTarget)
                  }}
                  sx={{
                    color: 'primary.main',
                    bgcolor: colorMixVar('--studio-primary', 10),
                    '&:hover': { bgcolor: colorMixVar('--studio-primary', 20) },
                  }}
                >
                  <AddRoundedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="工作区设置">
                <IconButton
                  size="small"
                  aria-label={`设置 ${name}`}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    onOpenEditor(workspaceId)
                  }}
                  sx={{ color: 'text.secondary' }}
                >
                  <SettingsIcon fontSize="inherit" />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

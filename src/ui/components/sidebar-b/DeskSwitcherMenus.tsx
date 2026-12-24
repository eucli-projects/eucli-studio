import * as React from 'react'
import { Box, Button, DialogActions, DialogContent, DialogTitle, Divider, MenuItem, TextField } from '@mui/material'
import { DependableDialog, DependableMenu } from '../DependableOverlay'
import { DESK_GROUP_PRESET_COLORS } from '../../../domain/desks'
import {
  DESK_NAME_MAX,
  type DeskSpace,
  type DeskSpaceDeletePlan,
} from '../../../domain/deskSpaces'

// 单个桌面的轻量操作菜单与对话框：
// 与分组标签菜单共享同一套 20 色网格审美与「领域算好后果再交界面展示」原则；
// 重命名表单以 key 重置初值，完全无需 useEffect。

export type DeskSpaceMenuState = {
  mouseX: number
  mouseY: number
  desk: DeskSpace
  canDelete: boolean
} | null

const SWATCH = 20

export function DeskSpaceMenu(props: {
  state: DeskSpaceMenuState
  onClose: () => void
  onRename: (desk: DeskSpace) => void
  onSetColor: (deskId: string, color: string) => void
  onDelete: (desk: DeskSpace) => void
}) {
  const { state, onClose, onRename, onSetColor, onDelete } = props
  const desk = state?.desk

  return (
    <DependableMenu
      open={!!state}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={state ? { top: state.mouseY, left: state.mouseX } : undefined}
      slotProps={{ paper: { sx: { minWidth: 204, py: 0.5 } } }}
    >
      <MenuItem
        onClick={() => {
          onClose()
          if (desk) onRename(desk)
        }}
        sx={{ fontSize: 13 }}
      >
        改名…
      </MenuItem>

      <Box sx={{ px: 1.5, py: 1, display: 'grid', gridTemplateColumns: `repeat(5, ${SWATCH}px)`, gap: 0.75 }}>
        {DESK_GROUP_PRESET_COLORS.map((color) => {
          const selected = desk?.color === color
          return (
            <Box
              key={color}
              role="button"
              tabIndex={0}
              aria-label={`桌面颜色 ${color}`}
              aria-pressed={selected}
              onClick={() => {
                if (!desk) return
                onSetColor(desk.id, selected ? '' : color)
                onClose()
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                if (!desk) return
                onSetColor(desk.id, selected ? '' : color)
                onClose()
              }}
              sx={{
                width: SWATCH,
                height: SWATCH,
                borderRadius: 1.5,
                bgcolor: color,
                cursor: 'pointer',
                boxShadow: selected
                  ? (theme) => `0 0 0 2px ${theme.palette.background.paper}, 0 0 0 4px ${color}`
                  : '0 4px 10px rgba(15,23,42,.12)',
                transition: 'transform 120ms ease, filter 120ms ease',
                '&:hover': { transform: 'translateY(-1px) scale(1.06)', filter: 'brightness(1.06)' },
              }}
            />
          )
        })}
      </Box>

      <Divider sx={{ my: 0.5 }} />

      <MenuItem
        disabled={!state?.canDelete}
        onClick={() => {
          onClose()
          if (desk && state?.canDelete) onDelete(desk)
        }}
        sx={{ fontSize: 13, color: state?.canDelete ? 'error.main' : 'text.disabled' }}
      >
        {state?.canDelete ? '删除桌面' : '删除桌面（至少保留一张）'}
      </MenuItem>
    </DependableMenu>
  )
}

function DeskSpaceRenameForm(props: {
  desk: DeskSpace
  onClose: () => void
  onSubmit: (deskId: string, name: string) => void
}) {
  const { desk, onClose, onSubmit } = props
  const [name, setName] = React.useState(() => String(desk.name || ''))
  const trimmed = name.trim()

  const submit = () => {
    if (!trimmed) return
    onSubmit(desk.id, trimmed)
    onClose()
  }

  return (
    <>
      <DialogTitle>重命名桌面</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          size="small"
          label="桌面名称"
          value={name}
          onChange={(event) => setName(event.target.value)}
          inputProps={{ maxLength: DESK_NAME_MAX }}
          fullWidth
          sx={{ mt: 0.5 }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            submit()
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button variant="contained" onClick={submit} disabled={!trimmed}>
          保存
        </Button>
      </DialogActions>
    </>
  )
}

export function DeskSpaceRenameDialog(props: {
  desk: DeskSpace | null
  onClose: () => void
  onSubmit: (deskId: string, name: string) => void
}) {
  const { desk, onClose, onSubmit } = props
  return (
    <DependableDialog open={!!desk} onClose={onClose} maxWidth="xs" fullWidth>
      {desk ? <DeskSpaceRenameForm key={desk.id} desk={desk} onClose={onClose} onSubmit={onSubmit} /> : null}
    </DependableDialog>
  )
}

export function DeskSpaceDeleteDialog(props: {
  plan: DeskSpaceDeletePlan | null
  onClose: () => void
  onConfirm: (deskId: string) => void
}) {
  const { plan, onClose, onConfirm } = props
  return (
    <DependableDialog open={!!plan} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>删除桌面？</DialogTitle>
      <DialogContent>
        <Box sx={{ fontSize: 13, color: 'text.secondary', lineHeight: 1.8 }}>
          桌面「{plan?.deskName || ''}」将被移除。
          {plan && plan.leavingChats > 0 ? `上面的 ${plan.leavingChats} 条会话会从工作桌面移出（不会删除原聊天记录）。` : ''}
          {plan && plan.leavingDrafts > 0 ? `同时会丢弃 ${plan.leavingDrafts} 条尚未发送的草稿会话。` : ''}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button
          color="error"
          variant="contained"
          onClick={() => {
            if (!plan) return
            onConfirm(plan.deskId)
            onClose()
          }}
        >
          删除
        </Button>
      </DialogActions>
    </DependableDialog>
  )
}

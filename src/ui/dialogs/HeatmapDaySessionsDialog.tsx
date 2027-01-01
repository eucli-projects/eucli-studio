import * as React from 'react'
import {
  Box,
  Chip,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import CloseIcon from '@mui/icons-material/Close'
import type { HomeDaySessionEntry, HomeHeatmapCell } from '../../domain/homeActivity'
import { colorMixVar } from '../colorThemeStyles'
import { DependableDialog } from '../components/DependableOverlay'
import { EntityAvatar } from '../components/avatar/EntityAvatar'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SOFT_POPOVER_ITEM_SX, SOFT_POPOVER_LIST_SX } from '../softPopoverStyles'

export type HeatmapDaySessionsDialogProps = {
  open: boolean
  cell: HomeHeatmapCell | null
  entries: readonly HomeDaySessionEntry[]
  onClose: () => void
  onSelectSession: (entry: HomeDaySessionEntry) => void
}

// 热力图单日会话浏览模态窗：
// 严格遵循《模态窗布局与单栏视野规范》与《客户端无线条视觉》：
// - 外壳固定高度 + 内容区内部滚动，不随当天会话条数跳动；
// - 仅保留顶部标题栏（日期 + 汇总胶囊 + 右侧关闭按钮），严禁叠加底部操作栏；
// - 100% 纯色扁平表面，点击任意会话即刻关闭弹窗并跳转到对应角色或工作区会话。
export const HeatmapDaySessionsDialog = React.memo(function HeatmapDaySessionsDialog(
  props: HeatmapDaySessionsDialogProps,
) {
  const { open, cell, entries, onClose, onSelectSession } = props
  const totalDayMessages = cell?.count ?? 0
  const dateHeading = cell ? `${cell.displayDate} · ${cell.weekday}` : '当日会话'

  return (
    <DependableDialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      PaperProps={{
        'data-heatmap-day-dialog': '1',
        'aria-label': `${dateHeading} 对话列表`,
        sx: {
          height: 'min(580px, 84vh)',
          display: 'flex',
          flexDirection: 'column',
          bgcolor: 'var(--studio-paper-muted)',
          backgroundImage: 'none',
          borderRadius: 3,
        },
      } as any}
    >
      <DialogTitle
        component="div"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          pr: 1.5,
          flexShrink: 0,
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            width: 10,
            height: 10,
            borderRadius: '3px',
            bgcolor: totalDayMessages > 0 ? 'var(--studio-primary)' : colorMixVar('--studio-text-secondary', 28),
            flexShrink: 0,
          }}
        />
        <Typography
          component="span"
          variant="subtitle1"
          sx={{
            fontWeight: 900,
            flex: 1,
            minWidth: 0,
            fontVariantNumeric: 'tabular-nums',
          }}
          noWrap
        >
          {dateHeading}
        </Typography>

        <Chip
          size="small"
          label={`${entries.length} 个会话 · ${totalDayMessages.toLocaleString('en-US')} 条消息`}
          sx={{
            height: 24,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            bgcolor: colorMixVar('--studio-primary', 12),
            color: 'var(--studio-text-primary)',
          }}
        />

        <IconButton size="small" onClick={onClose} aria-label="关闭当日会话窗口">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 0, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {entries.length > 0 ? (
          <List
            dense
            sx={{
              ...SOFT_POPOVER_LIST_SX,
              px: 1.5,
              py: 1,
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              ...customScrollbarHiddenSx,
            }}
          >
            {entries.map((entry) => {
              const scopeLabel =
                entry.targetKind === 'workspace'
                  ? `工作区 · ${entry.workspaceName} / ${entry.roleName}`
                  : `角色 · ${entry.roleName}`

              return (
                <ListItemButton
                  key={entry.key}
                  data-heatmap-session-row={entry.key}
                  onClick={() => onSelectSession(entry)}
                  sx={{
                    ...SOFT_POPOVER_ITEM_SX,
                    gap: 1.5,
                    px: 1.5,
                    py: 1.15,
                    mb: 0.75,
                    bgcolor: 'var(--studio-paper)',
                    '&:hover': {
                      bgcolor: colorMixVar('--studio-primary', 11),
                    },
                  }}
                >
                  <ListItemAvatar sx={{ minWidth: 0, mr: 0, alignSelf: 'center' }}>
                    <EntityAvatar kind={entry.targetKind} image={entry.avatarImage} size={36} />
                  </ListItemAvatar>

                  <ListItemText
                    sx={{ minWidth: 0, my: 0 }}
                    primaryTypographyProps={{ component: 'div' }}
                    secondaryTypographyProps={{ component: 'div' }}
                    primary={
                      <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                        <Typography
                          component="span"
                          sx={{ fontWeight: 800, fontSize: 14, flex: 1, minWidth: 0 }}
                          noWrap
                        >
                          {entry.title}
                        </Typography>
                        <Box
                          component="span"
                          sx={{
                            px: 1,
                            py: 0.25,
                            borderRadius: '999px',
                            bgcolor: colorMixVar('--studio-primary', 12),
                            color: 'var(--studio-text-primary)',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {`当日 ${entry.dayMessageCount.toLocaleString('en-US')} 条`}
                        </Box>
                      </Stack>
                    }
                    secondary={
                      <Stack direction="row" alignItems="center" spacing={0.85} sx={{ minWidth: 0, mt: 0.35 }}>
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'var(--studio-primary)',
                            fontWeight: 700,
                            flexShrink: 0,
                            maxWidth: '48%',
                          }}
                          noWrap
                        >
                          {scopeLabel}
                        </Typography>
                        {entry.lastMessagePreview ? (
                          <>
                            <Box
                              component="span"
                              sx={{
                                width: 3,
                                height: 3,
                                borderRadius: 999,
                                bgcolor: 'text.disabled',
                                flexShrink: 0,
                              }}
                            />
                            <Typography variant="caption" color="text.secondary" sx={{ minWidth: 0 }} noWrap>
                              {entry.lastMessagePreview}
                            </Typography>
                          </>
                        ) : null}
                      </Stack>
                    }
                  />
                </ListItemButton>
              )
            })}
          </List>
        ) : (
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              px: 3,
              py: 6,
              textAlign: 'center',
              color: 'text.secondary',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ChatBubbleOutlineRoundedIcon sx={{ fontSize: 38, opacity: 0.28 }} />
            <Typography variant="body2" sx={{ mt: 1.5, fontWeight: 800, color: 'text.primary' }}>
              当天没有对话记录
            </Typography>
          </Box>
        )}
      </DialogContent>
    </DependableDialog>
  )
})

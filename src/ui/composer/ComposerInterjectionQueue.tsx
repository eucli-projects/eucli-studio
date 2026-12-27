import * as React from 'react'
import { Box, Button, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import type { RunInterjectionAttachmentSummary, RunInterjectionItem } from '../../domain/runInterjectionQueue'

function formatAttachmentLabel(attachments: readonly RunInterjectionAttachmentSummary[]): string {
  if (!attachments.length) return ''
  if (attachments.length === 1) return attachments[0].name || '图片'
  return `${attachments.length} 张图片`
}

// 运行中排队插话条：忠实展示内核托管的未消费插话队列。
// 遵循无线条视觉风格：用柔和底色差与留白区分层次，不加生硬轮廓线或分割线。
export const ComposerInterjectionQueue = React.memo(function ComposerInterjectionQueue(props: {
  items: readonly RunInterjectionItem[]
  disabled?: boolean
  onRemove: (interjectionId: string) => void
  onClear: () => void
}) {
  const { items, disabled = false, onRemove, onClear } = props
  if (!items.length) return null

  return (
    <Box
      data-testid="interjection-queue"
      sx={{
        borderRadius: 2,
        bgcolor: 'rgba(0, 0, 0, 0.04)',
        px: 1.25,
        py: 0.75,
      }}
    >
      <Stack spacing={0.5}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            排队待插话（{items.length}）· 当前回合完成后按序发送
          </Typography>
          <Button
            size="small"
            color="inherit"
            disabled={disabled}
            data-testid="interjection-clear-btn"
            onClick={onClear}
            sx={{
              minWidth: 0,
              px: 0.75,
              py: 0.125,
              fontSize: 12,
              lineHeight: 1.4,
              color: 'text.secondary',
              borderRadius: 1.5,
              '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.06)', color: 'text.primary' },
            }}
          >
            清空
          </Button>
        </Box>

        <Stack spacing={0.5} sx={{ maxHeight: 140, overflowY: 'auto' }}>
          {items.map((item, index) => {
            const attachmentLabel = formatAttachmentLabel(item.attachments)
            const hasText = item.message.length > 0
            return (
              <Box
                key={item.id}
                data-testid="interjection-item"
                data-interjection-id={item.id}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.75,
                  px: 1,
                  py: 0.5,
                  borderRadius: 1.5,
                  bgcolor: 'rgba(255, 255, 255, 0.72)',
                }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ minWidth: 16, fontWeight: 600, flexShrink: 0 }}
                >
                  {index + 1}.
                </Typography>

                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                  {hasText ? (
                    <Typography
                      variant="body2"
                      sx={{
                        fontSize: 13,
                        lineHeight: 1.35,
                        color: 'text.primary',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '100%',
                      }}
                    >
                      {item.message}
                    </Typography>
                  ) : null}

                  {attachmentLabel ? (
                    <Chip
                      size="small"
                      icon={<ImageOutlinedIcon sx={{ fontSize: 14 }} />}
                      label={attachmentLabel}
                      sx={{
                        height: 20,
                        fontSize: 11,
                        bgcolor: 'rgba(0, 0, 0, 0.06)',
                        '& .MuiChip-label': { px: 0.75 },
                      }}
                    />
                  ) : null}
                </Box>

                <Tooltip title="撤销此条插话" placement="top">
                  <span>
                    <IconButton
                      size="small"
                      disabled={disabled}
                      aria-label="撤销此条插话"
                      data-testid="interjection-remove-btn"
                      onClick={() => onRemove(item.id)}
                      sx={{ p: 0.25, color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                    >
                      <CloseIcon sx={{ fontSize: 15 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            )
          })}
        </Stack>
      </Stack>
    </Box>
  )
})

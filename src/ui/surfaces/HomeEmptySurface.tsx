import * as React from 'react'
import { Box } from '@mui/material'
import { TOPBAR_H } from '../appConstants'

// 空白主页占位表面：主页后续将接入独立页面，当前保持纯粹留白，不挂载任何业务订阅。
export const HomeEmptySurface = React.memo(function HomeEmptySurface(props: {
  visible: boolean
  transparentChatBg: boolean
}) {
  const { visible, transparentChatBg } = props
  if (!visible) return null

  return (
    <Box
      data-home-empty="1"
      sx={{
        position: 'absolute',
        inset: 0,
        pt: `${TOPBAR_H}px`,
        minWidth: 0,
        minHeight: 0,
        bgcolor: transparentChatBg ? 'transparent' : 'var(--studio-paper-muted)',
      }}
    />
  )
})

import * as React from 'react'
import { DependableDialog } from '../components/DependableOverlay'
import { HomeBrowserSurface, type HomeBrowserSurfaceProps } from '../surfaces/HomeBrowserSurface'

export type EntityBrowserDialogProps = Omit<HomeBrowserSurfaceProps, 'visible' | 'subscribed' | 'layout' | 'rememberSearch'> & {
  open: boolean
  onClose: () => void
}

// 角色 / 工作区浏览模态窗：
// 采用固定高宽 + 内部独立滚动；刻意不设顶部标题栏与底部操作栏，
// 直接承载既有 HomeBrowserSurface 页面，并保留纯内存浏览位置记忆。
export const EntityBrowserDialog = React.memo(function EntityBrowserDialog(props: EntityBrowserDialogProps) {
  const { open, onClose, ...browserProps } = props

  return (
    <DependableDialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      PaperProps={{
        'data-entity-browser-dialog': '1',
        'aria-label': '角色与工作区浏览',
        sx: {
          width: 'min(1080px, calc(100vw - 64px))',
          height: 'min(740px, calc(100vh - 72px))',
          maxWidth: 'none',
          m: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: 3,
          bgcolor: 'var(--studio-paper-muted)',
          backgroundImage: 'none',
        },
      } as any}
    >
      <HomeBrowserSurface
        {...browserProps}
        visible
        subscribed={open}
        layout="modal"
        rememberSearch
      />
    </DependableDialog>
  )
})

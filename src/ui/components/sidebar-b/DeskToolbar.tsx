import * as React from 'react'
import { Box, IconButton, Tooltip } from '@mui/material'
import CreateNewFolderRoundedIcon from '@mui/icons-material/CreateNewFolderRounded'
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess'
import { DeskSwitcher, type DeskSwitcherProps } from './DeskSwitcher'

// 工作桌面自己的工具行：左侧放桌面切换器，右侧放当前桌面的快捷动作（收起全部 / 新建分组）。
// 与收藏夹分类工具行左右对称——左侧导航切换，右侧操作动作。
export type DeskToolbarProps = DeskSwitcherProps & {
  /** 当前桌面上还有展开着的分组：没有可收起的分组时，「收起全部」置灰。 */
  hasExpandedGroups: boolean
  onCollapseAll: () => void
  onCreateGroup: () => void
}

export function DeskToolbar(props: DeskToolbarProps) {
  const { hasExpandedGroups, onCollapseAll, onCreateGroup, ...switcherProps } = props
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, flexShrink: 0 }}>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
        <DeskSwitcher {...switcherProps} />
      </Box>
      <Tooltip title="收起全部">
        <span>
          <IconButton
            size="small"
            aria-label="收起全部"
            onClick={onCollapseAll}
            disabled={!hasExpandedGroups}
          >
            <UnfoldLessIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="新建分组">
        <IconButton size="small" aria-label="新建分组" onClick={onCreateGroup}>
          <CreateNewFolderRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  )
}

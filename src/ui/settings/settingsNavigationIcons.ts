import type * as React from 'react'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined'
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined'
import CloudQueueOutlinedIcon from '@mui/icons-material/CloudQueueOutlined'
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined'
import ElectricalServicesOutlinedIcon from '@mui/icons-material/ElectricalServicesOutlined'
import EmojiEmotionsOutlinedIcon from '@mui/icons-material/EmojiEmotionsOutlined'
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined'
import KeyboardOutlinedIcon from '@mui/icons-material/KeyboardOutlined'
import LanOutlinedIcon from '@mui/icons-material/LanOutlined'
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined'
import LibraryBooksOutlinedIcon from '@mui/icons-material/LibraryBooksOutlined'
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined'
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined'
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined'
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined'
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined'
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined'
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined'
import type { SettingsTabValue } from '../../domain/settingsNavigation'

// 设置左侧导航分区图标单一事实源：
// 用 Record<SettingsTabValue, ...> 做编译期穷尽约束，新增设置分类时漏配图标直接报错。
export const SETTINGS_NAVIGATION_ICONS: Record<SettingsTabValue, React.ElementType> = {
  tools: BuildOutlinedIcon,
  systemPlugins: ExtensionOutlinedIcon,
  providerPlugins: ElectricalServicesOutlinedIcon,
  roles: PersonOutlinedIcon,
  providers: CloudQueueOutlinedIcon,
  modelGroups: LayersOutlinedIcon,
  placeholders: DataObjectOutlinedIcon,
  hookPrompts: BoltOutlinedIcon,
  promptLibrary: LibraryBooksOutlinedIcon,
  tasks: TaskAltOutlinedIcon,
  session: ForumOutlinedIcon,
  workspaces: FolderOutlinedIcon,
  services: AutoAwesomeOutlinedIcon,
  eb: LinkOutlinedIcon,
  appearance: PaletteOutlinedIcon,
  hotkeys: KeyboardOutlinedIcon,
  stickers: EmojiEmotionsOutlinedIcon,
  commandSystem: TerminalOutlinedIcon,
  access: LanOutlinedIcon,
  apiRelay: SwapHorizOutlinedIcon,
  requestRecords: ReceiptLongOutlinedIcon,
  data: StorageOutlinedIcon,
  perfLog: SpeedOutlinedIcon,
}

export function settingsNavigationIcon(value: SettingsTabValue): React.ElementType {
  return SETTINGS_NAVIGATION_ICONS[value]
}

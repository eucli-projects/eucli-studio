import * as React from 'react'
import { useRenderProbe } from '../../diagnostics/renderProbe'
import { SidebarBPanel, type SidebarBPanelProps } from '../components/SidebarBPanel'

export type SidebarSurfaceProps = SidebarBPanelProps & {
  /** 页签记忆版本（模块级状态变化时穿透 memo）。 */
  navigationVersion?: number
}

// 侧边栏槽位表面：左、右两侧共用同一层 memo 边界。
export const SidebarSurface = React.memo(function SidebarSurface(props: SidebarSurfaceProps) {
  useRenderProbe(props.panels?.includes('desk') ? 'sidebarB' : 'sidebar')
  const { navigationVersion: _navigationVersion, ...rest } = props
  return <SidebarBPanel {...rest} />
})

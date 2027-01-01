import { isWorkspaceRoleRegistered } from './workspaceRoleScope'

// 中间区域「主页」浏览器的路由状态：
//   root                     主页顶层（角色 / 工作区 两个页签）
//   role-sessions            主页 / <角色名>（该角色的历史聊天列表）
//   workspace-roles          主页 / <工作区名>（该工作区注册的角色网格）
//   workspace-role-sessions  主页 / <工作区名> / <角色名>（该工作区下该角色的历史聊天列表）

export type HomeRootTab = 'roles' | 'workspaces'

export type HomeRoute =
  | { kind: 'root'; tab: HomeRootTab }
  | { kind: 'role-sessions'; roleId: string }
  | { kind: 'workspace-roles'; workspaceId: string }
  | { kind: 'workspace-role-sessions'; workspaceId: string; roleId: string }

export function defaultHomeRoute(tab: HomeRootTab = 'roles'): HomeRoute {
  return { kind: 'root', tab }
}

/** 派生任意浏览路由归属的顶层页签（角色 / 工作区）。 */
export function homeRouteRootTab(route: HomeRoute): HomeRootTab {
  if (route.kind === 'root') {
    return route.tab === 'workspaces' ? 'workspaces' : 'roles'
  }
  if (route.kind === 'role-sessions') return 'roles'
  return 'workspaces'
}

/**
 * 纯派生校准：当正在浏览的角色或工作区被删除（或角色从工作区注销）时，
 * 自动退回到最近的有效祖先层级，无需借助 effect 修正。
 */
export function resolveHomeRoute(
  route: HomeRoute,
  roles: readonly any[],
  workspaces: readonly any[],
): HomeRoute {
  if (route.kind === 'root') {
    return { kind: 'root', tab: route.tab === 'workspaces' ? 'workspaces' : 'roles' }
  }
  if (route.kind === 'role-sessions') {
    const exists = roles.some((role) => String(role?.id || '') === route.roleId)
    return exists ? route : { kind: 'root', tab: 'roles' }
  }
  const workspace = workspaces.find((ws) => String(ws?.id || '') === route.workspaceId) || null
  if (!workspace) return { kind: 'root', tab: 'workspaces' }
  if (route.kind === 'workspace-roles') return route
  const roleExists = roles.some((role) => String(role?.id || '') === route.roleId)
  if (!roleExists || !isWorkspaceRoleRegistered(workspace, route.roleId)) {
    return { kind: 'workspace-roles', workspaceId: route.workspaceId }
  }
  return route
}

/** 路由级搜索范围键：层级或页签一换，搜索关键词自动归零。 */
export function homeRouteSearchScopeKey(route: HomeRoute): string {
  if (route.kind === 'root') return `root:${route.tab}`
  if (route.kind === 'role-sessions') return `role:${route.roleId}`
  if (route.kind === 'workspace-roles') return `ws:${route.workspaceId}`
  return `ws:${route.workspaceId}:role:${route.roleId}`
}

/** 返回上一级路由。 */
export function homeRouteParent(route: HomeRoute, fallbackTab: HomeRootTab = 'roles'): HomeRoute {
  if (route.kind === 'root') return route
  if (route.kind === 'role-sessions') return { kind: 'root', tab: 'roles' }
  if (route.kind === 'workspace-roles') return { kind: 'root', tab: 'workspaces' }
  if (route.kind === 'workspace-role-sessions') {
    return { kind: 'workspace-roles', workspaceId: route.workspaceId }
  }
  return { kind: 'root', tab: fallbackTab }
}

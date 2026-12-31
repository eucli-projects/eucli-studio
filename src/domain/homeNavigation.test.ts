import { describe, expect, it } from 'vitest'
import {
  defaultHomeRoute,
  homeRouteParent,
  homeRouteRootTab,
  homeRouteSearchScopeKey,
  resolveHomeRoute,
} from './homeNavigation'

const roles = [{ id: 'r1', name: '甲' }, { id: 'r2', name: '乙' }]
const workspaces = [{ id: 'w1', name: '空间一', registeredRoleIds: ['r1'] }]

describe('主页路由与面包屑推导', () => {
  it('默认落在角色顶层，搜索范围键随路由唯一区分', () => {
    expect(defaultHomeRoute()).toEqual({ kind: 'root', tab: 'roles' })
    expect(homeRouteSearchScopeKey({ kind: 'root', tab: 'roles' })).not.toBe(
      homeRouteSearchScopeKey({ kind: 'root', tab: 'workspaces' }),
    )
    expect(homeRouteSearchScopeKey({ kind: 'role-sessions', roleId: 'r1' })).toBe('role:r1')
    expect(homeRouteSearchScopeKey({ kind: 'workspace-role-sessions', workspaceId: 'w1', roleId: 'r1' })).toBe(
      'ws:w1:role:r1',
    )
  })

  it('已删除角色或工作区会自动退回最近有效祖先层级', () => {
    expect(resolveHomeRoute({ kind: 'role-sessions', roleId: 'missing' }, roles, workspaces)).toEqual({
      kind: 'root',
      tab: 'roles',
    })
    expect(resolveHomeRoute({ kind: 'workspace-roles', workspaceId: 'missing' }, roles, workspaces)).toEqual({
      kind: 'root',
      tab: 'workspaces',
    })
    // r2 未注册到 w1，退回到 w1 的角色层级
    expect(
      resolveHomeRoute({ kind: 'workspace-role-sessions', workspaceId: 'w1', roleId: 'r2' }, roles, workspaces),
    ).toEqual({
      kind: 'workspace-roles',
      workspaceId: 'w1',
    })
    // 有效组合原样保留
    expect(
      resolveHomeRoute({ kind: 'workspace-role-sessions', workspaceId: 'w1', roleId: 'r1' }, roles, workspaces),
    ).toEqual({
      kind: 'workspace-role-sessions',
      workspaceId: 'w1',
      roleId: 'r1',
    })
  })

  it('返回上一级沿面包屑层级逐层回退', () => {
    expect(homeRouteParent({ kind: 'workspace-role-sessions', workspaceId: 'w1', roleId: 'r1' })).toEqual({
      kind: 'workspace-roles',
      workspaceId: 'w1',
    })
    expect(homeRouteParent({ kind: 'workspace-roles', workspaceId: 'w1' })).toEqual({
      kind: 'root',
      tab: 'workspaces',
    })
    expect(homeRouteParent({ kind: 'role-sessions', roleId: 'r1' })).toEqual({
      kind: 'root',
      tab: 'roles',
    })
  })

  it('路由归属顶层页签可精确派生', () => {
    expect(homeRouteRootTab({ kind: 'root', tab: 'roles' })).toBe('roles')
    expect(homeRouteRootTab({ kind: 'role-sessions', roleId: 'r1' })).toBe('roles')
    expect(homeRouteRootTab({ kind: 'root', tab: 'workspaces' })).toBe('workspaces')
    expect(homeRouteRootTab({ kind: 'workspace-roles', workspaceId: 'w1' })).toBe('workspaces')
    expect(homeRouteRootTab({ kind: 'workspace-role-sessions', workspaceId: 'w1', roleId: 'r1' })).toBe('workspaces')
  })
})

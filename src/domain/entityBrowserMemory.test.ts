import { beforeEach, describe, expect, it } from 'vitest'
import {
  getRememberedEntityRoute,
  getRememberedEntitySearch,
  rememberEntityRoute,
  rememberEntitySearch,
  resetEntityBrowserMemory,
} from './entityBrowserMemory'

describe('角色与工作区浏览模态窗内存缓存（entityBrowserMemory）', () => {
  beforeEach(() => {
    resetEntityBrowserMemory()
  })

  it('初始状态分别指向角色顶层与工作区顶层，且搜索词为空', () => {
    expect(getRememberedEntityRoute('roles')).toEqual({ kind: 'root', tab: 'roles' })
    expect(getRememberedEntityRoute('workspaces')).toEqual({ kind: 'root', tab: 'workspaces' })
    expect(getRememberedEntitySearch('root:roles')).toBe('')
  })

  it('角色路径与工作区路径各自独立记忆，互不覆盖', () => {
    rememberEntityRoute({ kind: 'role-sessions', roleId: 'role-architect' })
    rememberEntityRoute({ kind: 'workspace-role-sessions', workspaceId: 'ws-core', roleId: 'role-doc' })

    expect(getRememberedEntityRoute('roles')).toEqual({ kind: 'role-sessions', roleId: 'role-architect' })
    expect(getRememberedEntityRoute('workspaces')).toEqual({
      kind: 'workspace-role-sessions',
      workspaceId: 'ws-core',
      roleId: 'role-doc',
    })

    rememberEntityRoute({ kind: 'workspace-roles', workspaceId: 'ws-lab' })
    expect(getRememberedEntityRoute('workspaces')).toEqual({ kind: 'workspace-roles', workspaceId: 'ws-lab' })
    expect(getRememberedEntityRoute('roles')).toEqual({ kind: 'role-sessions', roleId: 'role-architect' })
  })

  it('按路由范围记忆搜索词，空字符串会清理对应条目', () => {
    rememberEntitySearch('role:role-architect', '分支切换')
    rememberEntitySearch('root:workspaces', '核心')

    expect(getRememberedEntitySearch('role:role-architect')).toBe('分支切换')
    expect(getRememberedEntitySearch('root:workspaces')).toBe('核心')

    rememberEntitySearch('role:role-architect', '')
    expect(getRememberedEntitySearch('role:role-architect')).toBe('')
    expect(getRememberedEntitySearch('root:workspaces')).toBe('核心')
  })

  it('仅存于内存，不触碰浏览器持久化存储，reset 后恢复默认', () => {
    const beforeLocalKeys = typeof localStorage !== 'undefined' ? localStorage.length : 0
    const beforeSessionKeys = typeof sessionStorage !== 'undefined' ? sessionStorage.length : 0

    rememberEntityRoute({ kind: 'role-sessions', roleId: 'role-1' })
    rememberEntitySearch('role:role-1', '测试')

    if (typeof localStorage !== 'undefined') expect(localStorage.length).toBe(beforeLocalKeys)
    if (typeof sessionStorage !== 'undefined') expect(sessionStorage.length).toBe(beforeSessionKeys)

    resetEntityBrowserMemory()
    expect(getRememberedEntityRoute('roles')).toEqual({ kind: 'root', tab: 'roles' })
    expect(getRememberedEntityRoute('workspaces')).toEqual({ kind: 'root', tab: 'workspaces' })
    expect(getRememberedEntitySearch('role:role-1')).toBe('')
  })
})

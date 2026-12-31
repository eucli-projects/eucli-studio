import { defaultHomeRoute, homeRouteRootTab, type HomeRootTab, type HomeRoute } from './homeNavigation'

// 角色 / 工作区浏览模态窗的内存缓存：
// 仅在当前进程/页面生命周期内有效，绝不落盘或写入浏览器存储。
// 角色与工作区两套入口各自独立记住上次停靠的层级与对应路由下的搜索词，
// 失焦关闭后再次打开对应按钮，直接回到离开前的位置。

type EntityBrowserMemoryState = {
  routesByTab: Record<HomeRootTab, HomeRoute>
  searchByScope: Record<string, string>
}

function createMemory(): EntityBrowserMemoryState {
  return {
    routesByTab: {
      roles: defaultHomeRoute('roles'),
      workspaces: defaultHomeRoute('workspaces'),
    },
    searchByScope: {},
  }
}

let memory = createMemory()

export function getRememberedEntityRoute(tab: HomeRootTab): HomeRoute {
  const key: HomeRootTab = tab === 'workspaces' ? 'workspaces' : 'roles'
  return memory.routesByTab[key]
}

export function rememberEntityRoute(route: HomeRoute): void {
  const tab = homeRouteRootTab(route)
  memory.routesByTab[tab] = route
}

export function getRememberedEntitySearch(scopeKey: string): string {
  if (!scopeKey) return ''
  return memory.searchByScope[scopeKey] || ''
}

export function rememberEntitySearch(scopeKey: string, text: string): void {
  if (!scopeKey) return
  if (!text) {
    delete memory.searchByScope[scopeKey]
    return
  }
  memory.searchByScope[scopeKey] = text
}

export function resetEntityBrowserMemory(): void {
  memory = createMemory()
}

export function createLibraryActions(deps: {
  refreshHookPromptLibrary: (force?: boolean) => Promise<any>
  persistHookPromptLibrary: (library: any) => Promise<any>
  reorderHookPromptPresetOrder: (presetIds: string[]) => Promise<any>
  refreshPlaceholderLibrary: (force?: boolean) => Promise<any>
  persistPlaceholderLibrary: (library: any) => Promise<any>
  reorderPlaceholders: (names: string[]) => Promise<any>
  refreshPlaceholderPreview: (value: any) => Promise<any>
  refreshPlaceholderDependencyTree: (name: any) => Promise<any>
  loadRolePlaceholderDependencyTree: (rootName: any, text: any) => Promise<any>
  refreshSystemPlugins: (force?: boolean) => Promise<any>
  moveSystemPlugin: (activeId: string, overId: string, position: string) => Promise<any>
  openSystemPlugin: (pluginId: any) => Promise<any>
  saveSystemPluginConfig: (pluginId: any, config: any) => Promise<any>
  refreshAvailableSystemPluginPlaceholderInterfaces: () => Promise<any>
  createPlaceholderFromSystemPlugin: (pluginId: any, interfaceId: any) => Promise<any>
  setSystemPluginEnabled: (pluginId: any, enabled: boolean) => Promise<any>
  installSystemPluginAction: (pluginId: any) => Promise<any>
  updateSystemPluginAction: (pluginId: any) => Promise<any>
  importSystemPluginPackage: () => Promise<any>
  importSystemPluginFolder: () => Promise<any>
  cancelSystemPluginInstall: (pluginId: any) => Promise<any>
  syncSystemPluginInstallStates: () => Promise<any>
  setSystemPluginInstallTerminalListener: (listener: ((id: string, state: any) => void) | null) => void
  refreshProviderPlugins: (force?: boolean) => Promise<any>
  moveProviderPlugin: (activeId: string, overId: string, position: string) => Promise<any>
  openProviderPlugin: (pluginId: any) => Promise<any>
  loadProviderPluginDetailCached: (pluginId: any) => Promise<any>
  setProviderPluginEnabled: (pluginId: any, enabled: boolean) => Promise<any>
  installProviderPluginAction: (pluginId: any, onTerminal?: (id: string, state: any) => void) => Promise<any>
  updateProviderPluginAction: (pluginId: any, onTerminal?: (id: string, state: any) => void) => Promise<any>
  importProviderPluginPackage: () => Promise<any>
  importProviderPluginFolder: () => Promise<any>
  cancelProviderPluginInstall: (pluginId: any) => Promise<any>
  syncProviderPluginInstallStates: () => Promise<any>
  setProviderPluginInstallTerminalListener: (listener: ((id: string, state: any) => void) | null) => void
  refreshProviderPluginAuthStatus: (providerId: any) => Promise<any>
  startProviderPluginAuth: (providerId: any, methodId: any, input?: Record<string, any>) => Promise<any>
  pollProviderPluginAuth: (providerId: any, authSessionId?: any) => Promise<any>
  cancelProviderPluginAuth: (providerId: any) => void
  selectProviderPluginAuthAccount: (providerId: any, accountId: any) => Promise<any>
  logoutProviderPluginAuth: (providerId: any, accountId?: any) => Promise<any>
  selectHookPromptForActiveChat: (mode: any, presetId: any) => Promise<any>
}) {
  const { refreshHookPromptLibrary, persistHookPromptLibrary, reorderHookPromptPresetOrder, refreshPlaceholderLibrary, persistPlaceholderLibrary, reorderPlaceholders, refreshPlaceholderPreview, refreshPlaceholderDependencyTree, loadRolePlaceholderDependencyTree, refreshSystemPlugins, moveSystemPlugin, openSystemPlugin, saveSystemPluginConfig, refreshAvailableSystemPluginPlaceholderInterfaces, createPlaceholderFromSystemPlugin, setSystemPluginEnabled, installSystemPluginAction, updateSystemPluginAction, importSystemPluginPackage, importSystemPluginFolder, cancelSystemPluginInstall, syncSystemPluginInstallStates, setSystemPluginInstallTerminalListener, refreshProviderPlugins, moveProviderPlugin, openProviderPlugin, loadProviderPluginDetailCached, setProviderPluginEnabled, installProviderPluginAction, updateProviderPluginAction, importProviderPluginPackage, importProviderPluginFolder, cancelProviderPluginInstall, syncProviderPluginInstallStates, setProviderPluginInstallTerminalListener, refreshProviderPluginAuthStatus, startProviderPluginAuth, pollProviderPluginAuth, cancelProviderPluginAuth, selectProviderPluginAuthAccount, logoutProviderPluginAuth, selectHookPromptForActiveChat } = deps

  return {
    refreshHookPromptLibrary: (force: any) => refreshHookPromptLibrary(!!force),
    saveHookPromptLibrary: (library: any) => persistHookPromptLibrary(library),
    reorderHookPromptPresets: (presetIds: string[]) => reorderHookPromptPresetOrder(presetIds),
    refreshPlaceholderLibrary: (force: any) => refreshPlaceholderLibrary(!!force),
    savePlaceholderLibrary: (library: any) => persistPlaceholderLibrary(library),
    reorderPlaceholders: (names: string[]) => reorderPlaceholders(names),
    previewPlaceholders: (value: any) => refreshPlaceholderPreview(value),
    loadPlaceholderDependencies: (name: any) => refreshPlaceholderDependencyTree(name),
    loadRolePlaceholderDependencyTree: (rootName: any, text: any) => loadRolePlaceholderDependencyTree(rootName, text),
    refreshSystemPlugins: (force: any) => refreshSystemPlugins(!!force),
    moveSystemPlugin: (activeId: string, overId: string, position: string) => moveSystemPlugin(activeId, overId, position),
    openSystemPlugin: (pluginId: any) => openSystemPlugin(pluginId),
    saveSystemPluginConfig: (pluginId: any, config: any) => saveSystemPluginConfig(pluginId, config),
    refreshAvailableSystemPluginPlaceholderInterfaces: () => refreshAvailableSystemPluginPlaceholderInterfaces(),
    createPlaceholderFromSystemPlugin: (pluginId: any, interfaceId: any) => createPlaceholderFromSystemPlugin(pluginId, interfaceId),
    setSystemPluginEnabled: (pluginId: any, enabled: boolean) => setSystemPluginEnabled(pluginId, !!enabled),
    installSystemPlugin: (pluginId: any) => installSystemPluginAction(pluginId),
    updateSystemPlugin: (pluginId: any) => updateSystemPluginAction(pluginId),
    importSystemPluginPackage: () => importSystemPluginPackage(),
    importSystemPluginFolder: () => importSystemPluginFolder(),
    cancelSystemPluginInstall: (pluginId: any) => cancelSystemPluginInstall(pluginId),
    syncSystemPluginInstallStates: () => syncSystemPluginInstallStates(),
    setSystemPluginInstallTerminalListener: (listener: ((id: string, state: any) => void) | null) => setSystemPluginInstallTerminalListener(listener),
    refreshProviderPlugins: (force: any) => refreshProviderPlugins(!!force),
    moveProviderPlugin: (activeId: string, overId: string, position: string) => moveProviderPlugin(activeId, overId, position),
    openProviderPlugin: (pluginId: any) => openProviderPlugin(pluginId),
    loadProviderPluginDetailCached: (pluginId: any) => loadProviderPluginDetailCached(pluginId),
    setProviderPluginEnabled: (pluginId: any, enabled: boolean) => setProviderPluginEnabled(pluginId, !!enabled),
    installProviderPlugin: (pluginId: any, onTerminal?: (id: string, state: any) => void) => installProviderPluginAction(pluginId, onTerminal),
    updateProviderPlugin: (pluginId: any, onTerminal?: (id: string, state: any) => void) => updateProviderPluginAction(pluginId, onTerminal),
    importProviderPluginPackage: () => importProviderPluginPackage(),
    importProviderPluginFolder: () => importProviderPluginFolder(),
    cancelProviderPluginInstall: (pluginId: any) => cancelProviderPluginInstall(pluginId),
    syncProviderPluginInstallStates: () => syncProviderPluginInstallStates(),
    setProviderPluginInstallTerminalListener: (listener: ((id: string, state: any) => void) | null) => setProviderPluginInstallTerminalListener(listener),
    refreshProviderPluginAuthStatus: (providerId: any) => refreshProviderPluginAuthStatus(providerId),
    startProviderPluginAuth: (providerId: any, methodId: any, input?: Record<string, any>) => startProviderPluginAuth(providerId, methodId, input),
    pollProviderPluginAuth: (providerId: any, authSessionId?: any) => pollProviderPluginAuth(providerId, authSessionId),
    cancelProviderPluginAuth: (providerId: any) => cancelProviderPluginAuth(providerId),
    selectProviderPluginAuthAccount: (providerId: any, accountId: any) => selectProviderPluginAuthAccount(providerId, accountId),
    logoutProviderPluginAuth: (providerId: any, accountId?: any) => logoutProviderPluginAuth(providerId, accountId),
    selectHookPromptForActiveChat: (mode: any, presetId: any) => selectHookPromptForActiveChat(mode, presetId),
  }
}

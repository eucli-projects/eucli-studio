import {
  cancelProviderPlugin,
  disableProviderPlugin as disableProviderPluginClient,
  enableProviderPlugin as enableProviderPluginClient,
  installProviderPlugin as installProviderPluginClient,
  loadProviderPlugin,
  loadProviderPluginAuthStatus,
  loadProviderPlugins,
  logoutProviderPluginAuth as logoutProviderPluginAuthClient,
  pollProviderPluginAuth as pollProviderPluginAuthClient,
  selectProviderPluginAuthAccount as selectProviderPluginAuthAccountClient,
  startProviderPluginAuth as startProviderPluginAuthClient,
  updateProviderPlugin as updateProviderPluginClient,
} from './providerPluginClient'
import { providerPluginLocatorId, type ProviderPluginAuthResult } from '../domain/providerPlugin'
import { moveListItemById, type ListMovePosition } from '../domain/listOrdering'
import { saveEntityOrder } from './entityOrderBridge'
import { isArtifactBusy, normalizeArtifactInstallState, normalizeArtifactInstallStateList, type ArtifactInstallState } from '../domain/release'
import { createArtifactInstallTracker, createControlledInterval, type ArtifactInstallStateMap, type ControlledInterval } from './artifactInstallTracker'
import { refreshScopes } from '../domain/uiRefreshScope'
import type { AiChatShowToast } from '../gateway/capabilities'

type InstallTerminalListener = (id: string, state: ArtifactInstallState) => void

const AUTH_POLL_INTERVAL_MS = 2500

export function createProviderPluginController(deps: {
  getState: () => any
  getNetRequest: () => ((req: any) => Promise<any>) | undefined
  pickArchiveFile?: () => Promise<string | null>
  pickArchiveFolder?: () => Promise<string | null>
  importArtifactPackage?: (req: { kind: string; filePath: string }) => Promise<any>
  emitScope: (scope: string) => void
  showToast?: AiChatShowToast
}) {
  const { getState, getNetRequest, emitScope, showToast } = deps
  const notifyProviderPlugins = () => emitScope(refreshScopes.entities('providerPlugins'))
  let installTerminalListener: InstallTerminalListener | null = null
  let pluginMoveSeq = 0
  let disposed = false
  const authPollLoops = new Map<string, ControlledInterval>()
  const authPollInFlight = new Set<string>()

  function requireNetRequest() {
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') throw new Error('业务端请求通道不可用')
    return netRequest
  }

  function currentBox() {
    const state = getState()
    if (!state.providerPlugins || typeof state.providerPlugins !== 'object') {
      state.providerPlugins = {
        loading: false,
        error: '',
        items: [],
        selectedPluginId: '',
        selectedPlugin: null,
        detailsById: {},
        detailLoading: false,
        detailError: '',
        togglingId: '',
        installStates: {},
        authStatusByProvider: {},
        authSessionByProvider: {},
        authBusyByProvider: {},
        authErrorByProvider: {},
      }
    }
    return state.providerPlugins
  }

  function patchBox(patch: Record<string, any>) {
    const state = getState()
    state.providerPlugins = { ...currentBox(), ...patch }
    notifyProviderPlugins()
  }

  function installStates(): ArtifactInstallStateMap {
    const box = currentBox()
    return box.installStates && typeof box.installStates === 'object' ? box.installStates : {}
  }

  function applyInstallState(pluginId: string, state: ArtifactInstallState) {
    patchBox({ installStates: { ...installStates(), [pluginId]: state } })
  }

  const installTracker = createArtifactInstallTracker({
    loadState: async (pluginId) => {
      const netRequest = requireNetRequest()
      const response = await netRequest({ method: 'GET', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/install-state` })
      const status = Number(response?.status || 0)
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
      return normalizeArtifactInstallState(response?.body)
    },
    cancel: async (pluginId) => {
      const netRequest = requireNetRequest()
      return cancelProviderPlugin(netRequest, pluginId)
    },
    loadOperations: async () => {
      const netRequest = requireNetRequest()
      const response = await netRequest({ method: 'GET', path: '/api/artifact-operations' })
      const status = Number(response?.status || 0)
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
      return normalizeArtifactInstallStateList(response?.body).filter((state) => String(state.artifact?.kind || '') === 'provider-plugin')
    },
    getStates: installStates,
    setStates: (states) => {
      patchBox({ installStates: states })
    },
    onTerminal: (pluginId, state) => {
      void refreshProviderPlugins(false).catch(() => null)
      if (state.status === 'failed') {
        showToast?.(`「${pluginId}」安装或更新失败：${state.error.message || '未知原因'}`, { kind: 'error' })
      }
      installTerminalListener?.(pluginId, state)
      notifyProviderPlugins()
    },
  })

  async function refreshProviderPlugins(force?: boolean) {
    const box = currentBox()
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') {
      patchBox({ loading: false, error: '业务端请求通道不可用' })
      return currentBox().items
    }
    if (box.loading && !force) return box.items
    patchBox({ loading: true, error: '' })
    try {
      const items = await loadProviderPlugins(netRequest)
      const currentSelected = String(currentBox().selectedPluginId || '').trim()
      const selectedPluginId = items.some((item) => providerPluginLocatorId(item) === currentSelected)
        ? currentSelected
        : providerPluginLocatorId(items[0] || { id: '', sourceId: '' })
      patchBox({
        loading: false,
        error: '',
        items,
        selectedPluginId,
        selectedPlugin: selectedPluginId ? currentBox().selectedPlugin : null,
        detailsById: {},
      })
      if (selectedPluginId) await openProviderPlugin(selectedPluginId).catch(() => null)
      return items
    } catch (e: any) {
      const message = String(e?.message || e || '加载供应商插件失败')
      patchBox({ loading: false, error: message })
      showToast?.(message, { kind: 'error' })
      return currentBox().items
    }
  }

  async function openProviderPlugin(pluginIdRaw: any) {
    const pluginId = String(pluginIdRaw || '').trim()
    if (!pluginId) return null
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') throw new Error('业务端请求通道不可用')
    patchBox({ selectedPluginId: pluginId, detailLoading: true, detailError: '' })
    try {
      const plugin = await loadProviderPlugin(netRequest, pluginId)
      const prevDetails = currentBox().detailsById && typeof currentBox().detailsById === 'object' ? currentBox().detailsById : {}
      patchBox({
        detailLoading: false,
        detailError: '',
        selectedPlugin: plugin,
        detailsById: { ...prevDetails, [pluginId]: plugin },
      })
      return plugin
    } catch (e: any) {
      const message = String(e?.message || e || '加载供应商插件详情失败')
      patchBox({ detailLoading: false, detailError: message })
      showToast?.(message, { kind: 'error' })
      return null
    }
  }

  async function loadProviderPluginDetailCached(pluginIdRaw: any) {
    const pluginId = String(pluginIdRaw || '').trim()
    if (!pluginId) return null
    const cached = currentBox().detailsById?.[pluginId]
    if (cached && String(cached.status || '').trim() === 'active') return cached
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') return null
    try {
      const plugin = await loadProviderPlugin(netRequest, pluginId)
      const prevDetails = currentBox().detailsById && typeof currentBox().detailsById === 'object' ? currentBox().detailsById : {}
      patchBox({ detailsById: { ...prevDetails, [pluginId]: plugin } })
      return plugin
    } catch {
      return null
    }
  }

  async function setProviderPluginEnabled(pluginIdRaw: any, enabled: boolean) {
    const pluginId = String(pluginIdRaw || '').trim()
    if (!pluginId) return null
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') throw new Error('业务端请求通道不可用')
    patchBox({ togglingId: pluginId })
    try {
      const plugin = enabled
        ? await enableProviderPluginClient(netRequest, pluginId)
        : await disableProviderPluginClient(netRequest, pluginId)
      const box = currentBox()
      const items = (Array.isArray(box.items) ? box.items : []).map((item: any) =>
        providerPluginLocatorId(item) === pluginId ? { ...item, enabled: plugin.enabled !== false } : item,
      )
      const selectedPluginId = String(box.selectedPluginId || '').trim()
      const selectedPlugin = selectedPluginId === pluginId ? plugin : box.selectedPlugin
      const prevDetails = box.detailsById && typeof box.detailsById === 'object' ? box.detailsById : {}
      patchBox({
        togglingId: '',
        items,
        selectedPlugin,
        detailsById: { ...prevDetails, [pluginId]: plugin },
      })
      showToast?.(enabled ? '供应商插件已启用' : '供应商插件已停用', { kind: 'success' })
      return plugin
    } catch (e: any) {
      const message = String(e?.message || e || (enabled ? '启用供应商插件失败' : '停用供应商插件失败'))
      patchBox({ togglingId: '' })
      showToast?.(message, { kind: 'error' })
      throw e
    }
  }

  function installProviderPluginAction(pluginIdRaw: any, onTerminal?: InstallTerminalListener) {
    if (typeof onTerminal === 'function') installTerminalListener = onTerminal
    return startProviderPluginOperation(pluginIdRaw, 'install')
  }

  function updateProviderPluginAction(pluginIdRaw: any, onTerminal?: InstallTerminalListener) {
    if (typeof onTerminal === 'function') installTerminalListener = onTerminal
    return startProviderPluginOperation(pluginIdRaw, 'update')
  }

  async function importProviderPluginSource(picker: (() => Promise<string | null>) | undefined) {
    if (typeof picker !== 'function') {
      showToast?.('当前客户端不支持选择导入来源', { kind: 'error' })
      return null
    }
    if (typeof deps.importArtifactPackage !== 'function') {
      showToast?.('当前客户端不支持导入安装包', { kind: 'error' })
      return null
    }
    let filePath = ''
    try {
      filePath = String((await picker()) || '').trim()
    } catch (e: any) {
      showToast?.(String(e?.message || e || '选择导入来源失败'), { kind: 'error' })
      return null
    }
    if (!filePath) return null
    try {
      const state = normalizeArtifactInstallState(await deps.importArtifactPackage({ kind: 'provider-plugin', filePath }))
      const pluginId = String(state.artifact?.id || '').trim()
      if (pluginId) applyInstallState(pluginId, state)
      if (isArtifactBusy(state)) {
        if (pluginId) installTracker.track(pluginId)
        return state
      }
      if (state.status === 'blocked') {
        showToast?.(`导入被阻止：${state.error.message || '未知原因'}`, { kind: 'error' })
        return state
      }
      await refreshProviderPlugins(true).catch(() => null)
      if (state.status === 'active') showToast?.('供应商插件安装包已导入', { kind: 'success' })
      return state
    } catch (e: any) {
      const message = String(e?.message || e || '供应商插件安装包导入失败')
      showToast?.(message, { kind: 'error' })
      return null
    }
  }

  function importProviderPluginPackage() {
    return importProviderPluginSource(deps.pickArchiveFile)
  }

  function importProviderPluginFolder() {
    return importProviderPluginSource(deps.pickArchiveFolder)
  }

  async function startProviderPluginOperation(pluginIdRaw: any, action: 'install' | 'update') {
    const pluginId = String(pluginIdRaw || '').trim()
    if (!pluginId) return null
    try {
      const netRequest = requireNetRequest()
      const state = action === 'install'
        ? await installProviderPluginClient(netRequest, pluginId)
        : await updateProviderPluginClient(netRequest, pluginId)
      applyInstallState(pluginId, state)
      if (isArtifactBusy(state)) {
        installTracker.track(pluginId)
        return state
      }
      await refreshProviderPlugins(true).catch(() => null)
      return state
    } catch (e: any) {
      const message = String(e?.message || e || (action === 'install' ? '供应商插件安装失败' : '供应商插件更新失败'))
      showToast?.(message, { kind: 'error' })
      return null
    }
  }

  function cancelProviderPluginInstall(pluginIdRaw: any) {
    const pluginId = String(pluginIdRaw || '').trim()
    if (!pluginId) return Promise.resolve(null)
    return installTracker.cancel(pluginId)
  }

  function syncProviderPluginInstallStates() {
    return installTracker.sync()
  }

  function setInstallTerminalListener(listener: InstallTerminalListener | null) {
    installTerminalListener = typeof listener === 'function' ? listener : null
  }

  async function moveProviderPlugin(pluginIdRaw: any, targetPluginIdRaw: any, positionRaw: any) {
    const box = currentBox()
    const items = Array.isArray(box.items) ? box.items : []
    const pluginId = String(pluginIdRaw || '').trim()
    const targetPluginId = String(targetPluginIdRaw || '').trim()
    const position: ListMovePosition = String(positionRaw || '').trim() === 'after' ? 'after' : 'before'
    if (!pluginId || !targetPluginId || pluginId === targetPluginId) return
    const next = moveListItemById(items, (item: any) => providerPluginLocatorId(item), pluginId, targetPluginId, position)
    if (next === items) return
    const seq = ++pluginMoveSeq
    patchBox({ items: next })
    try {
      await saveEntityOrder(requireNetRequest(), 'provider-plugins', next.map((item: any) => providerPluginLocatorId(item)))
    } catch (e: any) {
      if (seq !== pluginMoveSeq) return
      patchBox({ items })
      showToast?.(String(e?.message || e || '供应商插件排序保存失败'), { kind: 'error' })
    }
  }

  // ===== Provider Instance Auth =====

  function stopAuthPoll(providerId: string) {
    const loop = authPollLoops.get(providerId)
    if (loop) {
      loop.stop()
      authPollLoops.delete(providerId)
    }
    authPollInFlight.delete(providerId)
  }

  function setProviderAuthPatch(providerId: string, patch: {
    status?: any
    session?: any
    busy?: boolean
    error?: string
  }) {
    const box = currentBox()
    const next: Record<string, any> = {}
    if ('status' in patch) next.authStatusByProvider = { ...(box.authStatusByProvider || {}), [providerId]: patch.status }
    if ('session' in patch) next.authSessionByProvider = { ...(box.authSessionByProvider || {}), [providerId]: patch.session }
    if ('busy' in patch) next.authBusyByProvider = { ...(box.authBusyByProvider || {}), [providerId]: patch.busy }
    if ('error' in patch) next.authErrorByProvider = { ...(box.authErrorByProvider || {}), [providerId]: patch.error }
    patchBox(next)
  }

  async function refreshProviderPluginAuthStatus(providerIdRaw: any) {
    const providerId = String(providerIdRaw || '').trim()
    if (!providerId) return null
    const netRequest = getNetRequest()
    if (typeof netRequest !== 'function') return null
    setProviderAuthPatch(providerId, { busy: true, error: '' })
    try {
      const status = await loadProviderPluginAuthStatus(netRequest, providerId)
      setProviderAuthPatch(providerId, { busy: false, status, error: '' })
      return status
    } catch (e: any) {
      const message = String(e?.message || e || '查询认证状态失败')
      setProviderAuthPatch(providerId, { busy: false, error: message })
      return null
    }
  }

  function applyAuthResult(providerId: string, result: ProviderPluginAuthResult) {
    if (result.status === 'pending' && result.authSessionId) {
      setProviderAuthPatch(providerId, { busy: false, session: result, error: '' })
      ensureAuthPoll(providerId, result.authSessionId)
      return
    }
    stopAuthPoll(providerId)
    if (result.status === 'completed') {
      setProviderAuthPatch(providerId, {
        busy: false,
        session: null,
        error: '',
        status: {
          authenticated: result.authenticated !== false,
          accountLabel: result.accountLabel,
          methodId: result.methodId,
          expiresAt: result.expiresAt,
          needsReauth: result.needsReauth,
          message: result.message,
          activeAccountId: result.activeAccountId,
          accounts: result.accounts,
        },
      })
      showToast?.(result.message || (result.accountLabel ? `认证成功（${result.accountLabel}）` : '认证成功'), { kind: 'success' })
      void refreshProviderPluginAuthStatus(providerId).catch(() => null)
      return
    }
    const failMessage = result.message || (result.status === 'expired' ? '登录已过期，请重试' : '认证失败')
    setProviderAuthPatch(providerId, { busy: false, session: null, error: failMessage })
    showToast?.(failMessage, { kind: 'error' })
  }

  function ensureAuthPoll(providerId: string, authSessionId: string) {
    stopAuthPoll(providerId)
    if (disposed || !authSessionId) return
    const loop = createControlledInterval(() => {
      void pollProviderPluginAuth(providerId, authSessionId, { silent: true })
    }, AUTH_POLL_INTERVAL_MS)
    authPollLoops.set(providerId, loop)
    loop.start()
  }

  async function startProviderPluginAuth(providerIdRaw: any, methodIdRaw: any, input?: Record<string, any>) {
    const providerId = String(providerIdRaw || '').trim()
    const methodId = String(methodIdRaw || '').trim()
    if (!providerId || !methodId) return null
    stopAuthPoll(providerId)
    setProviderAuthPatch(providerId, { busy: true, error: '' })
    try {
      const result = await startProviderPluginAuthClient(requireNetRequest(), providerId, { methodId, input })
      applyAuthResult(providerId, result)
      return result
    } catch (e: any) {
      const message = String(e?.message || e || '发起认证失败')
      setProviderAuthPatch(providerId, { busy: false, error: message })
      showToast?.(message, { kind: 'error' })
      return null
    }
  }

  async function pollProviderPluginAuth(providerIdRaw: any, authSessionIdRaw?: any, options?: { silent?: boolean }) {
    const providerId = String(providerIdRaw || '').trim()
    if (!providerId || disposed) return null
    const session = currentBox().authSessionByProvider?.[providerId] as ProviderPluginAuthResult | null
    const authSessionId = String(authSessionIdRaw || session?.authSessionId || '').trim()
    if (!authSessionId) return null
    if (authPollInFlight.has(providerId)) return null
    authPollInFlight.add(providerId)
    try {
      const result = await pollProviderPluginAuthClient(requireNetRequest(), providerId, authSessionId)
      if (disposed) return null
      if (result.status === 'pending') {
        setProviderAuthPatch(providerId, {
          session: {
            ...session,
            ...result,
            authSessionId: result.authSessionId || authSessionId,
            verificationUrl: result.verificationUrl || session?.verificationUrl || '',
            userCode: result.userCode || session?.userCode || '',
            instructions: result.instructions || session?.instructions || '',
          },
        })
        return result
      }
      applyAuthResult(providerId, result)
      return result
    } catch (e: any) {
      if (!options?.silent) {
        const message = String(e?.message || e || '检查认证状态失败')
        setProviderAuthPatch(providerId, { error: message })
        showToast?.(message, { kind: 'error' })
      }
      return null
    } finally {
      authPollInFlight.delete(providerId)
    }
  }

  function cancelProviderPluginAuth(providerIdRaw: any) {
    const providerId = String(providerIdRaw || '').trim()
    if (!providerId) return
    stopAuthPoll(providerId)
    setProviderAuthPatch(providerId, { session: null, busy: false })
  }

  async function selectProviderPluginAuthAccount(providerIdRaw: any, accountIdRaw: any) {
    const providerId = String(providerIdRaw || '').trim()
    const accountId = String(accountIdRaw || '').trim()
    if (!providerId || !accountId) return null
    setProviderAuthPatch(providerId, { busy: true, error: '' })
    try {
      const status = await selectProviderPluginAuthAccountClient(requireNetRequest(), providerId, accountId)
      setProviderAuthPatch(providerId, { busy: false, status, error: '' })
      showToast?.(status.accountLabel ? `已切换生效账号：${status.accountLabel}` : '已切换生效账号', { kind: 'success' })
      return status
    } catch (e: any) {
      const message = String(e?.message || e || '切换生效账号失败')
      setProviderAuthPatch(providerId, { busy: false, error: message })
      showToast?.(message, { kind: 'error' })
      return null
    }
  }

  async function logoutProviderPluginAuth(providerIdRaw: any, accountIdRaw?: any) {
    const providerId = String(providerIdRaw || '').trim()
    const accountId = String(accountIdRaw || '').trim()
    if (!providerId) return
    stopAuthPoll(providerId)
    setProviderAuthPatch(providerId, { busy: true, error: '' })
    try {
      const status = await logoutProviderPluginAuthClient(requireNetRequest(), providerId, accountId || undefined)
      setProviderAuthPatch(providerId, {
        busy: false,
        session: null,
        error: '',
        status,
      })
      showToast?.(accountId ? '已退出所选账号' : '已退出登录', { kind: 'success' })
    } catch (e: any) {
      const message = String(e?.message || e || '退出登录失败')
      setProviderAuthPatch(providerId, { busy: false, error: message })
      showToast?.(message, { kind: 'error' })
    }
  }

  function dispose() {
    disposed = true
    for (const loop of authPollLoops.values()) loop.stop()
    authPollLoops.clear()
    authPollInFlight.clear()
    installTracker.dispose()
  }

  return {
    refreshProviderPlugins,
    moveProviderPlugin,
    openProviderPlugin,
    loadProviderPluginDetailCached,
    setProviderPluginEnabled,
    installProviderPluginAction,
    updateProviderPluginAction,
    importProviderPluginPackage,
    importProviderPluginFolder,
    cancelProviderPluginInstall,
    syncProviderPluginInstallStates,
    setInstallTerminalListener,
    refreshProviderPluginAuthStatus,
    startProviderPluginAuth,
    pollProviderPluginAuth,
    cancelProviderPluginAuth,
    selectProviderPluginAuthAccount,
    logoutProviderPluginAuth,
    dispose,
  }
}

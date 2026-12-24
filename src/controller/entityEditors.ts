import { now, uid, clampTemp, normImagePaths } from '../core/utils'
import { looksLikeImageDataUrl } from '../domain/textProcessing'
import { createStateAccessors } from '../state/stateAccessors'
import { activeEbRoleRunCardsForSession } from '../domain/activeRunCards'
import { chatMetaFromChat } from '../domain/chatMeta'
import { writeChatListProjection } from '../domain/chatListProjection'
import { NEW_PROVIDER_ID, NEW_ROLE_ID } from '../domain/constants'
import { emptyRoleToolPolicy, normalizeRoleToolPolicy } from '../domain/toolPolicy'
import { modelCandidateKey, normalizeDefaultCandidateId, normalizeRoleModelCandidates } from '../domain/roleModelCandidates'
import {
  createPendingChatEntry,
  deactivateActivePendingChat,
  registerPendingChat,
} from '../domain/pendingChat'
import { findDeskDraftByPending } from '../domain/deskDrafts'
import type { SessionWriteGuard } from '../storage/sessionWriteGuard'
import { firstChatIdInBox, readActiveChatSelection, writeActiveChatSelection } from '../domain/activeChatSelection'
import { activateComposerDraftForCurrentSession, saveActiveComposerDraftMirror } from '../domain/sessionComposerDrafts'
import type { AiChatShowToast } from '../gateway/capabilities'
import { refreshScopes } from '../domain/uiRefreshScope'
import {
  normalizeProviderApiKeys,
  normalizeProviderConnectionMode,
  normalizeProviderPluginConfig,
  normalizeProviderPluginId,
  normalizeProviderProtocol,
  normalizeProviderRegisteredModels,
  validateProviderRegisteredModels,
} from '../domain/providerEntity'
import { cloneConfigObject } from '../domain/toolConfigDraft'
import { roleMatchesWrite } from '../domain/roleEntity'
import type { EntityAuthorityReader } from './entityAuthority'
import {
  entityWriteFailureMessage,
  reconcileEntityDeleteFailure,
  reconcileEntitySaveFailure,
} from './entityWriteReconcile'
import { reconcileProviderDeleteFailure, reconcileProviderSaveFailure } from './providerWriteReconcile'
import { shouldNotifyEntityDelete, type EntityDeleteOptions } from './entityDeleteNotification'
import { pickShrunkImage } from './pickedImage'

// 头像按 44 像素显示，长边 1024 足够清晰，与工作区图标同一上限。
const AVATAR_MAX_SIDE = 1024

function roleSessionHasActiveRun(state: any, roleId: string, sessionId: string): boolean {
  return activeEbRoleRunCardsForSession(state, roleId, sessionId).length > 0
}

function imageBasename(p: string): string {
  const s = String(p || '')
  const a = s.lastIndexOf('/')
  const b = s.lastIndexOf('\\')
  const i = Math.max(a, b)
  return i >= 0 ? s.slice(i + 1) : s
}

function boxHasChatRef(box: any, chatId: string) {
  if (!chatId) return false
  if (Array.isArray(box?.chatMetas) && box.chatMetas.some((c: any) => String(c?.id || '') === chatId)) return true
  return Array.isArray(box?.chats) && box.chats.some((c: any) => String(c?.id || '') === chatId)
}

export function createEntityEditors(deps: {
  getState: () => any
  save: () => Promise<void>
  saveRoleEntity?: (role: any) => Promise<void>
  removeRoleEntity?: (roleId: any) => Promise<void>
  saveProviderEntity?: (provider: any) => Promise<void>
  removeProviderEntity?: (providerId: any) => Promise<void>
  // 写结果未知时读取后端权威实体：404 / *.not_found 映射为 null，
  // 其他读取失败继续抛出，由对账层标记为结果未确认。
  readProviderEntity?: EntityAuthorityReader
  readRoleEntity?: EntityAuthorityReader
  onOpenProvidersEditor?: () => void
  onOpenPluginProvider?: (providerId: string, pluginId: string) => void
  onLoadProviderPluginDetail?: (pluginId: string) => void
  emitScope: (scope: string) => void
  closeModal: () => void
  showToast?: AiChatShowToast
  pickImageFiles?: (maxCount?: number) => Promise<any[]>
  // 缩图与工作区图标共用同一个通道（canvas 等比缩放），不在模块内自建一份。
  shrinkImageDataUrl: (dataUrl: string, maxSide: number) => Promise<string>
  filesImages: { delete?: (req: any) => Promise<any> }
  ensureChatLoaded?: (rid: string, cid: string) => Promise<any>
  renameRoleChatInStore?: (rid: string, cid: string, title: string) => Promise<void>
  removeChatInStore?: (kind: 'role', targetId: string, chatId: string) => Promise<void>
  setRoleActiveChatSelection?: (roleId: string, chatId: string) => Promise<void>
  removeLoadedChat?: (kind: 'role', targetId: string, chatId: string) => void
  // 删除会话 / 实体时推进代数并作废缓存：删除之前发起的读写不得回填。
  onChatDeleted?: (kind: 'role', targetId: string, chatId: string) => void
  onTargetDeleted?: (kind: 'role', targetId: string) => void
  // 重命名回包也要带代数：期间会话被删除，旧标题不能把会话重新写回列表。
  sessionWrites?: SessionWriteGuard
  cleanupFavoriteRefsForTarget: (kind: string, targetId: string) => void
  cleanupFavoriteRefsForChat: (targetKind: string, targetId: string, roleId: string, chatId: string) => void
}) {
  const { getState, save, saveRoleEntity, removeRoleEntity, saveProviderEntity, removeProviderEntity, readProviderEntity, readRoleEntity, onOpenProvidersEditor, onOpenPluginProvider, onLoadProviderPluginDetail, emitScope, closeModal, showToast, pickImageFiles, shrinkImageDataUrl, filesImages, ensureChatLoaded, renameRoleChatInStore, removeChatInStore, setRoleActiveChatSelection, removeLoadedChat, onChatDeleted, onTargetDeleted, sessionWrites, cleanupFavoriteRefsForTarget, cleanupFavoriteRefsForChat } = deps
  const sa = createStateAccessors({ getState })

  function scrollToBottomSoon() {
    // UI 负责滚动逻辑（React）
  }

  function notifyScopes(scopes: readonly string[]) {
    for (const scope of scopes) {
      if (scope) emitScope(scope)
    }
  }

  function notifyChatSelected(targetId: string, chatId: string) {
    if (!targetId || !chatId) return
    notifyScopes([
      refreshScopes.navigation(),
      refreshScopes.composer(),
      refreshScopes.chatList('role', targetId),
    ])
  }

  function notifyChatLoaded(targetId: string, chatId: string) {
    if (!targetId || !chatId) return
    notifyScopes([
      refreshScopes.session('role', targetId, chatId),
      refreshScopes.chatList('role', targetId),
    ])
  }

  function loadPickedChatInBackground(targetId: string, chatId: string, load?: (targetId: string, chatId: string) => Promise<any>) {
    if (typeof load !== 'function') return
    Promise.resolve()
      .then(() => load(targetId, chatId))
      .then((chat) => {
        const state = getState()
        if (!state.data) return
        const box = state.data.chatsByRole?.[targetId]
        const stillActive = String(box?.activeChatId || '') === chatId
        if (stillActive) notifyChatLoaded(targetId, chatId)
        if (stillActive && chat) scrollToBottomSoon()
      })
      .catch((error: any) => {
        const state = getState()
        const box = state.data?.chatsByRole?.[targetId]
        if (String(box?.activeChatId || '') !== chatId) return
        showToast?.(String(error?.message || error || '会话加载失败'), { kind: 'error' })
        notifyScopes([refreshScopes.session('role', targetId, chatId)])
      })
  }

  // ===== Avatar =====

  async function pickRoleAvatarImage() {
    const state = getState()
    if (state.loading) return
    try {
      const picked = await pickShrunkImage({ pickImageFiles, shrinkImageDataUrl, maxSide: AVATAR_MAX_SIDE })
      if (picked.kind === 'unavailable') return showToast?.('未授权：files.pickImages', { kind: 'error' })
      if (picked.kind === 'cancelled') return showToast?.('未选择图片', { kind: 'error' })
      if (picked.kind === 'invalid') return showToast?.('头像图片无效', { kind: 'error' })
      state.draft.roleAvatarImageCropSrc = picked.dataUrl
      notifyScopes([refreshScopes.uiShell()])
    } catch (e: any) {
      showToast?.(String(e?.message || e || '选择头像失败'), { kind: 'error' })
    }
  }

  function clearRoleAvatarImage() {
    const state = getState()
    state.draft.roleAvatarImage = ''
    state.draft.roleAvatarImageCropSrc = ''
    notifyScopes([refreshScopes.uiShell()])
  }

  // ===== Role CRUD =====

  function populateNewRoleDraft() {
    const state = getState()
    if (!state.data) return false
    const fallbackPid = String(state.data.settings.providers?.[0]?.id || '')

    state.draft.editRoleId = NEW_ROLE_ID
    state.draft.roleName = '新角色'
    state.draft.roleDescription = ''
    state.draft.roleAvatarImage = ''
    state.draft.roleAvatarImageCropSrc = ''
    state.draft.roleSystemPrompt = ''
    state.draft.roleTemperature = '1'
    state.draft.roleTemperatureEnabled = false
    ;(state.draft as any).roleHookPromptPresetId = ''
    state.draft.roleModelCandidates = []
    state.draft.roleDefaultModelCandidateId = ''
    state.draft.roleModelSource = 'provider'
    state.draft.roleProviderId = fallbackPid
    state.draft.roleModelGroupId = ''
    state.draft.roleModelGroupModelId = ''
    state.draft.roleToolPolicy = emptyRoleToolPolicy()
    state.draft.roleToolAddOpen = false
    state.draft.roleToolSearch = ''
    state.draft.roleToolAddSelected = []

    const p = sa.getProvider(fallbackPid)
    const cachedItems = Array.isArray(p?.registeredModels) ? p.registeredModels.map((model: any) => String(model?.id || '')).filter(Boolean) : []
    state.models = { loading: false, error: '', items: cachedItems.slice(0, 300) }
    state.draft.roleModelId = ''
    return true
  }

  function openNewRoleEditor() {
    if (!populateNewRoleDraft()) return
    ;(getState().draft as any).roleEditorInPlace = false
    getState().modal = 'role'
    notifyScopes([refreshScopes.uiShell()])
  }

  function createRole() {
    openNewRoleEditor()
  }

  function openNewRoleEditorInPlace() {
    if (!populateNewRoleDraft()) return
    ;(getState().draft as any).roleEditorInPlace = true
    notifyScopes([refreshScopes.uiShell()])
  }

  function openRoleEditor(roleId: any) {
    if (!populateRoleDraft(roleId)) return
    ;(getState().draft as any).roleEditorInPlace = false
    getState().modal = 'role'
    notifyScopes([refreshScopes.uiShell()])
  }

  function openRoleEditorInPlace(roleId: any) {
    if (!populateRoleDraft(roleId)) return
    ;(getState().draft as any).roleEditorInPlace = true
    notifyScopes([refreshScopes.uiShell()])
  }

  function populateRoleDraft(roleId: any) {
    const state = getState()
    if (!state.data) return false
    const rid = String(roleId || '')
    const role = state.data.roles.find((r: any) => String(r?.id) === rid)
    if (!role) return false
    sa.ensureRoleDefaults(role)

    state.draft.editRoleId = rid
    state.draft.roleName = String(role.name || '')
    state.draft.roleDescription = String(role.description || '')
    state.draft.roleAvatarImage = looksLikeImageDataUrl(role.avatarImage) ? String(role.avatarImage || '') : ''
    state.draft.roleAvatarImageCropSrc = ''
    state.draft.roleSystemPrompt = String(role.systemPrompt || '')
    state.draft.roleTemperature = String(role.temperature ?? 1)
    state.draft.roleTemperatureEnabled = role.temperatureEnabled === true
    ;(state.draft as any).roleHookPromptPresetId = String(role.hookPromptPresetId || '')
    const candidates = normalizeRoleModelCandidates(role.modelCandidates)
    const defaultId = normalizeDefaultCandidateId(role.defaultModelCandidateId, candidates)
    state.draft.roleModelCandidates = candidates
    state.draft.roleDefaultModelCandidateId = defaultId
    const defaultRef = candidates.find((candidate) => modelCandidateKey(candidate) === defaultId) || null
    const modelKind = defaultRef?.kind === 'model_group' ? 'model_group' : 'provider'
    state.draft.roleModelSource = modelKind
    state.draft.roleProviderId = defaultRef?.providerId || ''
    state.draft.roleModelGroupId = defaultRef?.groupId || ''
    state.draft.roleToolPolicy = normalizeRoleToolPolicy(role.toolPolicy)
    state.draft.roleToolAddOpen = false
    state.draft.roleToolSearch = ''
    state.draft.roleToolAddSelected = []
    const curModelId = defaultRef?.modelId || ''

    const p = sa.getProvider(state.draft.roleProviderId)
    const cachedItems = Array.isArray(p?.registeredModels) ? p.registeredModels.map((model: any) => String(model?.id || '')).filter(Boolean) : []
    state.models = { loading: false, error: '', items: cachedItems.slice(0, 300) }

    state.draft.roleModelId = modelKind === 'provider' ? curModelId : ''
    state.draft.roleModelGroupModelId = modelKind === 'model_group' ? curModelId : ''
    return true
  }

  function insertCreatedRole(state: any, role: any) {
    state.data.roles.unshift(role)
    if (!state.data.chatsByRole || typeof state.data.chatsByRole !== 'object') state.data.chatsByRole = {}
    state.data.chatsByRole[role.id] = { activeChatId: '', chatMetas: [], chats: [] }
    state.draft.activeRoleId = role.id
  }

  function finishRoleSave(confirmed: boolean) {
    showToast?.(`角色已保存${confirmed ? '（已通过回读确认）' : ''}`, { kind: 'success' })
    notifyScopes([refreshScopes.entities('roles')])
    closeModal()
  }

  async function saveRoleEditor() {
    const state = getState()
    if (!state.data) return
    const rid = String(state.draft.editRoleId || '')

    const name = String(state.draft.roleName || '').trim() || '未命名角色'
    const description = String(state.draft.roleDescription || '').trim()
    const avatarImage = looksLikeImageDataUrl(state.draft.roleAvatarImage) ? String(state.draft.roleAvatarImage || '') : ''
    const sys = String(state.draft.roleSystemPrompt || '').trim()
    const temperature = clampTemp(state.draft.roleTemperature)
    const temperatureEnabled = state.draft.roleTemperatureEnabled === true
    const hookPromptPresetId = String((state.draft as any).roleHookPromptPresetId || '').trim()
    const candidates = normalizeRoleModelCandidates(state.draft.roleModelCandidates)
    const defaultCandidateId = normalizeDefaultCandidateId(state.draft.roleDefaultModelCandidateId, candidates)

    if (!sys) return showToast?.('请填写角色系统提示词', { kind: 'error' })
    if (!candidates.length) return showToast?.('请至少添加一个候选模型', { kind: 'error' })
    if (!defaultCandidateId) return showToast?.('请选择一个默认模型', { kind: 'error' })
    const toolPolicy = normalizeRoleToolPolicy(state.draft.roleToolPolicy)

    if (rid === NEW_ROLE_ID) {
      const newRid = uid('r')
      const role = {
        id: newRid,
        name,
        description,
        avatarImage,
        systemPrompt: sys,
        temperature,
        temperatureEnabled,
        hookPromptPresetId,
        modelCandidates: candidates,
        defaultModelCandidateId: defaultCandidateId,
        toolPolicy,
        createdAt: now(),
        updatedAt: now(),
      }
      try {
        if (typeof saveRoleEntity !== 'function') throw new Error('角色保存通道不可用')
        await saveRoleEntity(role)
        insertCreatedRole(state, role)
        finishRoleSave(false)
      } catch (e: any) {
        const outcome = await reconcileEntitySaveFailure({
          error: e,
          entityId: role.id,
          intended: role,
          readEntity: readRoleEntity,
          matchesWrite: roleMatchesWrite,
        })
        if (outcome === 'applied') {
          insertCreatedRole(state, role)
          finishRoleSave(true)
          return
        }
        showToast?.(entityWriteFailureMessage({ action: 'save', outcome, error: e, entityLabel: '角色' }), { kind: 'error' })
        notifyScopes([refreshScopes.entities('roles'), refreshScopes.uiShell()])
      }
      return
    }

    const role = state.data.roles.find((r: any) => String(r?.id) === rid)
    if (!role) return
    const previous = {
      ...role,
      modelCandidates: Array.isArray(role.modelCandidates) ? role.modelCandidates.slice() : role.modelCandidates,
      toolPolicy: normalizeRoleToolPolicy(role.toolPolicy),
    }

    role.name = name
    role.description = description
    role.avatarImage = avatarImage
    role.systemPrompt = sys
    role.temperature = temperature
    role.temperatureEnabled = temperatureEnabled
    role.hookPromptPresetId = hookPromptPresetId
    role.modelCandidates = candidates
    role.defaultModelCandidateId = defaultCandidateId
    role.toolPolicy = toolPolicy
    role.updatedAt = now()

    try {
      await saveRoleEntity?.(role)
      if ((state.draft as any).roleEditorInPlace === true && String(state.draft.editRoleId || '') === rid) {
        populateRoleDraft(rid)
      }
      finishRoleSave(false)
    } catch (e: any) {
      const outcome = await reconcileEntitySaveFailure({
        error: e,
        entityId: rid,
        intended: role,
        readEntity: readRoleEntity,
        matchesWrite: roleMatchesWrite,
      })
      if (outcome === 'applied') {
        // 回读确认后端已是本次写入后的值：本地保留新值，不执行回滚。
        if ((state.draft as any).roleEditorInPlace === true && String(state.draft.editRoleId || '') === rid) {
          populateRoleDraft(rid)
        }
        finishRoleSave(true)
        return
      }
      Object.assign(role, previous)
      showToast?.(entityWriteFailureMessage({ action: 'save', outcome, error: e, entityLabel: '角色' }), { kind: 'error' })
      notifyScopes([refreshScopes.entities('roles'), refreshScopes.uiShell()])
    }
  }

  async function deleteRole(roleId: any, options?: EntityDeleteOptions) {
    const state = getState()
    if (!state.data) return false
    const rid = String(roleId || '')
    if (!rid) return false
    const notify = shouldNotifyEntityDelete(options)
    // 删除动作一开始就换代：服务端删除尚未返回时，在途读写已经在写旧事实。
    onTargetDeleted?.('role', rid)
    const previousRoles = Array.isArray(state.data.roles) ? state.data.roles.slice() : []
    const previousChatsByRole = state.data.chatsByRole && typeof state.data.chatsByRole === 'object' ? { ...state.data.chatsByRole } : {}
    const previousActiveRoleId = String(state.draft.activeRoleId || '')
    const previousActiveTargetKind = String((state.draft as any).activeTargetKind || '')
    state.data.roles = state.data.roles.filter((r: any) => String(r?.id) !== rid)
    if (state.data.chatsByRole && typeof state.data.chatsByRole === 'object') delete state.data.chatsByRole[rid]
    cleanupFavoriteRefsForTarget('role', rid)

    state.draft.activeRoleId = String(state.data.roles[0]?.id || '')
    ;(state.draft as any).activeTargetKind = 'role'
    try {
      await removeRoleEntity?.(rid)
      showToast?.('角色已删除', { kind: 'success' })
      activateComposerDraftForCurrentSession(state)
      if (notify) notifyScopes([refreshScopes.entities('roles'), refreshScopes.navigation(), refreshScopes.uiShell()])
      return true
    } catch (e: any) {
      const outcome = await reconcileEntityDeleteFailure({
        error: e,
        entityId: rid,
        readEntity: readRoleEntity,
      })
      if (outcome === 'applied') {
        // 后端已不存在：删除实际成功，本地保持移除。
        showToast?.('角色已删除（已通过回读确认）', { kind: 'success' })
        activateComposerDraftForCurrentSession(state)
        if (notify) notifyScopes([refreshScopes.entities('roles'), refreshScopes.navigation(), refreshScopes.uiShell()])
        return true
      }
      state.data.roles = previousRoles
      state.data.chatsByRole = previousChatsByRole
      state.draft.activeRoleId = previousActiveRoleId
      ;(state.draft as any).activeTargetKind = previousActiveTargetKind
      showToast?.(entityWriteFailureMessage({ action: 'delete', outcome, error: e, entityLabel: '角色' }), { kind: 'error' })
      activateComposerDraftForCurrentSession(state)
      if (notify) notifyScopes([refreshScopes.entities('roles'), refreshScopes.navigation(), refreshScopes.uiShell()])
      return false
    }
  }

  // ===== Provider CRUD =====

  function openProvidersEditor() {
    const state = getState()
    state.draft.editProviderId = ''
    state.modal = 'providers'
    onOpenProvidersEditor?.()
    notifyScopes([refreshScopes.uiShell()])
  }

  function populateProviderDraft(providerId: any) {
    const state = getState()
    const p = sa.getProvider(providerId)
    if (!p) return false
    const connectionMode = normalizeProviderConnectionMode(p.connectionMode)
    const pluginId = normalizeProviderPluginId(p.pluginId)
    state.draft.editProviderId = String(p.id)
    state.draft.providerName = String(p.name || '')
    state.draft.providerConnectionMode = connectionMode
    state.draft.providerBaseUrl = String(p.baseUrl || '')
    state.draft.providerApiKey = String(p.apiKey || '')
    state.draft.providerProtocol = String(p.protocol || '')
    state.draft.providerApiKeyStrategy = String(p.apiKeyStrategy || '') === 'weighted_random' ? 'weighted_random' : 'sequential'
    state.draft.providerApiKeys = Array.isArray(p.apiKeys) ? p.apiKeys.map((key: any) => ({ ...key })) : []
    if (connectionMode === 'api' && !state.draft.providerApiKeys.length && String(p.apiKey || '').trim()) {
      state.draft.providerApiKeys = [{ id: 'legacy', name: '默认 Key', key: String(p.apiKey || ''), enabled: true, weight: 1 }]
    }
    state.draft.providerPluginId = pluginId
    state.draft.providerPluginConfig = cloneConfigObject(p.pluginConfig)
    state.draft.providerRegisteredModels = Array.isArray(p.registeredModels) ? p.registeredModels.map((model: any) => ({ ...model })) : []
    if (connectionMode === 'provider_plugin') {
      onOpenPluginProvider?.(String(p.id), pluginId)
    }
    return true
  }

  function openProviderInlineEditor(providerId: any) {
    if (!populateProviderDraft(providerId)) return
    notifyScopes([refreshScopes.uiShell()])
  }

  const NEW_PROVIDER_DEFAULT_NAME = '新供应商（OpenAI 兼容）'

  function nextProviderName(state: any, desiredRaw: any, currentName?: any) {
    const desiredName = String(desiredRaw || '').replace(/\s+/g, ' ').trim() || '未命名供应商'
    const used = new Set(
      (state.data?.settings?.providers || [])
        .filter((provider: any) => provider && typeof provider === 'object')
        .map((provider: any) => String(provider.name || ''))
        .filter(Boolean),
    )
    const current = String(currentName || '')
    if (current) used.delete(current)
    let name = desiredName
    if (used.has(name)) {
      let index = 2
      while (used.has(`${desiredName}（${index}）`)) index++
      name = `${desiredName}（${index}）`
    }
    return name
  }

  function readProviderDraft(state: any) {
    const connectionMode = normalizeProviderConnectionMode(state.draft.providerConnectionMode)
    return {
      name: String(state.draft.providerName || ''),
      connectionMode,
      baseUrl: connectionMode === 'api' ? (String(state.draft.providerBaseUrl || '').trim() || 'http://') : '',
      protocol: connectionMode === 'api' ? normalizeProviderProtocol(state.draft.providerProtocol) : '',
      apiKeyStrategy: String(state.draft.providerApiKeyStrategy || '') === 'weighted_random' ? 'weighted_random' : 'sequential',
      apiKeys: connectionMode === 'api' ? normalizeProviderApiKeys(state.draft.providerApiKeys) : [],
      pluginId: connectionMode === 'provider_plugin' ? normalizeProviderPluginId(state.draft.providerPluginId) : '',
      pluginConfig: connectionMode === 'provider_plugin' ? cloneConfigObject(normalizeProviderPluginConfig(state.draft.providerPluginConfig)) : {},
      registeredModels: normalizeProviderRegisteredModels(state.draft.providerRegisteredModels),
    }
  }

  function writeProviderDraft(state: any, values: any) {
    state.draft.providerName = values.name
    state.draft.providerConnectionMode = values.connectionMode
    state.draft.providerBaseUrl = values.baseUrl
    state.draft.providerApiKey = ''
    state.draft.providerProtocol = values.protocol
    state.draft.providerApiKeyStrategy = values.apiKeyStrategy
    state.draft.providerApiKeys = values.apiKeys.map((key: any) => ({ ...key }))
    state.draft.providerPluginId = values.pluginId
    state.draft.providerPluginConfig = cloneConfigObject(values.pluginConfig)
    state.draft.providerRegisteredModels = values.registeredModels.map((model: any) => ({ ...model }))
  }

  async function saveProviderInlineEditor() {
    const state = getState()
    if (!state.data) return
    const pid = String(state.draft.editProviderId || '')
    const isNew = pid === NEW_PROVIDER_ID
    const p = isNew ? null : sa.getProvider(pid)
    if (!isNew && !p) return

    const values = readProviderDraft(state)
    const nextName = nextProviderName(state, values.name, p?.name)

    if (values.connectionMode === 'provider_plugin') {
      if (!values.pluginId) {
        showToast?.('请选择供应商插件', { kind: 'error' })
        notifyScopes([refreshScopes.uiShell()])
        return
      }
    } else {
      if (!values.protocol) {
        showToast?.('请选择供应商协议', { kind: 'error' })
        notifyScopes([refreshScopes.uiShell()])
        return
      }
      if (!values.apiKeys.length) {
        showToast?.('请至少填写一个供应商 Key', { kind: 'error' })
        notifyScopes([refreshScopes.uiShell()])
        return
      }
    }

    // 先校验用户原始草稿，再走 normalize：缺映射的行必须报错，不能被静默过滤。
    const registeredModelsError = validateProviderRegisteredModels(state.draft.providerRegisteredModels)
    if (registeredModelsError) {
      showToast?.(registeredModelsError, { kind: 'error' })
      notifyScopes([refreshScopes.uiShell()])
      return
    }

    if (isNew) {
      const provider = {
        id: uid('p'),
        name: nextName,
        connectionMode: values.connectionMode,
        baseUrl: values.baseUrl,
        apiKey: '',
        protocol: values.protocol,
        apiKeyStrategy: values.apiKeyStrategy,
        apiKeys: values.apiKeys,
        pluginId: values.pluginId,
        pluginConfig: values.pluginConfig,
        registeredModels: values.registeredModels,
        modelsCache: { items: [], fetchedAt: 0 },
      }
      try {
        if (typeof saveProviderEntity !== 'function') throw new Error('供应商保存通道不可用')
        await saveProviderEntity(provider)
        if (!Array.isArray(state.data.settings.providers)) state.data.settings.providers = []
        state.data.settings.providers.unshift(provider)
        state.draft.editProviderId = provider.id
        writeProviderDraft(state, { ...values, name: nextName })
        if (provider.connectionMode === 'provider_plugin') {
          onOpenPluginProvider?.(provider.id, provider.pluginId)
        }
        showToast?.('供应商已保存', { kind: 'success' })
        notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
      } catch (e: any) {
        const outcome = await reconcileProviderSaveFailure({
          error: e,
          providerId: provider.id,
          intended: provider,
          readProvider: readProviderEntity,
        })
        if (outcome === 'applied') {
          if (!Array.isArray(state.data.settings.providers)) state.data.settings.providers = []
          state.data.settings.providers.unshift(provider)
          state.draft.editProviderId = provider.id
          writeProviderDraft(state, { ...values, name: nextName })
          if (provider.connectionMode === 'provider_plugin') {
            onOpenPluginProvider?.(provider.id, provider.pluginId)
          }
          showToast?.('供应商已保存（已通过回读确认）', { kind: 'success' })
          notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
          return
        }
        showToast?.(entityWriteFailureMessage({ action: 'save', outcome, error: e, entityLabel: '供应商' }), { kind: 'error' })
        notifyScopes([refreshScopes.uiShell()])
      }
      return
    }

    const provider = p as any
    const previous = {
      ...provider,
      pluginConfig: cloneConfigObject(provider.pluginConfig),
      modelsCache: provider.modelsCache && typeof provider.modelsCache === 'object' ? { ...provider.modelsCache } : provider.modelsCache,
    }

    try {
      const prevMode = normalizeProviderConnectionMode(previous.connectionMode)
      const connectionChanged =
        prevMode !== values.connectionMode ||
        (values.connectionMode === 'api' && String(previous.baseUrl || '').trim() !== values.baseUrl) ||
        (values.connectionMode === 'provider_plugin' &&
          (normalizeProviderPluginId(previous.pluginId) !== values.pluginId ||
            JSON.stringify(normalizeProviderPluginConfig(previous.pluginConfig)) !== JSON.stringify(values.pluginConfig)))

      provider.name = nextName
      provider.connectionMode = values.connectionMode
      provider.baseUrl = values.baseUrl
      provider.apiKey = ''
      provider.protocol = values.protocol
      provider.apiKeyStrategy = values.apiKeyStrategy
      provider.apiKeys = values.apiKeys
      provider.pluginId = values.pluginId
      provider.pluginConfig = values.pluginConfig
      provider.registeredModels = values.registeredModels
      if (connectionChanged) provider.modelsCache = { items: [], fetchedAt: 0 }
      await saveProviderEntity?.(provider)
      // 保留选中与编辑器：用归一化后的结果回写草稿，避免显示值与已保存值分叉。
      writeProviderDraft(state, { ...values, name: nextName })
      if (provider.connectionMode === 'provider_plugin') {
        onOpenPluginProvider?.(provider.id, provider.pluginId)
      }
      showToast?.('供应商已保存', { kind: 'success' })
      notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
    } catch (e: any) {
      const outcome = await reconcileProviderSaveFailure({
        error: e,
        providerId: pid,
        intended: provider,
        readProvider: readProviderEntity,
      })
      if (outcome === 'applied') {
        // 回读确认后端已是本次写入后的值：本地保留新值，不执行回滚。
        writeProviderDraft(state, { ...values, name: nextName })
        showToast?.('供应商已保存（已通过回读确认）', { kind: 'success' })
        notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
        return
      }
      Object.assign(provider, previous)
      showToast?.(entityWriteFailureMessage({ action: 'save', outcome, error: e, entityLabel: '供应商' }), { kind: 'error' })
      notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
    }
  }

  function createProvider(options?: { connectionMode?: 'api' | 'provider_plugin'; pluginId?: string }) {
    const state = getState()
    if (!state.data) return
    const mode = normalizeProviderConnectionMode(options?.connectionMode)
    const pluginId = mode === 'provider_plugin' ? normalizeProviderPluginId(options?.pluginId) : ''
    const pluginDetail = pluginId ? state.providerPlugins?.detailsById?.[pluginId] : null
    const pluginSummary = pluginId && Array.isArray(state.providerPlugins?.items)
      ? state.providerPlugins.items.find((item: any) => String(item?.id || item?.sourceId || '').trim() === pluginId)
      : null
    const desiredName = mode === 'provider_plugin'
      ? String(pluginDetail?.name || pluginSummary?.name || pluginId || '新插件供应商')
      : NEW_PROVIDER_DEFAULT_NAME
    state.draft.editProviderId = NEW_PROVIDER_ID
    state.draft.providerName = nextProviderName(state, desiredName)
    state.draft.providerConnectionMode = mode
    state.draft.providerBaseUrl = mode === 'api' ? 'http://' : ''
    state.draft.providerApiKey = ''
    state.draft.providerProtocol = ''
    state.draft.providerApiKeyStrategy = 'sequential'
    state.draft.providerApiKeys = []
    state.draft.providerPluginId = pluginId
    state.draft.providerPluginConfig = pluginDetail?.defaultConfig ? cloneConfigObject(pluginDetail.defaultConfig) : {}
    state.draft.providerRegisteredModels = []
    if (pluginId) onLoadProviderPluginDetail?.(pluginId)
    notifyScopes([refreshScopes.uiShell()])
  }

  async function deleteProvider(providerId: any, options?: EntityDeleteOptions) {
    const state = getState()
    if (!state.data) return false
    const pid = String(providerId || '')
    if (!pid) return false
    const notify = shouldNotifyEntityDelete(options)
    if (pid === NEW_PROVIDER_ID) {
      state.draft.editProviderId = ''
      if (notify) notifyScopes([refreshScopes.uiShell()])
      return true
    }
    if (state.data.settings.providers.length <= 1) {
      showToast?.('至少保留一个供应商', { kind: 'error' })
      return false
    }

    const previousProviders = Array.isArray(state.data.settings.providers) ? state.data.settings.providers.slice() : []
    state.data.settings.providers = state.data.settings.providers.filter((p: any) => String(p?.id) !== pid)

    try {
      await removeProviderEntity?.(pid)
      showToast?.('供应商已删除', { kind: 'success' })
      if (notify) notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
      return true
    } catch (e: any) {
      const outcome = await reconcileProviderDeleteFailure({
        error: e,
        providerId: pid,
        readProvider: readProviderEntity,
      })
      if (outcome === 'applied') {
        // 后端已不存在：删除实际成功，本地保持移除。
        showToast?.('供应商已删除（已通过回读确认）', { kind: 'success' })
        if (notify) notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
        return true
      }
      state.data.settings.providers = previousProviders
      showToast?.(entityWriteFailureMessage({ action: 'delete', outcome, error: e, entityLabel: '供应商' }), { kind: 'error' })
      if (notify) notifyScopes([refreshScopes.entities('providers'), refreshScopes.uiShell()])
      return false
    }
  }

  // ===== Create chat for role =====

  function createChatForRole(roleIdRaw: any) {
    const state = getState()
    const rid = String(roleIdRaw || '').trim()
    const role = sa.getRoleById(rid)
    if (!role) return showToast?.('请先选择角色', { kind: 'error' })
    const pending = createPendingChatEntry('role', rid, '新聊天')
    if (!pending) return
    saveActiveComposerDraftMirror(state)
    ;(state.draft as any).activeTargetKind = 'role'
    state.draft.activeRoleId = rid
    sa.ensureChatsBoxBare(rid)
    registerPendingChat(state, pending, { activate: true })
    state.branchDraft = null
    state.sideTab = 'chats'
    activateComposerDraftForCurrentSession(state)
    notifyScopes([refreshScopes.navigation(), refreshScopes.composer(), refreshScopes.chatList('role', rid)])
    scrollToBottomSoon()
    return {
      pendingChatId: String(pending.chat.id || ''),
      targetKind: 'role' as const,
      targetId: rid,
      roleId: rid,
      title: String(pending.chat.title || ''),
    }
  }

  function createChatForActiveRole() {
    const role = sa.activeRole()
    if (!role) return showToast?.('请先选择角色', { kind: 'error' })
    return createChatForRole(role.id)
  }

  async function createChatForActiveTarget() {
    return createChatForActiveRole()
  }

  // ===== Pick chat for active =====

  async function pickChatForActiveRole(chatId: any) {
    const state = getState()
    const role = sa.activeRole()
    if (!role || !state.data) return
    const targetId = String(role.id || '')
    saveActiveComposerDraftMirror(state)
    deactivateActivePendingChat(state, { retainIds: (id) => !!findDeskDraftByPending(id) })
    const box = sa.ensureChatsBoxBare(targetId)
    if (!box) return
    const cid = String(chatId || '')
    if (!boxHasChatRef(box, cid)) return
    writeActiveChatSelection(box, cid)
    activateComposerDraftForCurrentSession(state)
    ;(setRoleActiveChatSelection?.(targetId, cid) || save()).catch(() => {})
    notifyChatSelected(targetId, cid)
    scrollToBottomSoon()
    loadPickedChatInBackground(targetId, cid, ensureChatLoaded)
  }

  function pickChatForActiveTarget(chatId: any) {
    return pickChatForActiveRole(chatId)
  }

  // ===== Rename =====

  async function renameChatTitle(roleId: any, chatId: any, title: any) {
    const state = getState()
    if (!state.data) return false
    const rid = String(roleId || '')
    const cid = String(chatId || '')
    if (!rid || !cid) return false

    const box = sa.ensureChatsBoxBare(rid)
    if (!box) return false
    let t = String(title ?? '').replace(/\s+/g, ' ').trim()
    if (t.length > 80) t = t.slice(0, 80).trim()
    t = t || '新聊天'
    const writeToken = sessionWrites?.capture('role', rid, cid) || null

    try {
      if (typeof renameRoleChatInStore !== 'function') throw new Error('会话标题保存通道不可用')
      await renameRoleChatInStore(rid, cid, t)
      if (sessionWrites && !sessionWrites.isCurrent(writeToken)) return false
    } catch (e: any) {
      showToast?.(String(e?.message || e || '会话标题保存失败'), { kind: 'error' })
    notifyScopes([refreshScopes.chatList('role', rid)])
      return false
    }

    const chats = Array.isArray(box.chats) ? box.chats : []
    const chat = chats.find((c: any) => String(c?.id) === cid) || null
    if (chat) {
      chat.title = t
      chat.updatedAt = now()
      writeChatListProjection(box, { kind: 'upsertMeta', meta: chatMetaFromChat(chat, '新聊天'), fallbackTitle: '新聊天' })
    } else {
      const old = Array.isArray(box.chatMetas) ? box.chatMetas.find((m: any) => String(m?.id || '') === cid) : null
      writeChatListProjection(box, {
        kind: 'upsertMeta',
        fallbackTitle: '新聊天',
        meta: {
          id: cid,
          title: t,
          createdAt: Number(old?.createdAt || now()),
          updatedAt: now(),
          lastMessagePreview: String(old?.lastMessagePreview || ''),
          messageCount: Number(old?.messageCount || 0),
          hasPending: !!old?.hasPending,
        },
      })
    }

    notifyScopes([refreshScopes.chatList('role', rid)])
    return true
  }

  // ===== Image path collection =====

  function collectChatImagePathSet(chat: any): Set<string> {
    const out = new Set<string>()
    const msgs = Array.isArray(chat?.messages) ? chat.messages : []
    for (const m of msgs) {
      const paths = normImagePaths(m?.images).concat(normImagePaths(m?.toolImages))
      for (const p of paths) {
        const s = String(p || '').trim()
        if (s) out.add(s)
      }
    }
    return out
  }

  function collectOtherChatsImagePathSet(excludeRoleId: string, excludeChatId: string): Set<string> {
    const state = getState()
    const out = new Set<string>()
    if (!state.data) return out
    const byRole: Record<string, any> = state.data.chatsByRole && typeof state.data.chatsByRole === 'object' ? (state.data.chatsByRole as any) : {}
    for (const [rid, box] of Object.entries(byRole)) {
      const chats = Array.isArray((box as any)?.chats) ? (box as any).chats : []
      for (const c of chats) {
        const cid = String((c as any)?.id || '')
        if (String(rid) === String(excludeRoleId || '') && cid === String(excludeChatId || '')) continue
        const paths = collectChatImagePathSet(c)
        for (const p of paths) {
          out.add(p)
          const base = imageBasename(p)
          if (base && base !== p) out.add(base)
        }
      }
    }
    return out
  }

  // ===== Delete chat & images =====

  async function deleteChatImages(paths: string[]): Promise<void> {
    const list = Array.isArray(paths) ? paths : []
    if (!list.length) return
    if (typeof filesImages?.delete !== 'function') return
    for (const p of list) {
      const path = String(p || '').trim()
      if (!path) continue
      await filesImages.delete({ scope: 'data', path }).catch(() => {})
    }
  }

  function deleteChatForRole(roleId: any, chatId: any) {
    const state = getState()
    if (!state.data) return
    const rid = String(roleId || '')
    const cid = String(chatId || '')
    if (!rid || !cid) return

    const box = sa.ensureChatsBoxBare(rid)
    if (!box) return
    if (roleSessionHasActiveRun(state, rid, cid)) return showToast?.('该会话有真实运行中的任务，不能删除', { kind: 'error' })

    // 先换代再删本地：在途正文 / 窗口 / 索引读取落地时都会被判成旧代。
    onChatDeleted?.('role', rid, cid)
    writeChatListProjection(box, { kind: 'remove', chatId: cid, fallbackTitle: '新聊天' })
    cleanupFavoriteRefsForChat('role', rid, '', cid)
    if (readActiveChatSelection(box) === cid) writeActiveChatSelection(box, firstChatIdInBox(box))

    removeLoadedChat?.('role', rid, cid)
    void removeChatInStore?.('role', rid, cid).catch(() => {})
    void (setRoleActiveChatSelection?.(rid, readActiveChatSelection(box)) || save()).catch(() => {})
    activateComposerDraftForCurrentSession(state)
    notifyScopes([refreshScopes.navigation(), refreshScopes.chatList('role', rid)])
  }

  return {
    pickRoleAvatarImage,
    clearRoleAvatarImage,
    openNewRoleEditor,
    openNewRoleEditorInPlace,
    createRole,
    openRoleEditor,
    openRoleEditorInPlace,
    saveRoleEditor,
    deleteRole,
    openProvidersEditor,
    openProviderInlineEditor,
    saveProviderInlineEditor,
    createProvider,
    deleteProvider,
    createChatForRole,
    createChatForActiveRole,
    createChatForActiveTarget,
    pickChatForActiveRole,
    pickChatForActiveTarget,
    renameChatTitle,
    collectChatImagePathSet,
    collectOtherChatsImagePathSet,
    deleteChatImages,
    deleteChatForRole,
  }
}

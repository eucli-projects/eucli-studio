import { now, uid } from '../core/utils'
import { NEW_WORKSPACE_ID } from '../domain/constants'
import { activateComposerDraftForCurrentSession } from '../domain/sessionComposerDrafts'
import { workspaceRegisteredRoleIds } from '../domain/workspaceRoleScope'
import { normalizeWorkspaceRoleIds, workspaceMatchesWrite } from '../domain/workspaceEntity'
import { normalizeWorkspaceDirectoryHealth } from '../domain/workspaceHealth'
import { parseWorkspaceRoleTargetId } from '../domain/workspaceRoleTarget'
import type { AiChatShowToast } from '../gateway/capabilities'
import { refreshScopes } from '../domain/uiRefreshScope'
import type { EntityAuthorityReader } from './entityAuthority'
import { shouldNotifyEntityDelete, type EntityDeleteOptions } from './entityDeleteNotification'
import {
  entityWriteFailureMessage,
  reconcileEntityDeleteFailure,
  reconcileEntitySaveFailure,
} from './entityWriteReconcile'
import {
  deleteWorkspace,
  deleteWorkspaceIcon,
  previewWorkspacePrompt,
  saveWorkspace,
  saveWorkspaceIcon,
  type UiWorkspace,
} from './workspaceBridge'
import {
  parseWorkspaceIconBaseline,
  sameWorkspaceIcon,
  workspaceIconBaseline,
  workspaceIconFromDraft,
  type UiWorkspaceIcon,
} from '../domain/workspaceIcon'
import { pickShrunkImage } from './pickedImage'

// 工作区图标的缩放上限与角色头像一致：图标按 44~64 像素显示，长边 1024 足够清晰。
const WORKSPACE_ICON_MAX_SIDE = 1024

function text(value: unknown) {
  return String(value || '').trim()
}

export function workspaceDraftDirectories(raw: unknown) {
  const list = Array.isArray(raw) ? raw : []
  return list.map((item) => {
    const box = item && typeof item === 'object' ? (item as any) : {}
    const health = normalizeWorkspaceDirectoryHealth(box.health)
    return {
      path: text(box.path),
      alias: text(box.alias),
      description: text(box.description),
      ...(health ? { health } : {}),
    }
  })
}

export function ensureWorkspaceRoots(state: any) {
  if (!state?.data) return null
  if (!Array.isArray((state.data as any).workspaces)) (state.data as any).workspaces = []
  if (!(state.data as any).chatsByWorkspace || typeof (state.data as any).chatsByWorkspace !== 'object') {
    ;(state.data as any).chatsByWorkspace = {}
  }
  if (!state.data.ui || typeof state.data.ui !== 'object') state.data.ui = {}
  return state.data
}

function workspaceDraft(state: any): UiWorkspace {
  const editWorkspaceId = text((state.draft as any)?.editWorkspaceId)
  const existing = (Array.isArray((state.data as any)?.workspaces) ? (state.data as any).workspaces : []).find((workspace: any) => text(workspace?.id) === editWorkspaceId) || null
  return {
    id: editWorkspaceId,
    name: text((state.draft as any)?.workspaceName) || '未命名工作区',
    description: String((state.draft as any)?.workspaceDescription ?? ''),
    directories: workspaceDraftDirectories((state.draft as any)?.workspaceDirectories).filter((directory) => directory.path || directory.alias || directory.description),
    prompt: String((state.draft as any)?.workspacePrompt ?? ''),
    registeredRoleIds: normalizeWorkspaceRoleIds((state.draft as any)?.workspaceRegisteredRoleIds),
    actualPrompt: '',
    createdAt: Number(existing?.createdAt || now()),
    updatedAt: now(),
  }
}

export function createWorkspaceEditorOperations(deps: {
  getState: () => any
  requireNetRequest: () => (req: any) => Promise<any>
  readWorkspaceEntity?: EntityAuthorityReader
  notifyScopes: (scopes: readonly string[]) => void
  notifyWorkspaceActivated: (workspaceId: string, options?: { notifyTarget?: boolean }) => void
  activateWorkspaceTarget: (state: any, workspaceIdRaw: unknown, roleIdRaw?: unknown) => void
  refreshWorkspaces: (preferredWorkspaceId?: string) => Promise<UiWorkspace[]>
  bumpWorkspaceListSeq: () => void
  closeModal: () => void
  saveMeta: () => Promise<void>
  showToast?: AiChatShowToast
  onWorkspaceDeleted?: (workspaceId: string) => void
  cleanupFavoriteRefsForTarget?: (targetKind: string, targetId: string) => void
  pickImageFiles?: (maxCount?: number) => Promise<any[]>
  shrinkImageDataUrl: (dataUrl: string, maxSide: number) => Promise<string>
}) {
  const {
    getState,
    requireNetRequest,
    readWorkspaceEntity,
    notifyScopes,
    notifyWorkspaceActivated,
    activateWorkspaceTarget,
    refreshWorkspaces,
    bumpWorkspaceListSeq,
    closeModal,
    saveMeta,
    showToast,
    onWorkspaceDeleted,
    cleanupFavoriteRefsForTarget,
    pickImageFiles,
    shrinkImageDataUrl,
  } = deps

  function markWorkspacePromptPreviewStale() {
    const state = getState()
    if (!state?.draft) return
    ;(state.draft as any).workspaceActualPromptStale = true
    ;(state.draft as any).workspaceActualPromptError = ''
  }

  async function refreshWorkspacePromptPreview() {
    const state = getState()
    if (!state?.data) return ''
    ;(state.draft as any).workspaceActualPromptLoading = true
    ;(state.draft as any).workspaceActualPromptError = ''
    notifyScopes([refreshScopes.uiShell()])
    try {
      const actualPrompt = await previewWorkspacePrompt(requireNetRequest(), workspaceDraft(state))
      ;(state.draft as any).workspaceActualPrompt = actualPrompt
      ;(state.draft as any).workspaceActualPromptStale = false
      return actualPrompt
    } catch (e: any) {
      const message = String(e?.message || e || '实际提示词生成失败')
      ;(state.draft as any).workspaceActualPromptError = message
      showToast?.(message, { kind: 'error' })
      return ''
    } finally {
      ;(state.draft as any).workspaceActualPromptLoading = false
      notifyScopes([refreshScopes.uiShell()])
    }
  }

  // ===== 身份图标 =====
  // 草稿里的图标只有三份载体字段：kind / SVG 源码 / 图像 data URL。
  // 基线记录打开编辑器时的图标，保存时按「当前 vs 基线」决定不写 / 写入 / 删除。
  function applyWorkspaceIconDraft(state: any, icon: UiWorkspaceIcon | null) {
    state.draft.workspaceIconKind = icon ? icon.kind : ''
    state.draft.workspaceIconSvg = icon ? icon.svg : ''
    state.draft.workspaceIconDataUrl = icon ? icon.dataUrl : ''
    state.draft.workspaceIconInitial = workspaceIconBaseline(icon)
  }

  function workspaceIconDraft(state: any): UiWorkspaceIcon | null {
    return workspaceIconFromDraft(
      state.draft?.workspaceIconKind,
      state.draft?.workspaceIconSvg,
      state.draft?.workspaceIconDataUrl,
    )
  }

  function populateNewWorkspaceDraft() {
    const state = getState()
    if (!state?.data) return false
    ;(state.draft as any).editWorkspaceId = NEW_WORKSPACE_ID
    ;(state.draft as any).workspaceName = '新工作区'
    ;(state.draft as any).workspaceDescription = ''
    ;(state.draft as any).workspacePrompt = ''
    ;(state.draft as any).workspaceDirectories = [{ path: '', alias: '', description: '' }]
    ;(state.draft as any).workspaceRegisteredRoleIds = []
    ;(state.draft as any).workspaceActualPrompt = ''
    ;(state.draft as any).workspaceActualPromptLoading = false
    ;(state.draft as any).workspaceActualPromptStale = true
    ;(state.draft as any).workspaceActualPromptError = ''
    applyWorkspaceIconDraft(state, null)
    return true
  }

  function populateWorkspaceDraft(workspaceIdRaw: unknown) {
    const state = getState()
    if (!state?.data) return false
    const workspaceId = text(workspaceIdRaw)
    const workspace = (Array.isArray((state.data as any).workspaces) ? (state.data as any).workspaces : []).find((item: any) => text(item?.id) === workspaceId) || null
    if (!workspace) return false
    ;(state.draft as any).editWorkspaceId = workspaceId
    ;(state.draft as any).workspaceName = text(workspace.name)
    ;(state.draft as any).workspaceDescription = String(workspace.description ?? '')
    ;(state.draft as any).workspacePrompt = String(workspace.prompt ?? '')
    ;(state.draft as any).workspaceDirectories = workspace.directories?.length
      ? workspaceDraftDirectories(workspace.directories)
      : [{ path: '', alias: '', description: '' }]
    ;(state.draft as any).workspaceRegisteredRoleIds = workspaceRegisteredRoleIds(workspace)
    ;(state.draft as any).workspaceActualPrompt = String(workspace.actualPrompt ?? '')
    ;(state.draft as any).workspaceActualPromptLoading = false
    ;(state.draft as any).workspaceActualPromptStale = false
    ;(state.draft as any).workspaceActualPromptError = ''
    applyWorkspaceIconDraft(state, workspace.icon || null)
    return true
  }

  function openNewWorkspaceEditor() {
    if (!populateNewWorkspaceDraft()) return
    ;(getState().draft as any).workspaceEditorInPlace = false
    getState().modal = 'workspace'
    notifyScopes([refreshScopes.uiShell()])
    void refreshWorkspacePromptPreview().catch(() => null)
  }

  function openNewWorkspaceEditorInPlace() {
    if (!populateNewWorkspaceDraft()) return
    ;(getState().draft as any).workspaceEditorInPlace = true
    notifyScopes([refreshScopes.uiShell()])
    void refreshWorkspacePromptPreview().catch(() => null)
  }

  function openWorkspaceEditor(workspaceIdRaw: unknown) {
    if (!populateWorkspaceDraft(workspaceIdRaw)) return
    ;(getState().draft as any).workspaceEditorInPlace = false
    getState().modal = 'workspace'
    notifyScopes([refreshScopes.uiShell()])
  }

  function openWorkspaceEditorInPlace(workspaceIdRaw: unknown) {
    if (!populateWorkspaceDraft(workspaceIdRaw)) return
    ;(getState().draft as any).workspaceEditorInPlace = true
    notifyScopes([refreshScopes.uiShell()])
  }

  function setWorkspaceIconSvg(valueRaw: unknown) {
    const state = getState()
    if (!state?.draft) return
    const svg = String(valueRaw ?? '')
    state.draft.workspaceIconSvg = svg
    state.draft.workspaceIconKind = svg.trim() ? 'svg' : ''
    state.draft.workspaceIconDataUrl = ''
    notifyScopes([refreshScopes.uiShell()])
  }

  async function pickWorkspaceIconImage() {
    const state = getState()
    if (!state?.draft) return
    try {
      const picked = await pickShrunkImage({ pickImageFiles, shrinkImageDataUrl, maxSide: WORKSPACE_ICON_MAX_SIDE })
      if (picked.kind === 'unavailable') return showToast?.('未授权：files.pickImages', { kind: 'error' })
      if (picked.kind === 'cancelled') return showToast?.('未选择图片', { kind: 'error' })
      if (picked.kind === 'invalid') return showToast?.('图片无效', { kind: 'error' })
      state.draft.workspaceIconKind = 'image'
      state.draft.workspaceIconDataUrl = picked.dataUrl
      state.draft.workspaceIconSvg = ''
      notifyScopes([refreshScopes.uiShell()])
    } catch (e: any) {
      showToast?.(String(e?.message || e || '选择图标失败'), { kind: 'error' })
    }
  }

  function clearWorkspaceIcon() {
    const state = getState()
    if (!state?.draft) return
    state.draft.workspaceIconKind = ''
    state.draft.workspaceIconSvg = ''
    state.draft.workspaceIconDataUrl = ''
    notifyScopes([refreshScopes.uiShell()])
  }

  async function syncWorkspaceIcon(workspaceId: string): Promise<boolean> {
    const state = getState()
    const next = workspaceIconDraft(state)
    const initial = parseWorkspaceIconBaseline(state.draft?.workspaceIconInitial)
    if (sameWorkspaceIcon(next, initial)) return true
    try {
      const request = requireNetRequest()
      if (!next) await deleteWorkspaceIcon(request, workspaceId)
      else await saveWorkspaceIcon(request, workspaceId, next)
      state.draft.workspaceIconInitial = workspaceIconBaseline(next)
      return true
    } catch (e: any) {
      showToast?.(`工作区已保存，图标未保存：${String(e?.message || e || '未知错误')}`, { kind: 'error' })
      notifyScopes([refreshScopes.uiShell()])
      return false
    }
  }

  function addWorkspaceDirectory() {
    const state = getState()
    const current = workspaceDraftDirectories((state.draft as any)?.workspaceDirectories)
    ;(state.draft as any).workspaceDirectories = current.concat({ path: '', alias: '', description: '' })
    markWorkspacePromptPreviewStale()
    notifyScopes([refreshScopes.uiShell()])
  }

  function removeWorkspaceDirectory(indexRaw: unknown) {
    const state = getState()
    const index = Math.max(0, Math.floor(Number(indexRaw || 0)))
    const current = workspaceDraftDirectories((state.draft as any)?.workspaceDirectories)
    const next = current.filter((_, currentIndex) => currentIndex !== index)
    ;(state.draft as any).workspaceDirectories = next.length ? next : [{ path: '', alias: '', description: '' }]
    markWorkspacePromptPreviewStale()
    notifyScopes([refreshScopes.uiShell()])
  }

  function setWorkspaceDirectoryField(indexRaw: unknown, fieldRaw: unknown, value: unknown) {
    const state = getState()
    const index = Math.max(0, Math.floor(Number(indexRaw || 0)))
    const field = text(fieldRaw)
    if (field !== 'path' && field !== 'alias' && field !== 'description') return
    const current = workspaceDraftDirectories((state.draft as any)?.workspaceDirectories)
    while (current.length <= index) current.push({ path: '', alias: '', description: '' })
    const nextDirectory: any = { ...current[index], [field]: String(value ?? '') }
    if (field === 'path') delete nextDirectory.health
    current[index] = nextDirectory
    ;(state.draft as any).workspaceDirectories = current
    markWorkspacePromptPreviewStale()
    notifyScopes([refreshScopes.uiShell()])
  }

  function setWorkspaceRoleRegistered(roleIdRaw: unknown, registeredRaw: unknown) {
    const state = getState()
    if (!state?.draft) return
    const roleId = text(roleIdRaw)
    if (!roleId) return
    const current = normalizeWorkspaceRoleIds((state.draft as any)?.workspaceRegisteredRoleIds)
    const registered = Boolean(registeredRaw)
    const next = registered
      ? (current.includes(roleId) ? current : current.concat(roleId))
      : current.filter((currentRoleId) => currentRoleId !== roleId)
    ;(state.draft as any).workspaceRegisteredRoleIds = next
    notifyScopes([refreshScopes.uiShell()])
  }

  function commitWorkspaceToState(state: any, workspace: UiWorkspace) {
    const data = ensureWorkspaceRoots(state)
    if (!data) return
    const workspaceId = text(workspace.id)
    const index = (data as any).workspaces.findIndex((item: any) => text(item?.id) === workspaceId)
    if (index >= 0) (data as any).workspaces[index] = { ...workspace }
    else (data as any).workspaces.unshift({ ...workspace })
  }

  function removeWorkspaceFromState(state: any, workspaceId: string) {
    const data = ensureWorkspaceRoots(state)
    if (!data) return
    ;(data as any).workspaces = (data as any).workspaces.filter((workspace: any) => text(workspace?.id) !== workspaceId)
    const chatsByWorkspace = (data as any).chatsByWorkspace
    for (const key of Object.keys(chatsByWorkspace)) {
      const parsed = parseWorkspaceRoleTargetId(key)
      if ((parsed.workspaceId || text(key)) === workspaceId) delete chatsByWorkspace[key]
    }
  }

  function finishWorkspaceSave(state: any, workspaceId: string, isNew: boolean, confirmed: boolean) {
    activateWorkspaceTarget(state, workspaceId)
    void saveMeta().catch(() => { /* best-effort metadata flush */ })
    showToast?.(`${isNew ? '工作区已创建' : '工作区已保存'}${confirmed ? '（已通过回读确认）' : ''}`, { kind: 'success' })
    closeModal()
    activateComposerDraftForCurrentSession(state)
    notifyScopes([refreshScopes.entities('workspaces')])
    notifyWorkspaceActivated(workspaceId)
  }

  function finishWorkspaceDelete(state: any, workspaceId: string, confirmed: boolean, notify = true) {
    if (text((state.draft as any)?.activeWorkspaceId) === workspaceId) {
      ;(state.draft as any).activeWorkspaceId = text((state.data as any)?.workspaces?.[0]?.id)
    }
    showToast?.(`工作区已删除${confirmed ? '（已通过回读确认）' : ''}`, { kind: 'success' })
    activateComposerDraftForCurrentSession(state)
    if (notify) notifyScopes([refreshScopes.entities('workspaces'), refreshScopes.navigation(), refreshScopes.uiShell()])
  }

  async function saveWorkspaceEditor() {
    const state = getState()
    if (!state?.data) return
    const editWorkspaceId = text((state.draft as any)?.editWorkspaceId)
    const isNew = editWorkspaceId === NEW_WORKSPACE_ID
    const workspaceId = isNew ? uid('w') : editWorkspaceId
    const name = text((state.draft as any)?.workspaceName) || '未命名工作区'
    const description = text((state.draft as any)?.workspaceDescription)
    const prompt = String((state.draft as any)?.workspacePrompt ?? '')
    const directories = workspaceDraftDirectories((state.draft as any)?.workspaceDirectories)
      .filter((directory) => directory.path || directory.alias || directory.description)
    for (const directory of directories) {
      if (!directory.path) return showToast?.('工作区目录路径不能为空', { kind: 'error' })
    }
    const existing = (Array.isArray((state.data as any).workspaces) ? (state.data as any).workspaces : []).find((workspace: any) => text(workspace?.id) === workspaceId) || null
    const nextWorkspace: UiWorkspace = {
      id: workspaceId,
      name,
      description,
      prompt,
      registeredRoleIds: normalizeWorkspaceRoleIds((state.draft as any)?.workspaceRegisteredRoleIds),
      actualPrompt: '',
      directories,
      createdAt: Number(existing?.createdAt || now()),
      updatedAt: now(),
    }
    try {
      await saveWorkspace(requireNetRequest(), nextWorkspace)
      if (!(await syncWorkspaceIcon(workspaceId))) {
        await refreshWorkspaces(workspaceId).catch(() => { /* best-effort workspace refresh after icon error */ })
        return
      }
      await refreshWorkspaces(workspaceId)
      if (!isNew && (state.draft as any).workspaceEditorInPlace === true && text((state.draft as any).editWorkspaceId) === workspaceId) {
        populateWorkspaceDraft(workspaceId)
      }
      finishWorkspaceSave(state, workspaceId, isNew, false)
    } catch (e: any) {
      const outcome = await reconcileEntitySaveFailure({
        error: e,
        entityId: workspaceId,
        intended: nextWorkspace,
        readEntity: readWorkspaceEntity,
        matchesWrite: workspaceMatchesWrite,
      })
      if (outcome === 'applied') {
        commitWorkspaceToState(state, nextWorkspace)
        if (!(await syncWorkspaceIcon(workspaceId))) {
          await refreshWorkspaces(workspaceId).catch(() => { /* best-effort workspace refresh after icon error */ })
          return
        }
        await refreshWorkspaces(workspaceId).catch(() => { /* best-effort workspace refresh after reconciled save */ })
        if (!isNew && (state.draft as any).workspaceEditorInPlace === true && text((state.draft as any).editWorkspaceId) === workspaceId) {
          populateWorkspaceDraft(workspaceId)
        }
        finishWorkspaceSave(state, workspaceId, isNew, true)
        return
      }
      showToast?.(entityWriteFailureMessage({ action: 'save', outcome, error: e, entityLabel: '工作区' }), { kind: 'error' })
      notifyScopes([refreshScopes.uiShell()])
    }
  }

  async function deleteWorkspaceEditor(workspaceIdRaw: unknown, options?: EntityDeleteOptions) {
    const state = getState()
    if (!state?.data) return false
    const workspaceId = text(workspaceIdRaw)
    if (!workspaceId) return false
    const notify = shouldNotifyEntityDelete(options)
    onWorkspaceDeleted?.(workspaceId)
    bumpWorkspaceListSeq()
    try {
      await deleteWorkspace(requireNetRequest(), workspaceId)
      cleanupFavoriteRefsForTarget?.('workspace', workspaceId)
      await refreshWorkspaces()
      finishWorkspaceDelete(state, workspaceId, false, notify)
      return true
    } catch (e: any) {
      const outcome = await reconcileEntityDeleteFailure({
        error: e,
        entityId: workspaceId,
        readEntity: readWorkspaceEntity,
      })
      if (outcome === 'applied') {
        removeWorkspaceFromState(state, workspaceId)
        cleanupFavoriteRefsForTarget?.('workspace', workspaceId)
        await refreshWorkspaces().catch(() => { /* best-effort refresh after reconciled delete */ })
        finishWorkspaceDelete(state, workspaceId, true, notify)
        return true
      }
      showToast?.(entityWriteFailureMessage({ action: 'delete', outcome, error: e, entityLabel: '工作区' }), { kind: 'error' })
      if (notify) notifyScopes([refreshScopes.entities('workspaces'), refreshScopes.navigation(), refreshScopes.uiShell()])
      return false
    }
  }

  return {
    openNewWorkspaceEditor,
    openNewWorkspaceEditorInPlace,
    openWorkspaceEditor,
    openWorkspaceEditorInPlace,
    addWorkspaceDirectory,
    removeWorkspaceDirectory,
    setWorkspaceDirectoryField,
    setWorkspaceRoleRegistered,
    setWorkspaceIconSvg,
    pickWorkspaceIconImage,
    clearWorkspaceIcon,
    refreshWorkspacePromptPreview,
    saveWorkspaceEditor,
    deleteWorkspaceEditor,
  }
}

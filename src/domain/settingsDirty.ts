import { normalizeHookPromptLibrary } from './hookPrompt'
import { normalizeReasoningEffort } from './reasoning'
import { modelCandidateKey, normalizeDefaultCandidateId, normalizeRoleModelCandidates } from './roleModelCandidates'
import type { SystemPluginDetail } from './systemPlugin'
import { looksLikeImageDataUrl } from './textProcessing'
import { normalizeRoleToolPolicy } from './toolPolicy'
import { DEFAULT_WALLPAPER_VIEW, type WallpaperView } from './wallpaper'
import { parseWorkspaceIconBaseline, sameWorkspaceIcon, workspaceIconFromDraft } from './workspaceIcon'

// 设置页未保存脏状态判定（纯领域规则，零副作用、零 UI 依赖）。
// 所有设置页保存按钮的右上角黄点都由本模块统一给出布尔结论，保证判定口径一致。

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalValue(item))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const next = (value as Record<string, unknown>)[key]
      if (next === undefined) continue
      out[key] = canonicalValue(next)
    }
    return out
  }
  return value
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}

function plainObject(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {}
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function secondsFromMs(msValue: unknown, fallbackMs: number): string {
  const n = Number(msValue)
  const effective = Number.isFinite(n) && n > 0 ? n : fallbackMs
  return String(Math.round(effective / 1000))
}

export function isModelRequestConfigDirty(box: any): boolean {
  if (!box || typeof box !== 'object' || !box.draft || !box.value) return false
  const draft = plainObject(box.draft)
  const value = plainObject(box.value)
  if (draft.listModelsTimeoutSec !== undefined && String(draft.listModelsTimeoutSec) !== secondsFromMs(value.listModelsTimeoutMs, 30_000)) {
    return true
  }
  if (draft.completionTimeoutSec !== undefined && String(draft.completionTimeoutSec) !== secondsFromMs(value.completionTimeoutMs, 300_000)) {
    return true
  }
  if (draft.streamIdleTimeoutSec !== undefined && String(draft.streamIdleTimeoutSec) !== secondsFromMs(value.streamIdleTimeoutMs, 120_000)) {
    return true
  }
  return false
}

export function isConversationImageConfigDirty(box: any): boolean {
  if (!box || typeof box !== 'object' || !box.draft || !box.value) return false
  const draft = plainObject(box.draft)
  const value = plainObject(box.value)
  if (draft.multiVersionEnabled !== undefined && (draft.multiVersionEnabled !== false) !== (value.multiVersionEnabled !== false)) {
    return true
  }
  if (draft.originalBudgetEnabled !== undefined && (draft.originalBudgetEnabled !== false) !== (value.originalBudgetEnabled !== false)) {
    return true
  }
  if (draft.historyBudgetEnabled !== undefined && (draft.historyBudgetEnabled !== false) !== (value.historyBudgetEnabled !== false)) {
    return true
  }
  if (draft.originalBudgetCount !== undefined && value.originalBudgetCount !== undefined && String(draft.originalBudgetCount) !== String(value.originalBudgetCount)) {
    return true
  }
  if (draft.historyBudgetCount !== undefined && value.historyBudgetCount !== undefined && String(draft.historyBudgetCount) !== String(value.historyBudgetCount)) {
    return true
  }
  return false
}

export function isToolAutoAsyncConfigDirty(box: any): boolean {
  if (!box || typeof box !== 'object' || !box.draft || !box.value) return false
  const draft = plainObject(box.draft)
  const value = plainObject(box.value)
  if (draft.enabled !== undefined && (draft.enabled !== false) !== (value.enabled !== false)) {
    return true
  }
  if (draft.timeoutSeconds !== undefined && String(draft.timeoutSeconds) !== secondsFromMs(value.timeoutMs, 15_000)) {
    return true
  }
  return false
}

export function isToolParallelLimitConfigDirty(box: any): boolean {
  if (!box || typeof box !== 'object' || !box.draft || !box.value) return false
  const draft = plainObject(box.draft)
  const value = plainObject(box.value)
  if (draft.maxParallelTools === undefined || value.maxParallelTools === undefined) return false
  return String(draft.maxParallelTools) !== String(value.maxParallelTools)
}

function providerApiKeySnapshots(listRaw: unknown) {
  const list = Array.isArray(listRaw) ? listRaw : []
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item: any) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? ''),
      key: String(item.key ?? ''),
      enabled: item.enabled !== false,
      weight: Number(item.weight ?? 1),
    }))
}

function providerRegisteredModelSnapshots(listRaw: unknown) {
  const list = Array.isArray(listRaw) ? listRaw : []
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item: any) => ({
      id: String(item.id ?? ''),
      sourceModelId: String(item.sourceModelId ?? ''),
      supportsReasoning: !!item.supportsReasoning,
      defaultReasoningEffort: item.supportsReasoning ? normalizeReasoningEffort(item.defaultReasoningEffort) : '',
    }))
}

export function isProviderDraftDirty(selectedProvider: any, draft: any, isNewDraft: boolean): boolean {
  if (isNewDraft) return true
  if (!selectedProvider || !draft || typeof draft !== 'object') return false
  const savedStrategy = String(selectedProvider.apiKeyStrategy || '') === 'weighted_random' ? 'weighted_random' : 'sequential'
  const draftStrategy = String(draft.providerApiKeyStrategy || '') === 'weighted_random' ? 'weighted_random' : 'sequential'
  if (String(draft.providerName ?? '') !== String(selectedProvider.name ?? '')) return true
  if (String(draft.providerBaseUrl ?? '') !== String(selectedProvider.baseUrl ?? '')) return true
  if (String(draft.providerProtocol ?? '') !== String(selectedProvider.protocol ?? '')) return true
  if (draftStrategy !== savedStrategy) return true

  const savedApiKeys =
    Array.isArray(selectedProvider.apiKeys) && selectedProvider.apiKeys.length
      ? selectedProvider.apiKeys
      : text(selectedProvider.apiKey)
        ? [{ id: 'legacy', name: '默认 Key', key: String(selectedProvider.apiKey || ''), enabled: true, weight: 1 }]
        : []
  if (canonicalJson(providerApiKeySnapshots(draft.providerApiKeys)) !== canonicalJson(providerApiKeySnapshots(savedApiKeys))) {
    return true
  }
  if (
    canonicalJson(providerRegisteredModelSnapshots(draft.providerRegisteredModels)) !==
    canonicalJson(providerRegisteredModelSnapshots(selectedProvider.registeredModels))
  ) {
    return true
  }
  return false
}

function modelGroupsSnapshot(itemsRaw: unknown) {
  const list = Array.isArray(itemsRaw) ? itemsRaw : []
  return list
    .filter((group) => group && typeof group === 'object')
    .map((group: any) => ({
      id: String(group.id ?? ''),
      name: String(group.name ?? ''),
      models: (Array.isArray(group.models) ? group.models : [])
        .filter((model: any) => model && typeof model === 'object')
        .map((model: any) => ({
          id: String(model.id ?? ''),
          strategy: String(model.strategy ?? ''),
          supportsReasoning: !!model.supportsReasoning,
          defaultReasoningEffort: model.supportsReasoning ? normalizeReasoningEffort(model.defaultReasoningEffort) : '',
          members: (Array.isArray(model.members) ? model.members : [])
            .filter((member: any) => member && typeof member === 'object')
            .map((member: any) => ({
              providerId: String(member.providerId ?? ''),
              modelId: String(member.modelId ?? ''),
              weight: Math.max(1, Math.round(Number(member.weight || 1))),
            })),
        })),
    }))
}

export function isModelGroupsDirty(box: any): boolean {
  if (!box || typeof box !== 'object' || !Array.isArray(box.savedItems)) return false
  return canonicalJson(modelGroupsSnapshot(box.items)) !== canonicalJson(modelGroupsSnapshot(box.savedItems))
}

function normalizedAvatar(value: unknown): string {
  return looksLikeImageDataUrl(value) ? String(value || '') : ''
}

export function isRoleDraftDirty(editingRole: any, draft: any, editingNewRole: boolean): boolean {
  if (editingNewRole) return true
  if (!editingRole || !draft || typeof draft !== 'object') return false
  if (text(draft.roleAvatarImageCropSrc)) return true
  if (String(draft.roleName ?? '') !== String(editingRole.name ?? '')) return true
  if (String(draft.roleDescription ?? '') !== String(editingRole.description ?? '')) return true
  if (normalizedAvatar(draft.roleAvatarImage) !== normalizedAvatar(editingRole.avatarImage)) return true
  if (String(draft.roleSystemPrompt ?? '') !== String(editingRole.systemPrompt ?? '')) return true
  if (String(draft.roleTemperature ?? '1') !== String(editingRole.temperature ?? 1)) return true
  if ((draft.roleTemperatureEnabled === true) !== (editingRole.temperatureEnabled === true)) return true
  if (String(draft.roleHookPromptPresetId ?? '') !== String(editingRole.hookPromptPresetId ?? '')) return true

  const draftCandidates = normalizeRoleModelCandidates(draft.roleModelCandidates)
  const savedCandidates = normalizeRoleModelCandidates(editingRole.modelCandidates)
  if (canonicalJson(draftCandidates.map((item) => modelCandidateKey(item))) !== canonicalJson(savedCandidates.map((item) => modelCandidateKey(item)))) {
    return true
  }
  const draftDefaultId = normalizeDefaultCandidateId(draft.roleDefaultModelCandidateId, draftCandidates)
  const savedDefaultId = normalizeDefaultCandidateId(editingRole.defaultModelCandidateId, savedCandidates)
  if (draftDefaultId !== savedDefaultId) return true

  if (canonicalJson(normalizeRoleToolPolicy(draft.roleToolPolicy)) !== canonicalJson(normalizeRoleToolPolicy(editingRole.toolPolicy))) {
    return true
  }
  return false
}

function stringList(listRaw: unknown): string[] {
  return Array.isArray(listRaw) ? listRaw.map((item) => text(item)).filter(Boolean) : []
}

function normalizedWeights(weightsRaw: unknown, members: string[]): Record<string, number> {
  const source = plainObject(weightsRaw)
  const out: Record<string, number> = {}
  for (const id of members) {
    if (source[id] !== undefined) out[id] = Number(source[id])
  }
  return out
}

export function isGroupDraftDirty(editingGroup: any, draft: any, editingNewGroup: boolean): boolean {
  if (editingNewGroup) return true
  if (!editingGroup || !draft || typeof draft !== 'object') return false
  if (text(draft.groupAvatarImageCropSrc)) return true
  if (String(draft.groupName ?? '') !== String(editingGroup.name ?? '')) return true
  if (normalizedAvatar(draft.groupAvatarImage) !== normalizedAvatar(editingGroup.avatarImage)) return true
  if (String(draft.groupPrompt ?? '') !== String(editingGroup.prompt ?? '')) return true

  const savedMode = String(editingGroup.mode || '') === 'random' ? 'random' : 'roundRobin'
  const draftMode = String(draft.groupMode || '') === 'random' ? 'random' : 'roundRobin'
  if (draftMode !== savedMode) return true

  const savedMembers = stringList(editingGroup.memberRoleIds)
  const draftMembers = stringList(draft.groupMemberRoleIds)
  if (canonicalJson(draftMembers) !== canonicalJson(savedMembers)) return true

  const savedOrder = Array.isArray(editingGroup.roundRobinOrder)
    ? editingGroup.roundRobinOrder.map((id: any) => text(id)).filter((id: string) => savedMembers.includes(id))
    : savedMembers.slice()
  const draftOrder = Array.isArray(draft.groupRoundRobinOrder)
    ? draft.groupRoundRobinOrder.map((id: any) => text(id)).filter((id: string) => draftMembers.includes(id))
    : draftMembers.slice()
  if (canonicalJson(draftOrder) !== canonicalJson(savedOrder)) return true

  const random = plainObject(editingGroup.random)
  if (canonicalJson(normalizedWeights(draft.groupRandomWeights, draftMembers)) !== canonicalJson(normalizedWeights(random.weightsByRoleId, savedMembers))) {
    return true
  }
  const savedMin = Math.max(1, Math.round(Number(random.minCount || 1)))
  const draftMin = Math.max(1, Math.round(Number(draft.groupRandomMinCount || 1)))
  if (draftMin !== savedMin) return true

  const fallbackMax = Math.min(2, savedMembers.length || 1)
  const savedMax = Math.max(1, Math.round(Number(random.maxCount || fallbackMax)))
  const draftMax = Math.max(1, Math.round(Number(draft.groupRandomMaxCount || fallbackMax)))
  if (draftMax !== savedMax) return true

  return false
}

function workspaceDirectorySnapshots(listRaw: unknown) {
  const list = Array.isArray(listRaw) ? listRaw : []
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item: any) => ({
      path: text(item.path),
      alias: text(item.alias),
      description: String(item.description ?? '').trim(),
    }))
    .filter((item) => item.path || item.alias || item.description)
}

export function isWorkspaceDraftDirty(editingWorkspace: any, draft: any, editingNewWorkspace: boolean): boolean {
  if (editingNewWorkspace) return true
  if (!editingWorkspace || !draft || typeof draft !== 'object') return false
  if (String(draft.workspaceName ?? '') !== text(editingWorkspace.name)) return true
  if (String(draft.workspaceDescription ?? '') !== String(editingWorkspace.description ?? '')) return true
  if (String(draft.workspacePrompt ?? '') !== String(editingWorkspace.prompt ?? '')) return true

  if (canonicalJson(workspaceDirectorySnapshots(draft.workspaceDirectories)) !== canonicalJson(workspaceDirectorySnapshots(editingWorkspace.directories))) {
    return true
  }
  if (canonicalJson(stringList(draft.workspaceRegisteredRoleIds)) !== canonicalJson(stringList(editingWorkspace.registeredRoleIds))) {
    return true
  }

  const nextIcon = workspaceIconFromDraft(draft.workspaceIconKind, draft.workspaceIconSvg, draft.workspaceIconDataUrl)
  const baseIcon = parseWorkspaceIconBaseline(draft.workspaceIconInitial)
  if (!sameWorkspaceIcon(nextIcon, baseIcon)) return true

  return false
}

function normalizeCapabilityGrantsMap(value: unknown): Record<string, boolean> {
  const source = plainObject(value)
  const out: Record<string, boolean> = {}
  for (const [key, granted] of Object.entries(source)) {
    const normalized = text(key)
    if (normalized && granted === true) out[normalized] = true
  }
  return out
}

function configFilesMapFromSaved(value: unknown): Record<string, string> {
  const list = Array.isArray(value) ? value : []
  const out: Record<string, string> = {}
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const filePath = text((item as any).path)
    if (!filePath) continue
    out[filePath] = String((item as any).content ?? '')
  }
  return out
}

function configFilesMapFromDraft(value: unknown): Record<string, string> {
  const source = plainObject(value)
  const out: Record<string, string> = {}
  for (const [key, content] of Object.entries(source)) {
    const filePath = text(key)
    if (!filePath) continue
    out[filePath] = String(content ?? '')
  }
  return out
}

export function isAiToolConfigDirty(tools: any): boolean {
  if (!tools || typeof tools !== 'object') return false
  const selectedTool = tools.selectedTool && typeof tools.selectedTool === 'object' ? tools.selectedTool : null
  if (!selectedTool || text(selectedTool.status) !== 'active') return false

  if (canonicalJson(plainObject(tools.configDraft)) !== canonicalJson(plainObject(selectedTool.userConfig))) return true
  if (String(tools.promptDescriptionDraft ?? '') !== String(selectedTool.promptDescriptionOverride ?? '')) return true
  if (
    canonicalJson(normalizeCapabilityGrantsMap(tools.capabilityGrantsDraft)) !==
    canonicalJson(normalizeCapabilityGrantsMap(selectedTool.capabilityGrants))
  ) {
    return true
  }

  const savedFiles = configFilesMapFromSaved(selectedTool.configFiles)
  const draftFiles = configFilesMapFromDraft(tools.configFilesDraft)
  if (canonicalJson(draftFiles) !== canonicalJson(savedFiles)) return true

  const removed = Array.isArray(tools.configFilesRemoved) ? tools.configFilesRemoved.map((item: any) => text(item)).filter(Boolean) : []
  if (removed.some((filePath: string) => savedFiles[filePath] !== undefined)) return true

  return false
}

export function isToolWorkDirectoryDirty(state: any): boolean {
  if (!state || typeof state !== 'object') return false
  return String(state.draft ?? '') !== String(state.directory ?? '')
}

export function isSystemPluginConfigDirty(
  selectedPlugin: SystemPluginDetail | null | undefined,
  configDraft: Record<string, any>,
  nameOverrides: Record<string, string>,
): boolean {
  if (!selectedPlugin || text(selectedPlugin.status) !== 'active') return false
  if (canonicalJson(plainObject(configDraft)) !== canonicalJson(plainObject(selectedPlugin.userConfig))) return true
  const overrides = plainObject(nameOverrides)
  for (const item of selectedPlugin.placeholderInterfaces || []) {
    const savedName = String(item.effectiveName || item.defaultName || '')
    const currentName = overrides[item.id] !== undefined ? String(overrides[item.id]) : savedName
    if (currentName !== savedName) return true
  }
  return false
}

function hookPromptContentSnapshot(raw: unknown) {
  const box = plainObject(raw)
  const presets = Array.isArray(box.presets) ? box.presets : []
  return presets
    .filter((preset) => preset && typeof preset === 'object')
    .map((preset: any) => ({
      id: text(preset.id),
      name: String(preset.name ?? ''),
      messages: (Array.isArray(preset.messages) ? preset.messages : [])
        .filter((message: any) => message && typeof message === 'object')
        .map((message: any) => ({
          id: text(message.id),
          position: text(message.position),
          role: text(message.role),
          content: String(message.content ?? ''),
          order: Math.max(0, Math.floor(Number(message.order || 0))),
        })),
    }))
}

export function isHookPromptLibraryDirty(sourceLibrary: unknown, draftLibrary: unknown): boolean {
  const baseline = normalizeHookPromptLibrary(sourceLibrary)
  return canonicalJson(hookPromptContentSnapshot(draftLibrary)) !== canonicalJson(hookPromptContentSnapshot(baseline))
}

export function isSourceEditDirty(
  editing: { name: string; field: 'name' | 'path' | 'indexUrl'; switchKind?: string } | null,
  editValue: string,
  source: { name?: string; path?: string; indexUrl?: string } | null,
): boolean {
  if (!editing || !source) return false
  if (editing.switchKind) return true
  const trimmed = text(editValue)
  if (editing.field === 'name') return trimmed !== text(source.name)
  const baseline = editing.field === 'path' ? text(source.path) : text(source.indexUrl)
  if (!trimmed) return false
  return trimmed !== baseline
}

export function isWallpaperViewDirty(
  savedView: Partial<WallpaperView> | null | undefined,
  draftView: WallpaperView,
): boolean {
  const baseX = Number.isFinite(Number(savedView?.x)) ? Number(savedView?.x) : DEFAULT_WALLPAPER_VIEW.x
  const baseY = Number.isFinite(Number(savedView?.y)) ? Number(savedView?.y) : DEFAULT_WALLPAPER_VIEW.y
  const baseScale = Number.isFinite(Number(savedView?.scale)) ? Number(savedView?.scale) : DEFAULT_WALLPAPER_VIEW.scale
  return (
    Math.abs(baseX - draftView.x) > 1e-6 ||
    Math.abs(baseY - draftView.y) > 1e-6 ||
    Math.abs(baseScale - draftView.scale) > 1e-6
  )
}

export function isStringSelectionDirty(initialIds: readonly string[], currentIds: readonly string[]): boolean {
  const left = Array.from(new Set(initialIds.map((item) => text(item)).filter(Boolean))).sort()
  const right = Array.from(new Set(currentIds.map((item) => text(item)).filter(Boolean))).sort()
  return canonicalJson(left) !== canonicalJson(right)
}

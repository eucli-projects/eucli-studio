import { defaultConversationImageConfigState } from './conversationImageConfig'
import { defaultModelGroupsState } from './modelGroups'
import { defaultModelRequestConfigState } from './modelRequestConfig'
import { defaultRequestRecordsState } from './requestRecords'
import { defaultRelaySettingsState } from './relaySettingsController'
import { defaultToolAutoAsyncConfigState } from './toolAutoAsyncConfig'
import { defaultToolParallelLimitConfigState } from './toolParallelLimitConfig'
import { defaultToolWorkDirectoryState } from './toolWorkDirectory'
import { emptyRoleToolPolicy } from '../domain/toolPolicy'
import type { HookPromptLibrary } from '../domain/hookPrompt'
import type { PlaceholderLibrary } from '../domain/placeholder'
import type { DraftImageItem } from '../domain/draftImageUtils'
import type { RunFollowIntent } from '../domain/viewFollow'

export function createInitialControllerState() {
  return {
    loading: true,
    activeRunCards: [] as any[],
    runInterjectionsByRunId: {} as Record<string, any>,
    restoredInterjectionBatches: [] as string[],
    sessionComposerDrafts: {} as Record<string, any>,
    activeSessionComposerDraftKey: '',
    modal: '',
    mermaid: { items: [] as any[], index: 0, scale: 1 },
    imageViewer: { items: [] as any[], index: 0, scale: 1 },
    sideTab: 'roles' as string,
    models: { loading: false, error: '', items: [] as any[] },
    modelGroups: defaultModelGroupsState(),
    hookPrompts: { loading: false, error: '', library: { presets: [] } as HookPromptLibrary },
    placeholders: { loading: false, error: '', library: { placeholders: [], folders: [] } as PlaceholderLibrary, preview: { text: '', problems: [] as any[] }, problems: [] as any[], dependencyTree: { name: '' } as any },
    systemPlugins: { loading: false, error: '', items: [] as any[], selectedPluginId: '', selectedPlugin: null as any, detailLoading: false, detailError: '', saving: false, saveError: '', togglingId: '', availableInterfaces: [] as any[], installStates: {} as Record<string, any> },
    providerPlugins: { loading: false, error: '', items: [] as any[], selectedPluginId: '', selectedPlugin: null as any, detailsById: {} as Record<string, any>, detailLoading: false, detailError: '', togglingId: '', installStates: {} as Record<string, any>, authStatusByProvider: {} as Record<string, any>, authSessionByProvider: {} as Record<string, any>, authBusyByProvider: {} as Record<string, boolean>, authErrorByProvider: {} as Record<string, string> },
    tools: { loading: false, error: '', items: [] as any[], fetchedAt: 0, detailLoading: false, detailError: '', selectedToolId: '', selectedTool: null as any, configDraft: {} as Record<string, any>, promptDescriptionDraft: '', saving: false, saveError: '', installStates: {} as Record<string, any> },
    toolWorkDirectory: defaultToolWorkDirectoryState(),
    modelRequestConfig: defaultModelRequestConfigState(),
    conversationImageConfig: defaultConversationImageConfigState(),
    toolAutoAsyncConfig: defaultToolAutoAsyncConfigState(),
    toolParallelLimitConfig: defaultToolParallelLimitConfigState(),
    requestRecords: defaultRequestRecordsState(),
    relaySettings: defaultRelaySettingsState(),
    chatSettings: { savingByTarget: {} as Record<string, any> },
    pendingChat: null as any,
    pendingWorkspaceChat: null as any,
    pendingChatsById: {} as Record<string, any>,
    activePendingChatId: '',
    // 正文加载失败的唯一记录点：按 kind+targetId+chatId 分格存放。
    // UI 只读「当前目标会话」那一格进入 FAILED 终态（错误占位 + 重试），
    // 并发失败互不覆盖；任何一次成功加载只清空自己这一格。
    chatLoadFailures: {} as Record<string, { kind: 'role' | 'workspace'; targetId: string; chatId: string; reason: string }>,
    branchDraft: null as any,
    // 最后一次由我发起并受理的运行跟随凭证：携带会话身份、锚点与运行前旧消息集，供视图一次性落位。
    followRunIntent: null as RunFollowIntent | null,
    draft: {
      input: '',
      images: [] as DraftImageItem[],
      activeTargetKind: 'role' as string,
      activeRoleId: '',
      activeWorkspaceId: '',

      editRoleId: '',
      roleName: '',
      roleDescription: '',
      roleAvatarImage: '',
      roleAvatarImageCropSrc: '',
      roleSystemPrompt: '',
      roleModelCandidates: [] as any[],
      roleDefaultModelCandidateId: '',
      roleProviderId: '',
      roleModelId: '',
      roleModelSource: 'provider',
      roleModelGroupId: '',
      roleModelGroupModelId: '',
      roleTemperature: '1',
      roleTemperatureEnabled: false,
      roleHookPromptPresetId: '',
      roleToolPolicy: emptyRoleToolPolicy(),
      roleToolAddOpen: false,
      roleToolSearch: '',
      roleToolAddSelected: [] as string[],

      editWorkspaceId: '',
      workspaceName: '',
      workspaceDescription: '',
      workspacePrompt: '',
      workspaceDirectories: [] as Array<{ path: string; alias: string; description: string }>,
      workspaceRegisteredRoleIds: [] as string[],
      // 工作区身份图标草稿：kind 为空即「没有图标」，initial 是打开编辑器时的图标基线。
      workspaceIconKind: '' as string,
      workspaceIconSvg: '',
      workspaceIconDataUrl: '',
      workspaceIconInitial: '',

      editProviderId: '',
      providerName: '',
      providerConnectionMode: 'api',
      providerBaseUrl: '',
      providerApiKey: '',
      providerProtocol: '',
      providerApiKeyStrategy: 'sequential',
      providerApiKeys: [] as any[],
      providerPluginId: '',
      providerPluginConfig: {} as Record<string, any>,
      providerRegisteredModels: [] as any[],

      deleteRoleId: '',
      deleteWorkspaceId: '',
      deleteProviderId: '',
      renderSafetyPolicyTarget: '',
      colorThemeDraft: null as any,
    } as any,
    data: null as any,
  }
}

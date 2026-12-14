import { describe, expect, it } from 'vitest'
import {
  isAiToolConfigDirty,
  isConversationImageConfigDirty,
  isGroupDraftDirty,
  isHookPromptLibraryDirty,
  isModelGroupsDirty,
  isModelRequestConfigDirty,
  isProviderDraftDirty,
  isRoleDraftDirty,
  isSourceEditDirty,
  isStringSelectionDirty,
  isSystemPluginConfigDirty,
  isToolAutoAsyncConfigDirty,
  isToolParallelLimitConfigDirty,
  isToolWorkDirectoryDirty,
  isWallpaperViewDirty,
  isWorkspaceDraftDirty,
} from './settingsDirty'

describe('设置页未保存脏状态判定（纯领域规则）', () => {
  describe('会话设置四分区', () => {
    it('请求超时：与已保存秒数一致为干净，改动任一字段或清空为脏，改回为干净', () => {
      const saved = { listModelsTimeoutMs: 30_000, completionTimeoutMs: 300_000, streamIdleTimeoutMs: 120_000 }
      expect(isModelRequestConfigDirty(null)).toBe(false)
      expect(
        isModelRequestConfigDirty({
          value: saved,
          draft: { listModelsTimeoutSec: '30', completionTimeoutSec: '300', streamIdleTimeoutSec: '120' },
        }),
      ).toBe(false)
      expect(
        isModelRequestConfigDirty({
          value: saved,
          draft: { listModelsTimeoutSec: '45', completionTimeoutSec: '300', streamIdleTimeoutSec: '120' },
        }),
      ).toBe(true)
      expect(
        isModelRequestConfigDirty({
          value: saved,
          draft: { listModelsTimeoutSec: '', completionTimeoutSec: '300', streamIdleTimeoutSec: '120' },
        }),
      ).toBe(true)
    })

    it('会话图片：任一开关或张数变化即为脏，恢复原值为干净', () => {
      const saved = {
        multiVersionEnabled: true,
        originalBudgetEnabled: true,
        originalBudgetCount: 2,
        historyBudgetEnabled: true,
        historyBudgetCount: 6,
      }
      const cleanDraft = {
        multiVersionEnabled: true,
        originalBudgetEnabled: true,
        originalBudgetCount: '2',
        historyBudgetEnabled: true,
        historyBudgetCount: '6',
      }
      expect(isConversationImageConfigDirty({ value: saved, draft: cleanDraft })).toBe(false)
      expect(isConversationImageConfigDirty({ value: saved, draft: { ...cleanDraft, multiVersionEnabled: false } })).toBe(true)
      expect(isConversationImageConfigDirty({ value: saved, draft: { ...cleanDraft, originalBudgetEnabled: false } })).toBe(true)
      expect(isConversationImageConfigDirty({ value: saved, draft: { ...cleanDraft, originalBudgetCount: '3' } })).toBe(true)
      expect(isConversationImageConfigDirty({ value: saved, draft: { ...cleanDraft, historyBudgetEnabled: false } })).toBe(true)
      expect(isConversationImageConfigDirty({ value: saved, draft: { ...cleanDraft, historyBudgetCount: '10' } })).toBe(true)
    })

    it('同步工具自动转异步：开关或秒数变化即为脏', () => {
      const saved = { enabled: true, timeoutMs: 15_000 }
      expect(isToolAutoAsyncConfigDirty({ value: saved, draft: { enabled: true, timeoutSeconds: '15' } })).toBe(false)
      expect(isToolAutoAsyncConfigDirty({ value: saved, draft: { enabled: false, timeoutSeconds: '15' } })).toBe(true)
      expect(isToolAutoAsyncConfigDirty({ value: saved, draft: { enabled: true, timeoutSeconds: '20' } })).toBe(true)
      expect(isToolAutoAsyncConfigDirty({ value: saved, draft: { enabled: true, timeoutSeconds: '' } })).toBe(true)
    })

    it('工具并行调用上限：上限数字变动、清空或非法输入均为脏，一致为干净', () => {
      const saved = { maxParallelTools: 14 }
      expect(isToolParallelLimitConfigDirty({ value: saved, draft: { maxParallelTools: '14' } })).toBe(false)
      expect(isToolParallelLimitConfigDirty({ value: saved, draft: { maxParallelTools: '20' } })).toBe(true)
      expect(isToolParallelLimitConfigDirty({ value: saved, draft: { maxParallelTools: '0' } })).toBe(true)
      expect(isToolParallelLimitConfigDirty({ value: saved, draft: { maxParallelTools: '' } })).toBe(true)
    })
  })

  describe('供应商与模型组', () => {
    it('供应商：新建草稿恒为脏；已有供应商仅在字段或列表改动时为脏（兼容旧单 apiKey 形态）', () => {
      expect(isProviderDraftDirty(null, {}, true)).toBe(true)
      expect(isProviderDraftDirty(null, {}, false)).toBe(false)

      const legacyProvider = {
        id: 'p1',
        name: '默认源',
        baseUrl: 'https://api.example.com',
        protocol: 'openai',
        apiKey: 'sk-legacy',
        apiKeyStrategy: 'sequential',
        apiKeys: [],
        registeredModels: [{ id: 'gpt', sourceModelId: 'gpt-4o', supportsReasoning: false }],
      }
      const cleanDraft = {
        providerName: '默认源',
        providerBaseUrl: 'https://api.example.com',
        providerProtocol: 'openai',
        providerApiKeyStrategy: 'sequential',
        providerApiKeys: [{ id: 'legacy', name: '默认 Key', key: 'sk-legacy', enabled: true, weight: 1 }],
        providerRegisteredModels: [{ id: 'gpt', sourceModelId: 'gpt-4o', supportsReasoning: false }],
      }
      expect(isProviderDraftDirty(legacyProvider, cleanDraft, false)).toBe(false)
      expect(isProviderDraftDirty(legacyProvider, { ...cleanDraft, providerName: '改名源' }, false)).toBe(true)
      expect(isProviderDraftDirty(legacyProvider, { ...cleanDraft, providerBaseUrl: 'https://other' }, false)).toBe(true)
      expect(isProviderDraftDirty(legacyProvider, { ...cleanDraft, providerProtocol: 'anthropic' }, false)).toBe(true)
      expect(isProviderDraftDirty(legacyProvider, { ...cleanDraft, providerApiKeyStrategy: 'weighted_random' }, false)).toBe(true)
      // 新增空白 Key 行也算未保存修改
      expect(
        isProviderDraftDirty(
          legacyProvider,
          { ...cleanDraft, providerApiKeys: [...cleanDraft.providerApiKeys, { id: 'k2', name: '', key: '', enabled: true, weight: 1 }] },
          false,
        ),
      ).toBe(true)
      expect(
        isProviderDraftDirty(
          legacyProvider,
          { ...cleanDraft, providerRegisteredModels: [{ id: 'gpt', sourceModelId: 'gpt-4o', supportsReasoning: true, defaultReasoningEffort: 'high' }] },
          false,
        ),
      ).toBe(true)
    })

    it('模型组：比较 items 与 savedItems，缺 savedItems 时不误报脏', () => {
      const baseline = [
        { id: 'mg1', name: '主力组', models: [{ id: 'fast', strategy: 'sequential', supportsReasoning: false, members: [{ providerId: 'p1', modelId: 'm1', weight: 1 }] }] },
      ]
      expect(isModelGroupsDirty({ items: baseline })).toBe(false)
      expect(isModelGroupsDirty({ items: baseline, savedItems: structuredClone(baseline) })).toBe(false)

      const edited = structuredClone(baseline)
      edited[0].name = '主力组-改'
      expect(isModelGroupsDirty({ items: edited, savedItems: baseline })).toBe(true)

      const weightEdited = structuredClone(baseline)
      weightEdited[0].models[0].members[0].weight = 3
      expect(isModelGroupsDirty({ items: weightEdited, savedItems: baseline })).toBe(true)
    })
  })

  describe('角色、群组与工作区', () => {
    it('角色：新建恒为脏；已有角色逐字段比对并在改回原值后恢复干净', () => {
      expect(isRoleDraftDirty(null, {}, true)).toBe(true)
      expect(isRoleDraftDirty(null, {}, false)).toBe(false)

      const role = {
        id: 'r1',
        name: '助手',
        description: '描述',
        avatarImage: '',
        systemPrompt: '你是助手',
        temperature: 0.7,
        temperatureEnabled: true,
        hookPromptPresetId: 'hp1',
        modelCandidates: [{ kind: 'provider', providerId: 'p1', modelId: 'm1' }],
        defaultModelCandidateId: 'provider:p1:m1',
        toolPolicy: { tools: ['read_file'], nativeTools: ['read_file'], runModes: { read_file: 'direct' } },
      }
      const cleanDraft = {
        roleName: '助手',
        roleDescription: '描述',
        roleAvatarImage: '',
        roleAvatarImageCropSrc: '',
        roleSystemPrompt: '你是助手',
        roleTemperature: '0.7',
        roleTemperatureEnabled: true,
        roleHookPromptPresetId: 'hp1',
        roleModelCandidates: [{ kind: 'provider', providerId: 'p1', modelId: 'm1' }],
        roleDefaultModelCandidateId: 'provider:p1:m1',
        roleToolPolicy: { tools: ['read_file'], nativeTools: ['read_file'], runModes: { read_file: 'direct' } },
      }
      expect(isRoleDraftDirty(role, cleanDraft, false)).toBe(false)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleName: '助手2' }, false)).toBe(true)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleSystemPrompt: '改了' }, false)).toBe(true)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleTemperature: '1.2' }, false)).toBe(true)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleTemperatureEnabled: false }, false)).toBe(true)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleHookPromptPresetId: '' }, false)).toBe(true)
      expect(isRoleDraftDirty(role, { ...cleanDraft, roleAvatarImageCropSrc: 'data:image/png;base64,abc' }, false)).toBe(true)
      expect(
        isRoleDraftDirty(
          role,
          { ...cleanDraft, roleToolPolicy: { tools: ['read_file'], nativeTools: ['read_file'], runModes: { read_file: 'ask' } } },
          false,
        ),
      ).toBe(true)
    })

    it('群组：新建恒为脏；已有群组比对成员、轮流顺序、模式与随机参数', () => {
      expect(isGroupDraftDirty(null, {}, true)).toBe(true)
      const group = {
        id: 'g1',
        name: '讨论组',
        avatarImage: '',
        prompt: '一起讨论',
        mode: 'roundRobin',
        memberRoleIds: ['r1', 'r2'],
        roundRobinOrder: ['r1', 'r2'],
        random: { weightsByRoleId: { r1: 1, r2: 2 }, minCount: 1, maxCount: 2 },
      }
      const cleanDraft = {
        groupName: '讨论组',
        groupAvatarImage: '',
        groupAvatarImageCropSrc: '',
        groupPrompt: '一起讨论',
        groupMode: 'roundRobin',
        groupMemberRoleIds: ['r1', 'r2'],
        groupRoundRobinOrder: ['r1', 'r2'],
        groupRandomWeights: { r1: 1, r2: 2 },
        groupRandomMinCount: 1,
        groupRandomMaxCount: 2,
      }
      expect(isGroupDraftDirty(group, cleanDraft, false)).toBe(false)
      expect(isGroupDraftDirty(group, { ...cleanDraft, groupMode: 'random' }, false)).toBe(true)
      expect(isGroupDraftDirty(group, { ...cleanDraft, groupRoundRobinOrder: ['r2', 'r1'] }, false)).toBe(true)
      expect(isGroupDraftDirty(group, { ...cleanDraft, groupRandomWeights: { r1: 3, r2: 2 } }, false)).toBe(true)
      expect(isGroupDraftDirty(group, { ...cleanDraft, groupRandomMaxCount: 1 }, false)).toBe(true)
    })

    it('工作区：空目录占位行与健康状态不算脏；修改字段、目录、角色或图标即为脏', () => {
      expect(isWorkspaceDraftDirty(null, {}, true)).toBe(true)
      const emptyDirWorkspace = {
        id: 'w1',
        name: '工程区',
        description: '说明',
        prompt: '提示',
        directories: [],
        registeredRoleIds: ['r1'],
        icon: null,
      }
      const cleanDraft = {
        workspaceName: '工程区',
        workspaceDescription: '说明',
        workspacePrompt: '提示',
        workspaceDirectories: [{ path: '', alias: '', description: '' }],
        workspaceRegisteredRoleIds: ['r1'],
        workspaceIconKind: '',
        workspaceIconSvg: '',
        workspaceIconDataUrl: '',
        workspaceIconInitial: '',
      }
      expect(isWorkspaceDraftDirty(emptyDirWorkspace, cleanDraft, false)).toBe(false)
      expect(
        isWorkspaceDraftDirty(
          { ...emptyDirWorkspace, directories: [{ path: 'E:/a', alias: 'A', description: '', health: { status: 'available' } }] },
          { ...cleanDraft, workspaceDirectories: [{ path: 'E:/a', alias: 'A', description: '' }] },
          false,
        ),
      ).toBe(false)
      expect(isWorkspaceDraftDirty(emptyDirWorkspace, { ...cleanDraft, workspaceName: '工程区2' }, false)).toBe(true)
      expect(
        isWorkspaceDraftDirty(
          emptyDirWorkspace,
          { ...cleanDraft, workspaceDirectories: [{ path: 'E:/new', alias: '', description: '' }] },
          false,
        ),
      ).toBe(true)
      expect(isWorkspaceDraftDirty(emptyDirWorkspace, { ...cleanDraft, workspaceRegisteredRoleIds: ['r1', 'r2'] }, false)).toBe(true)
      expect(
        isWorkspaceDraftDirty(
          emptyDirWorkspace,
          { ...cleanDraft, workspaceIconKind: 'svg', workspaceIconSvg: '<svg></svg>' },
          false,
        ),
      ).toBe(true)
    })
  })

  describe('AI 工具、默认工作目录、系统插件与 Hook 提示词', () => {
    it('AI 工具配置：键顺序不同算干净，配置/提示词覆盖/能力授权/配置文件任一改动即为脏', () => {
      const selectedTool = {
        id: 't1',
        status: 'active',
        userConfig: { a: 1, b: { c: 2, d: 3 } },
        promptDescriptionOverride: '说明',
        capabilityGrants: { 'fs:read': true },
        configFiles: [{ path: 'a.json', content: '{}' }],
      }
      const cleanTools = {
        selectedTool,
        configDraft: { b: { d: 3, c: 2 }, a: 1 },
        promptDescriptionDraft: '说明',
        capabilityGrantsDraft: { 'fs:read': true },
        configFilesDraft: { 'a.json': '{}' },
        configFilesRemoved: [],
      }
      expect(isAiToolConfigDirty(cleanTools)).toBe(false)
      expect(isAiToolConfigDirty({ ...cleanTools, selectedTool: { ...selectedTool, status: 'error' }, configDraft: { a: 9 } })).toBe(false)
      expect(isAiToolConfigDirty({ ...cleanTools, configDraft: { a: 2, b: { c: 2, d: 3 } } })).toBe(true)
      expect(isAiToolConfigDirty({ ...cleanTools, promptDescriptionDraft: '新说明' })).toBe(true)
      expect(isAiToolConfigDirty({ ...cleanTools, capabilityGrantsDraft: {} })).toBe(true)
      expect(isAiToolConfigDirty({ ...cleanTools, configFilesDraft: { 'a.json': '{"x":1}' } })).toBe(true)
      expect(isAiToolConfigDirty({ ...cleanTools, configFilesDraft: {}, configFilesRemoved: ['a.json'] })).toBe(true)
      expect(isAiToolConfigDirty({ ...cleanTools, configFilesDraft: { 'a.json': '{}', 'b.txt': '' } })).toBe(true)
    })

    it('工具默认工作目录：draft 与 directory 不同即为脏', () => {
      expect(isToolWorkDirectoryDirty({ directory: 'E:/tmp', draft: 'E:/tmp' })).toBe(false)
      expect(isToolWorkDirectoryDirty({ directory: 'E:/tmp', draft: 'E:/work' })).toBe(true)
      expect(isToolWorkDirectoryDirty({ directory: 'E:/tmp', draft: '' })).toBe(true)
    })

    it('系统插件：用户配置或占位符名称覆盖变动即为脏，改回原值恢复干净', () => {
      const plugin: any = {
        id: 'sys1',
        status: 'active',
        userConfig: { timeout: 10 },
        placeholderInterfaces: [
          { id: 'if1', defaultName: 'now', effectiveName: 'now' },
          { id: 'if2', defaultName: 'date', effectiveName: 'today' },
        ],
      }
      expect(isSystemPluginConfigDirty(plugin, { timeout: 10 }, { if2: 'today' })).toBe(false)
      expect(isSystemPluginConfigDirty(plugin, { timeout: 10 }, { if1: 'now', if2: 'today' })).toBe(false)
      expect(isSystemPluginConfigDirty(plugin, { timeout: 20 }, { if2: 'today' })).toBe(true)
      expect(isSystemPluginConfigDirty(plugin, { timeout: 10 }, { if1: 'current_time', if2: 'today' })).toBe(true)
      expect(isSystemPluginConfigDirty(plugin, { timeout: 10 }, { if2: 'date' })).toBe(true)
      expect(isSystemPluginConfigDirty({ ...plugin, status: 'error' }, { timeout: 99 }, {})).toBe(false)
    })

    it('Hook 提示词库：忽略 updatedAt 时间戳变化，内容、空内容新消息或空名称变更均为脏', () => {
      const source = {
        presets: [
          {
            id: 'hp1',
            name: '默认',
            updatedAt: '2026-01-01T00:00:00.000Z',
            messages: [{ id: 'm1', position: 'session_top', role: 'system', content: 'hi', order: 0, updatedAt: '2026-01-01T00:00:00.000Z' }],
          },
        ],
      }
      const sameWithNewTimestamp = {
        presets: [
          {
            id: 'hp1',
            name: '默认',
            updatedAt: '2026-12-14T10:00:00.000Z',
            messages: [{ id: 'm1', position: 'session_top', role: 'system', content: 'hi', order: 0, updatedAt: '2026-12-14T10:00:00.000Z' }],
          },
        ],
      }
      expect(isHookPromptLibraryDirty(source, sameWithNewTimestamp)).toBe(false)
      const renamed = structuredClone(sameWithNewTimestamp)
      renamed.presets[0].name = '改名'
      expect(isHookPromptLibraryDirty(source, renamed)).toBe(true)
      const emptyName = structuredClone(sameWithNewTimestamp)
      emptyName.presets[0].name = ''
      expect(isHookPromptLibraryDirty(source, emptyName)).toBe(true)
      const msgChanged = structuredClone(sameWithNewTimestamp)
      msgChanged.presets[0].messages[0].content = 'hello'
      expect(isHookPromptLibraryDirty(source, msgChanged)).toBe(true)
      const addedEmptyMsg = structuredClone(sameWithNewTimestamp)
      addedEmptyMsg.presets[0].messages.push({ id: 'm2', position: 'before_user', role: 'user', content: '', order: 1, updatedAt: '2026-12-14T10:00:00.000Z' })
      expect(isHookPromptLibraryDirty(source, addedEmptyMsg)).toBe(true)
    })
  })

  describe('设置内弹窗辅助判定', () => {
    it('来源行内编辑、壁纸视口、多选集合的脏判断', () => {
      const source = { name: 'official', kind: 'remote' as const, indexUrl: 'https://a/index.json' }
      expect(isSourceEditDirty({ name: 'official', field: 'name' }, 'official', source)).toBe(false)
      expect(isSourceEditDirty({ name: 'official', field: 'name' }, 'official-2', source)).toBe(true)
      expect(isSourceEditDirty({ name: 'official', field: 'indexUrl' }, '', source)).toBe(false)
      expect(isSourceEditDirty({ name: 'official', field: 'indexUrl' }, 'https://b/index.json', source)).toBe(true)
      expect(isSourceEditDirty({ name: 'official', field: 'path', switchKind: 'shelf' }, '', source)).toBe(true)

      expect(isWallpaperViewDirty({ x: 50, y: 50, scale: 1 }, { x: 50, y: 50, scale: 1 })).toBe(false)
      expect(isWallpaperViewDirty({ x: 50, y: 50, scale: 1 }, { x: 55, y: 50, scale: 1 })).toBe(true)
      expect(isWallpaperViewDirty(undefined, { x: 50, y: 50, scale: 1.2 })).toBe(true)

      expect(isStringSelectionDirty(['a', 'b'], ['b', 'a'])).toBe(false)
      expect(isStringSelectionDirty(['a', 'b'], ['a'])).toBe(true)
      expect(isStringSelectionDirty(['a'], ['a', 'c'])).toBe(true)
    })
  })
})

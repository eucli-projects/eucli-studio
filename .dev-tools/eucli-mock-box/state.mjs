// Deterministic in-memory business state for eucli-mock-box.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(MODULE_DIR, '..', '..')

export const DEFAULT_DATA_VERSION = '1.4.0'
export const DEFAULT_API_KEY = 'mock-box-local-key'

export function readDefaultStudioCompatibility() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'release.json'), 'utf8'))
    const compat = raw?.eucliBoxCompatibility
    if (compat?.minimumVersion && compat?.maximumVersionExclusive) {
      return {
        minimumVersion: String(compat.minimumVersion).trim(),
        maximumVersionExclusive: String(compat.maximumVersionExclusive).trim(),
      }
    }
  } catch {
    // Fall back to known compatible defaults when invoked outside repo layout.
  }
  return {
    minimumVersion: '0.1.48',
    maximumVersionExclusive: '0.2.0',
  }
}

export const DEFAULT_BOX_VERSION = readDefaultStudioCompatibility().minimumVersion

export function createReadyStartupStatus(message = 'eucli-box 已就绪') {
  return {
    phase: 'ready',
    ready: true,
    percent: 100,
    message,
  }
}

export function createMigratingStartupStatus(overrides = {}) {
  return {
    phase: 'migrating',
    ready: false,
    stage: 'migrating',
    fromVersion: '1.2.0',
    toVersion: DEFAULT_DATA_VERSION,
    stepId: 'providers-v1.3',
    stepIndex: 2,
    stepTotal: 5,
    filesCompleted: 2,
    filesTotal: 5,
    bytesCompleted: 4096,
    bytesTotal: 10240,
    percent: 40,
    message: '正在迁移供应商与会话数据（2/5）…',
    ...overrides,
  }
}

export function defaultCapabilities() {
  return {
    connectionModes: [
      {
        value: 'api',
        label: 'API 对接',
        description: '直接配置 Base URL、标准协议与 API Key 轮询',
      },
      {
        value: 'provider_plugin',
        label: '供应商插件对接',
        description: '选用已安装的独立供应商插件负责认证、发现模型与转发请求',
      },
    ],
    protocols: [
      {
        value: 'anthropic_latest',
        label: 'Anthropic (Latest)',
        description: '下发 adaptive 思考参数，新一代 Claude 唯一接受的形态',
      },
      {
        value: 'openai',
        label: 'OpenAI 兼容',
        description: '兼容 OpenAI 协议的第三方服务商与中转站',
      },
      {
        value: 'anthropic_legacy',
        label: 'Anthropic (Legacy)',
        description: '下发 budget_tokens 预算形态，仅供不支持 adaptive 的老模型',
      },
    ],
    reasoningEfforts: [
      { value: 'auto', label: 'Auto', description: '不指定思考程度，由模型自身默认行为决定' },
      { value: 'low', label: 'Low', description: '轻量思考，适合简单问答' },
      { value: 'medium', label: 'Medium', description: '默认档位，兼顾质量与耗时' },
      { value: 'high', label: 'High', description: '深度思考，适合复杂推理与编码' },
      { value: 'xhigh', label: 'X High', description: '更高强度思考，耗时明显增加' },
      { value: 'max', label: 'Max', description: '最大思考强度，适合极难问题' },
    ],
    permissionModes: [
      { value: 'strict', label: '严格', description: '本会话内所有白名单工具调用一律先确认' },
      { value: 'standard', label: '标准', description: '默认档位，按工作区路径围栏与角色策略判断' },
      { value: 'auto', label: '全自动', description: '本会话内跳过路径围栏与角色询问直接放行（仅守角色白名单）' },
    ],
  }
}

export function defaultRotationStrategies() {
  return [
    { value: 'sequential', label: '顺序轮询', description: '按成员顺序循环分发请求' },
    { value: 'weighted_random', label: '按权重随机', description: '按成员权重概率随机选择' },
    { value: 'fallback', label: '顺位兜底', description: '始终优先首个成员，失败再依次回退' },
  ]
}

export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

export function createMockBoxState(options = {}) {
  const now = new Date('2026-12-20T08:00:00.000Z').toISOString()
  const compatibility = readDefaultStudioCompatibility()
  const version = String(options.version || compatibility.minimumVersion || DEFAULT_BOX_VERSION).trim()
  const dataVersion = String(options.dataVersion || DEFAULT_DATA_VERSION).trim()

  const startup = options.migrating
    ? createMigratingStartupStatus(typeof options.migrating === 'object' ? options.migrating : {})
    : createReadyStartupStatus()

  const providers = new Map()
  const defaultProviders = [
    {
      id: 'provider-api-demo',
      name: 'Mock OpenAI API',
      connectionMode: 'api',
      baseUrl: 'http://127.0.0.1:19999/v1',
      key: 'mock-api-token-local',
      protocol: 'openai',
      apiKeyStrategy: 'sequential',
      apiKeys: [
        {
          id: 'key-api-1',
          name: '默认 Key',
          key: 'mock-api-token-local',
          enabled: true,
          weight: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      models: [
        {
          id: 'mock-gpt-4o',
          name: 'mock-gpt-4o',
          protocol: 'openai',
          supportsReasoning: true,
          defaultReasoningEffort: 'medium',
        },
      ],
      registeredModels: [
        {
          id: 'mock-gpt-4o',
          sourceModelId: 'mock-gpt-4o',
          protocol: 'openai',
          supportsReasoning: true,
          defaultReasoningEffort: 'medium',
          createdAt: now,
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'provider-plugin-demo',
      name: 'Mock Zen Free',
      connectionMode: 'provider_plugin',
      pluginId: 'mock-zen-plugin',
      pluginConfig: {
        edition: 'demo',
        freeOnly: true,
      },
      models: [
        {
          id: 'mock-zen-flash',
          name: 'Mock Zen Flash',
          protocol: 'openai',
          supportsReasoning: false,
        },
      ],
      registeredModels: [
        {
          id: 'mock-zen-flash',
          sourceModelId: 'mock-zen-flash',
          protocol: 'openai',
          supportsReasoning: false,
          createdAt: now,
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ]
  for (const item of options.providers || defaultProviders) {
    providers.set(item.id, cloneJson(item))
  }

  const providerPlugins = new Map()
  const defaultProviderPlugins = [
    {
      id: 'mock-zen-plugin',
      sourceId: 'mock-zen-plugin',
      name: 'Mock Zen Provider Plugin',
      description: '确定性本地测试用供应商插件，用于验证插件模式供应商与已装插件渲染',
      version: '1.0.0',
      eucliBoxCompatibility: cloneJson(compatibility),
      compatibility: {
        compatible: true,
        currentEucliBoxVersion: version,
        requiredEucliBoxCompatibility: cloneJson(compatibility),
      },
      hosting: {
        start: 'lazy',
        resident: true,
        restart: 'on-failure',
        stopTimeoutMs: 5000,
      },
      defaultProtocol: 'openai',
      authMethods: [
        {
          id: 'manual',
          type: 'manual',
          label: '测试凭据登录',
          description: '本地测试插件凭据方式',
        },
      ],
      status: 'active',
      installed: true,
      currentVersion: '1.0.0',
      active: true,
      enabled: true,
      defaultConfig: {
        edition: 'demo',
        freeOnly: true,
      },
      configSchema: {
        type: 'object',
        properties: {
          edition: {
            type: 'string',
            title: '服务版本',
            default: 'demo',
          },
          freeOnly: {
            type: 'boolean',
            title: '仅使用免费模型',
            default: true,
          },
        },
      },
    },
  ]
  for (const item of options.providerPlugins || defaultProviderPlugins) {
    providerPlugins.set(item.id, cloneJson(item))
  }

  const roles = new Map()
  const defaultRoles = [
    {
      id: 'role-assistant',
      name: '晶晶测试助手',
      description: '工作区默认对话测试角色（API 模式供应商）',
      prompts: [
        {
          id: 'system',
          role: 'system',
          content: '你是确定性测试助手，用于验证 eucli-studio 主工作区交互。',
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      modelConfig: {
        candidates: [
          {
            id: 'provider:provider-api-demo:mock-gpt-4o',
            coordinate: {
              kind: 'provider',
              providerId: 'provider-api-demo',
              providerName: 'Mock OpenAI API',
              modelId: 'mock-gpt-4o',
            },
          },
        ],
        defaultCandidateId: 'provider:provider-api-demo:mock-gpt-4o',
        temperature: 0.7,
        temperatureEnabled: false,
      },
      toolPolicy: {
        tools: [],
        nativeTools: [],
        runModes: {},
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-reviewer',
      name: '代码审查员',
      description: '用于验证多角色导航切换与插件模式模型配置',
      prompts: [
        {
          id: 'system',
          role: 'system',
          content: '你是代码审查员角色。',
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      modelConfig: {
        candidates: [
          {
            id: 'provider:provider-plugin-demo:mock-zen-flash',
            coordinate: {
              kind: 'provider',
              providerId: 'provider-plugin-demo',
              providerName: 'Mock Zen Free',
              modelId: 'mock-zen-flash',
            },
          },
        ],
        defaultCandidateId: 'provider:provider-plugin-demo:mock-zen-flash',
        temperature: 0.5,
        temperatureEnabled: false,
      },
      toolPolicy: {
        tools: [],
        nativeTools: [],
        runModes: {},
      },
      createdAt: now,
      updatedAt: now,
    },
  ]
  for (const item of options.roles || defaultRoles) {
    roles.set(item.id, cloneJson(item))
  }

  const sessionsByRole = new Map()
  for (const roleId of roles.keys()) {
    sessionsByRole.set(roleId, new Map())
  }
  const defaultSessions = options.sessions || [
    {
      id: 'session-welcome',
      roleId: 'role-assistant',
      title: '工作区联调会话',
      status: 'idle',
      version: 1,
      messages: [
        {
          id: 'msg-welcome-user-1',
          type: 'user',
          content: '初始化工作区检查',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'msg-welcome-assistant-1',
          type: 'assistant',
          content: 'MockBox 已就绪，欢迎进入主工作区。',
          parentMessageId: 'msg-welcome-user-1',
          parts: [
            {
              id: 'part-welcome-a1',
              type: 'text',
              text: 'MockBox 已就绪，欢迎进入主工作区。',
              createdAt: now,
              updatedAt: now,
            },
          ],
          requestModel: {
            providerId: 'provider-api-demo',
            providerName: 'Mock OpenAI API',
            modelId: 'mock-gpt-4o',
          },
          createdAt: now,
          updatedAt: now,
        },
      ],
      metadata: {},
      createdAt: now,
      updatedAt: now,
      lastActive: now,
    },
    {
      id: 'session-review-1',
      roleId: 'role-reviewer',
      title: '代码评审准备',
      status: 'idle',
      version: 1,
      messages: [],
      metadata: {},
      createdAt: now,
      updatedAt: now,
      lastActive: now,
    },
  ]
  for (const session of defaultSessions) {
    if (!sessionsByRole.has(session.roleId)) {
      sessionsByRole.set(session.roleId, new Map())
    }
    sessionsByRole.get(session.roleId).set(session.id, cloneJson(session))
  }

  return {
    version,
    dataVersion,
    compatibility,
    startup,
    providers,
    providerPlugins,
    roles,
    sessionsByRole,
    workspaces: new Map(),
    modelGroups: [],
    runs: new Map(),
    favorites: { folders: [], chatRefsByFolderId: {} },
    desks: { folders: [], chatRefsByFolderId: {} },
    stickers: { categories: [], map: {}, updatedAt: now },
    hookPrompts: { presets: [] },
    placeholders: { placeholders: [], folders: [] },
    systemPlugins: [],
    tools: [],
    toolWorkDirectory: {
      directory: String(options.toolWorkDirectory ?? ''),
      updatedAt: now,
    },
    toolAutoAsyncConfig: { enabled: false, thresholdSeconds: 15, updatedAt: now },
    toolParallelLimitConfig: { maxParallel: 4, updatedAt: now },
    modelRequestConfig: {
      listModelsTimeoutMs: 30_000,
      completionTimeoutMs: 300_000,
      streamIdleTimeoutMs: 120_000,
      updatedAt: now,
    },
    conversationImageConfig: {
      enabled: true,
      maxDimension: 1280,
      updatedAt: now,
    },
    requestRecordConfig: { enabled: false, maxCount: 200, updatedAt: now },
    assistConfigs: {
      'mermaid-fix': { enabled: false, modelPick: '', coordinate: {}, systemPrompt: '', lowTemperature: true, updatedAt: now },
      'chat-title': { enabled: false, modelPick: '', coordinate: {}, systemPrompt: '', lowTemperature: true, updatedAt: now },
      'stickers/name': { enabled: false, modelPick: '', coordinate: {}, systemPrompt: '', lowTemperature: true, updatedAt: now },
      'context-compression': { modelPick: '', coordinate: {}, retainRecentMessages: 15, lowTemperature: true, updatedAt: now },
    },
    installSources: {
      tool: 'official',
      plugin: 'official',
      'provider-plugin': 'official',
    },
    seq: 1,
    nextId(prefix) {
      this.seq += 1
      return `${prefix}-${this.seq}`
    },
  }
}

export function summarizeRole(role) {
  return {
    id: role.id,
    name: role.name,
    updatedAt: role.updatedAt,
  }
}

export function summarizeProvider(provider) {
  const apiKeys = Array.isArray(provider.apiKeys) ? provider.apiKeys : []
  const registeredModels = Array.isArray(provider.registeredModels) ? provider.registeredModels : []
  return {
    id: provider.id,
    name: provider.name,
    connectionMode: provider.connectionMode || 'api',
    protocol: provider.protocol || '',
    pluginId: provider.pluginId || '',
    apiKeyCount: apiKeys.length,
    enabledApiKeyCount: apiKeys.filter((k) => k?.enabled !== false).length,
    registeredModelCount: registeredModels.length,
    updatedAt: provider.updatedAt,
  }
}

export function summarizeProviderPlugin(plugin) {
  const copy = cloneJson(plugin)
  delete copy.defaultConfig
  delete copy.configSchema
  return copy
}

export function summarizeSession(session) {
  const messages = Array.isArray(session.messages) ? session.messages : []
  const last = messages.length > 0 ? messages[messages.length - 1] : null
  return {
    id: session.id,
    roleId: session.roleId,
    workspaceId: session.workspaceId || '',
    title: session.title || '新聊天',
    lastMessagePreview: last ? String(last.content || '').slice(0, 120) : '',
    status: session.status || 'idle',
    version: Number(session.version || 1),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastActive: session.lastActive || session.updatedAt,
    messageCount: messages.length,
    contextTokens: 0,
    source: session.workspaceId ? `workspace:${session.workspaceId}:${session.roleId}` : `role:${session.roleId}`,
  }
}

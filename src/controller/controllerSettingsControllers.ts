// Domain & settings sub-controllers assembled for createAiChatControllerV2.
import type { AiChatCapabilities } from '../gateway/capabilities'
import { createHookPromptLibraryController } from './hookPromptLibraryController'
import { createPlaceholderLibraryController } from './placeholderLibraryController'
import { createSystemPluginController } from './systemPluginController'
import { createProviderPluginController } from './providerPluginController'
import { createModelRefresh } from './modelRefresh'
import { createModelGroupsController } from './modelGroups'
import { createProviderCapabilitiesController } from './providerCapabilities'
import { createToolCatalog } from './toolCatalog'
import { createInstallSourceClient } from './installSourceClient'
import { createToolWorkDirectoryController } from './toolWorkDirectory'
import { createModelRequestConfigController } from './modelRequestConfig'
import { createConversationImageConfigController } from './conversationImageConfig'
import { createToolAutoAsyncConfigController } from './toolAutoAsyncConfig'
import { createToolParallelLimitConfigController } from './toolParallelLimitConfig'
import { createRequestRecordsController } from './requestRecords'
import { createAccessSettingsController } from './accessSettingsController'
import { createRelaySettingsController } from './relaySettingsController'
import { createPromptLibraryController } from './promptLibraryController'
import { createTaskTreeController } from './taskTreeController'

export function createControllerSettingsControllers(deps: {
  state: any
  capabilities: AiChatCapabilities
  emitScope: (scope: string) => void
  emitEntity: (domain: string) => () => void
  getProvider: (id: any) => any
  saveProviderEntity: (provider: any, options?: any) => Promise<any>
}) {
  const { state, capabilities, emitScope, emitEntity, getProvider, saveProviderEntity } = deps
  const api = capabilities
  const storage = capabilities.storage
  const netRequest = capabilities.net?.request || ((() => Promise.resolve({})) as any)

  const hookPromptLibraryController = createHookPromptLibraryController({
    getState: () => state,
    getNetRequest: () => capabilities.net?.request,
    emit: emitEntity('hookPrompts'),
    showToast: api.ui?.showToast,
  })

  const placeholderLibraryController = createPlaceholderLibraryController({
    getState: () => state,
    getNetRequest: () => capabilities.net?.request,
    emit: emitEntity('placeholders'),
    showToast: api.ui?.showToast,
  })

  const systemPluginController = createSystemPluginController({
    getState: () => state,
    getNetRequest: () => capabilities.net?.request,
    pickArchiveFile: api.files?.pickArchiveFile,
    pickArchiveFolder: api.files?.pickArchiveFolder,
    importArtifactPackage: api.artifacts?.import,
    emit: emitEntity('plugins'),
    showToast: api.ui?.showToast,
    refreshPlaceholderLibrary: placeholderLibraryController.refreshPlaceholderLibrary,
  })

  const providerPluginController = createProviderPluginController({
    getState: () => state,
    getNetRequest: () => capabilities.net?.request,
    pickArchiveFile: api.files?.pickArchiveFile,
    pickArchiveFolder: api.files?.pickArchiveFolder,
    importArtifactPackage: api.artifacts?.import,
    emitScope,
    showToast: api.ui?.showToast,
  })

  const modelRefresh = createModelRefresh({
    getState: () => state,
    getProvider,
    netRequest,
    persistProvider: saveProviderEntity,
    emit: emitEntity('providers'),
    showToast: api.ui?.showToast,
  })

  const modelGroupsController = createModelGroupsController({
    getState: () => state,
    netRequest,
    emit: emitEntity('modelGroups'),
    showToast: api.ui?.showToast,
  })

  // 协议与思考档位的取值域由业务端声明，客户端只取回并渲染。
  const providerCapabilitiesController = createProviderCapabilitiesController({
    getState: () => state,
    netRequest,
    emitScope,
  })

  const toolCatalog = createToolCatalog({
    getState: () => state,
    netRequest,
    pickArchiveFile: api.files?.pickArchiveFile,
    pickArchiveFolder: api.files?.pickArchiveFolder,
    importArtifactPackage: api.artifacts?.import,
    emit: emitEntity('tools'),
    showToast: api.ui?.showToast,
  })

  const installSourceClient = createInstallSourceClient({ netRequest })

  // 「AI 工具默认工作目录」：配置在业务端，是否引导过由客户端持久化记忆。
  const toolWorkDirectory = createToolWorkDirectoryController({
    getState: () => state,
    netRequest,
    storage,
    emit: emitEntity('toolWorkDirectory'),
    showToast: api.ui?.showToast,
  })

  const modelRequestConfigController = createModelRequestConfigController({
    getState: () => state,
    netRequest,
    emit: emitEntity('modelRequestConfig'),
    showToast: api.ui?.showToast,
  })

  const conversationImageConfigController = createConversationImageConfigController({
    getState: () => state,
    netRequest,
    emit: emitEntity('conversationImageConfig'),
    showToast: api.ui?.showToast,
  })

  const toolAutoAsyncConfigController = createToolAutoAsyncConfigController({
    getState: () => state,
    netRequest,
    emitScope,
    showToast: api.ui?.showToast,
  })

  const toolParallelLimitConfigController = createToolParallelLimitConfigController({
    getState: () => state,
    netRequest,
    emitScope,
    showToast: api.ui?.showToast,
  })

  const requestRecordsController = createRequestRecordsController({
    getState: () => state,
    netRequest,
    emit: emitEntity('requestRecords'),
    showToast: api.ui?.showToast,
  })

  const accessSettingsController = createAccessSettingsController({
    getState: () => state,
    netRequest,
    emit: emitEntity('accessSettings'),
    showToast: api.ui?.showToast,
  })

  const relaySettingsController = createRelaySettingsController({
    getState: () => state,
    netRequest,
    emitScope,
    showToast: api.ui?.showToast,
  })

  const promptLibraryActions = createPromptLibraryController({
    getNetRequest: () => capabilities.net?.request,
    showToast: api.ui?.showToast,
  })

  const taskTreeActions = createTaskTreeController({
    getNetRequest: () => capabilities.net?.request,
    showToast: api.ui?.showToast,
  })

  return {
    hookPromptLibraryController,
    placeholderLibraryController,
    systemPluginController,
    providerPluginController,
    modelRefresh,
    modelGroupsController,
    providerCapabilitiesController,
    toolCatalog,
    installSourceClient,
    toolWorkDirectory,
    modelRequestConfigController,
    conversationImageConfigController,
    toolAutoAsyncConfigController,
    toolParallelLimitConfigController,
    requestRecordsController,
    accessSettingsController,
    relaySettingsController,
    promptLibraryActions,
    taskTreeActions,
    dispose() {
      toolCatalog.dispose()
      systemPluginController.dispose()
      providerPluginController.dispose()
    },
  }
}

export type ControllerSettingsControllers = ReturnType<typeof createControllerSettingsControllers>

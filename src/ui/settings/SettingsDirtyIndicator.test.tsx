// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createModelGroupsController, defaultModelGroupsState } from '../../controller/modelGroups'
import { NEW_GROUP_ID, NEW_PROVIDER_ID, NEW_ROLE_ID, NEW_WORKSPACE_ID } from '../../domain/constants'
import { isModelGroupsDirty } from '../../domain/settingsDirty'
import { AiToolsSettingsPanel } from './AiToolsSettingsPanel'
import { ColorThemeSettingsSection } from './ColorThemeSettingsSection'
import { GroupsSettingsPanel } from './GroupsSettingsPanel'
import { HookPromptsSettingsPanel } from './HookPromptsSettingsPanel'
import { ModelGroupsSettingsPanel } from './ModelGroupsSettingsPanel'
import { PlaceholderEditor } from './PlaceholderEditor'
import { ProvidersSettingsPanel } from './ProvidersSettingsPanel'
import { RolesSettingsPanel } from './RolesSettingsPanel'
import { SystemPluginSettingsPanel } from './SystemPluginSettingsPanel'
import { TaskTreeEditor } from './TaskTreeEditor'
import { ToolWorkDirectorySection } from './ToolWorkDirectorySection'
import { WorkspacesSettingsPanel } from './WorkspacesSettingsPanel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function noopController() {
  return {
    actions: {
      refreshModelGroups: () => {},
      refreshTools: () => {},
      syncToolInstallStates: () => {},
      refreshToolWorkDirectory: () => {},
      setToolInstallTerminalListener: () => {},
      refreshSystemPlugins: () => {},
      syncSystemPluginInstallStates: () => {},
      setSystemPluginInstallTerminalListener: () => {},
      refreshHookPromptLibrary: () => {},
      createProvider: () => {},
      saveProvider: () => {},
      createRoleInPlace: () => {},
      saveRole: () => {},
      createGroupInPlace: () => {},
      saveGroup: () => {},
      createWorkspaceInPlace: () => {},
      saveWorkspace: () => {},
    },
  } as any
}

describe('全部设置页保存按钮右上角未保存黄点', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  it('供应商管理：干净无黄点，改动与新建草稿显示黄点', async () => {
    const controller = noopController()
    const providers = [
      {
        id: 'p1',
        name: '源一',
        baseUrl: 'https://a.example.com',
        protocol: 'openai',
        apiKeyStrategy: 'sequential',
        apiKeys: [{ id: 'k1', name: '主', key: 'sk-1', enabled: true, weight: 1 }],
        registeredModels: [],
      },
    ]
    const cleanDraft = {
      editProviderId: 'p1',
      providerName: '源一',
      providerBaseUrl: 'https://a.example.com',
      providerProtocol: 'openai',
      providerApiKeyStrategy: 'sequential',
      providerApiKeys: [{ id: 'k1', name: '主', key: 'sk-1', enabled: true, weight: 1 }],
      providerRegisteredModels: [],
    }
    await act(async () => {
      root.render(<ProvidersSettingsPanel controller={controller} loading={false} providers={providers} draft={cleanDraft} models={null} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <ProvidersSettingsPanel
          controller={controller}
          loading={false}
          providers={providers}
          draft={{ ...cleanDraft, providerName: '源一改' }}
          models={null}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    await act(async () => {
      root.render(
        <ProvidersSettingsPanel
          controller={controller}
          loading={false}
          providers={providers}
          draft={{ ...cleanDraft, editProviderId: NEW_PROVIDER_ID }}
          models={null}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })

  it('模型组管理与控制器基线：加载后干净、编辑后变脏、保存与排序落盘后恢复干净', async () => {
    const state: any = { modelGroups: defaultModelGroupsState() }
    const savedOnServer = [{ id: 'mg1', name: '组一', models: [] }, { id: 'mg2', name: '组二', models: [] }]
    const netRequest = vi.fn(async (req: any) => {
      if (req.method === 'GET' && req.path === '/api/model-groups') return { status: 200, body: structuredClone(savedOnServer) }
      if (req.method === 'GET' && req.path === '/api/model-groups/strategies') return { status: 200, body: [] }
      if (req.method === 'PUT' && req.path === '/api/model-groups') return { status: 200, body: structuredClone(req.body) }
      return { status: 404, body: null }
    })
    const mgController = createModelGroupsController({ getState: () => state, netRequest, emit: () => {} })

    await mgController.refreshModelGroups(true)
    expect(isModelGroupsDirty(state.modelGroups)).toBe(false)

    await act(async () => {
      root.render(<ModelGroupsSettingsPanel controller={noopController()} loading={false} modelGroups={state.modelGroups} providers={[]} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    mgController.setModelGroupField('mg1', 'name', '组一已改')
    expect(isModelGroupsDirty(state.modelGroups)).toBe(true)

    await act(async () => {
      root.render(<ModelGroupsSettingsPanel controller={noopController()} loading={false} modelGroups={state.modelGroups} providers={[]} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    await mgController.saveModelGroups()
    expect(isModelGroupsDirty(state.modelGroups)).toBe(false)

    await mgController.moveModelGroup('mg2', 'mg1', 'before')
    expect(isModelGroupsDirty(state.modelGroups)).toBe(false)
  })

  it('角色、群组、工作区管理：干净无黄点，改动或新建草稿显示黄点', async () => {
    const controller = noopController()
    const role = {
      id: 'r1',
      name: '小助手',
      description: '',
      avatarImage: '',
      systemPrompt: '你是助手',
      temperature: 1,
      temperatureEnabled: false,
      hookPromptPresetId: '',
      modelCandidates: [],
      defaultModelCandidateId: '',
      toolPolicy: { tools: [], nativeTools: [], runModes: {} },
    }
    const cleanRoleDraft = {
      roleEditorInPlace: true,
      editRoleId: 'r1',
      roleName: '小助手',
      roleDescription: '',
      roleAvatarImage: '',
      roleAvatarImageCropSrc: '',
      roleSystemPrompt: '你是助手',
      roleTemperature: '1',
      roleTemperatureEnabled: false,
      roleHookPromptPresetId: '',
      roleModelCandidates: [],
      roleDefaultModelCandidateId: '',
      roleToolPolicy: { tools: [], nativeTools: [], runModes: {} },
    }
    await act(async () => {
      root.render(
        <RolesSettingsPanel
          controller={controller}
          loading={false}
          roles={[role]}
          providers={[]}
          modelGroups={[]}
          models={null}
          tools={null}
          hookPrompts={null}
          placeholders={null}
          draft={cleanRoleDraft}
          activeRoleId="r1"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <RolesSettingsPanel
          controller={controller}
          loading={false}
          roles={[role]}
          providers={[]}
          modelGroups={[]}
          models={null}
          tools={null}
          hookPrompts={null}
          placeholders={null}
          draft={{ ...cleanRoleDraft, editRoleId: NEW_ROLE_ID }}
          activeRoleId="r1"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    const group = {
      id: 'g1',
      name: '群一',
      avatarImage: '',
      prompt: '',
      mode: 'roundRobin',
      memberRoleIds: ['r1'],
      roundRobinOrder: ['r1'],
      random: { weightsByRoleId: { r1: 1 }, minCount: 1, maxCount: 1 },
    }
    const cleanGroupDraft = {
      groupEditorInPlace: true,
      editGroupId: 'g1',
      groupName: '群一',
      groupAvatarImage: '',
      groupAvatarImageCropSrc: '',
      groupPrompt: '',
      groupMode: 'roundRobin',
      groupMemberRoleIds: ['r1'],
      groupRoundRobinOrder: ['r1'],
      groupRandomWeights: { r1: 1 },
      groupRandomMinCount: 1,
      groupRandomMaxCount: 1,
    }
    await act(async () => {
      root.render(
        <GroupsSettingsPanel
          controller={controller}
          loading={false}
          groups={[group]}
          roles={[role]}
          draft={cleanGroupDraft}
          activeGroupId="g1"
          activeTargetKind="group"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <GroupsSettingsPanel
          controller={controller}
          loading={false}
          groups={[group]}
          roles={[role]}
          draft={{ ...cleanGroupDraft, editGroupId: NEW_GROUP_ID }}
          activeGroupId="g1"
          activeTargetKind="group"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    const workspace = {
      id: 'w1',
      name: '工作区一',
      description: '',
      prompt: '',
      directories: [],
      registeredRoleIds: [],
      icon: null,
    }
    const cleanWorkspaceDraft = {
      workspaceEditorInPlace: true,
      editWorkspaceId: 'w1',
      workspaceName: '工作区一',
      workspaceDescription: '',
      workspacePrompt: '',
      workspaceDirectories: [{ path: '', alias: '', description: '' }],
      workspaceRegisteredRoleIds: [],
      workspaceIconKind: '',
      workspaceIconSvg: '',
      workspaceIconDataUrl: '',
      workspaceIconInitial: '',
    }
    await act(async () => {
      root.render(
        <WorkspacesSettingsPanel
          controller={controller}
          loading={false}
          workspaces={[workspace]}
          roles={[role]}
          draft={cleanWorkspaceDraft}
          activeWorkspaceId="w1"
          activeTargetKind="workspace"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <WorkspacesSettingsPanel
          controller={controller}
          loading={false}
          workspaces={[workspace]}
          roles={[role]}
          draft={{ ...cleanWorkspaceDraft, editWorkspaceId: NEW_WORKSPACE_ID }}
          activeWorkspaceId="w1"
          activeTargetKind="workspace"
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })

  it('AI 工具、默认工作目录、系统插件、Hook 提示词、任务树、配色与占位符保存按钮均按脏状态展示右上角黄点', async () => {
    const controller = noopController()

    // 工具默认工作目录
    await act(async () => {
      root.render(<ToolWorkDirectorySection controller={controller} state={{ directory: 'E:/a', draft: 'E:/a' }} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    await act(async () => {
      root.render(<ToolWorkDirectorySection controller={controller} state={{ directory: 'E:/a', draft: 'E:/b' }} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // AI 工具
    const selectedTool = {
      id: 't1',
      name: 't1',
      status: 'active',
      userConfig: { mode: 'a' },
      promptDescriptionOverride: '',
      capabilityGrants: {},
      configFiles: [],
    }
    await act(async () => {
      root.render(
        <AiToolsSettingsPanel
          controller={controller}
          loading={false}
          tools={{
            items: [selectedTool],
            selectedToolId: 't1',
            selectedTool,
            configDraft: { mode: 'a' },
            promptDescriptionDraft: '',
            capabilityGrantsDraft: {},
            configFilesDraft: {},
            configFilesRemoved: [],
          }}
          releaseView={null}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <AiToolsSettingsPanel
          controller={controller}
          loading={false}
          tools={{
            items: [selectedTool],
            selectedToolId: 't1',
            selectedTool,
            configDraft: { mode: 'b' },
            promptDescriptionDraft: '',
            capabilityGrantsDraft: {},
            configFilesDraft: {},
            configFilesRemoved: [],
          }}
          releaseView={null}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 系统插件
    const plugin = {
      id: 'sp1',
      name: 'sp1',
      status: 'active',
      enabled: true,
      hosting: 'builtin',
      userConfig: {},
      defaultConfig: {},
      configSchema: null,
      placeholderInterfaces: [{ id: 'p1', defaultName: 'now', effectiveName: 'now', description: '当前时间' }],
    }
    await act(async () => {
      root.render(
        <SystemPluginSettingsPanel
          controller={controller}
          loading={false}
          systemPlugins={{ items: [plugin], selectedPluginId: 'sp1', selectedPlugin: plugin }}
          releaseView={null}
          onReleaseRefresh={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    const pluginInput = Array.from(host!.querySelectorAll('input')).find((el) => (el as HTMLInputElement).value === 'now') as HTMLInputElement | undefined
    expect(pluginInput).toBeTruthy()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(pluginInput, 'now_custom')
      pluginInput!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // Hook 提示词
    await act(async () => {
      root.render(
        <HookPromptsSettingsPanel
          controller={controller}
          loading={false}
          hookPrompts={{ library: { presets: [] } }}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    const addPresetBtn = Array.from(host!.querySelectorAll('button')).find((b) => String(b.textContent || '').includes('新建预设'))
    expect(addPresetBtn).toBeTruthy()
    await act(async () => {
      addPresetBtn!.click()
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 任务树编辑位
    await act(async () => {
      root.render(
        <TaskTreeEditor
          draft={{ id: 't1', name: 't', status: 'todo', description: '', content: '', copyHighlight: false }}
          label="t"
          dirty={false}
          saving={false}
          canCopy={false}
          hasChildren={false}
          onDraftChange={() => {}}
          onSave={() => {}}
          onCopy={() => {}}
          onMove={() => {}}
          onCreateChild={() => {}}
          onArchive={() => {}}
          onDelete={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    await act(async () => {
      root.render(
        <TaskTreeEditor
          draft={{ id: 't1', name: 't2', status: 'todo', description: '', content: '', copyHighlight: false }}
          label="t2"
          dirty={true}
          saving={false}
          canCopy={false}
          hasChildren={false}
          onDraftChange={() => {}}
          onSave={() => {}}
          onCopy={() => {}}
          onMove={() => {}}
          onCreateChild={() => {}}
          onArchive={() => {}}
          onDelete={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 占位符编辑器
    await act(async () => {
      root.render(
        <PlaceholderEditor
          item={{ name: 'foo', value: 'bar', description: '', createdAt: '' } as any}
          folders={[]}
          disabled={false}
          saving={false}
          sourcePluginDisabled={false}
          dirty={true}
          onRename={() => {}}
          onUpdate={() => {}}
          onSave={() => {}}
          onDelete={() => {}}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 配色预设
    await act(async () => {
      root.render(<ColorThemeSettingsSection controller={controller} loading={false} settings={{}} draft={{}} />)
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
  })
})

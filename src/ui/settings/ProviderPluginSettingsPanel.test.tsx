// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProviderPluginSettingsPanel } from './ProviderPluginSettingsPanel'
import { ProvidersSettingsPanel } from './ProvidersSettingsPanel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('供应商插件管理面板与双模式供应商编辑器', () => {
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

  it('供应商插件管理面板展示插件信息并可一键基于插件新建供应商', async () => {
    const onCreateProviderWithPlugin = vi.fn()
    const plugin = {
      id: 'workbuddy',
      sourceId: 'workbuddy',
      name: 'WorkBuddy',
      description: '免费 DeepSeek 与多模型登录驱动',
      version: '0.1.0',
      eucliBoxCompatibility: { minimumVersion: '0.1.0', maximumVersionExclusive: '0.2.0' },
      compatibility: { compatible: true, reason: '', currentEucliBoxVersion: '0.1.40', requiredEucliBoxCompatibility: { minimumVersion: '0.1.0', maximumVersionExclusive: '0.2.0' } },
      hosting: { start: 'lazy', resident: true, restart: 'on-failure', stopTimeoutMs: 5000 },
      defaultProtocol: 'openai',
      authMethods: [{ id: 'browser', type: 'browser', label: '浏览器登录', description: '在浏览器中完成登录' }],
      status: 'active',
      enabled: true,
      configSchema: { type: 'object', properties: { edition: { type: 'string', title: '服务区域', description: '选择国内版或国际版' } } },
    }
    const controller = { actions: {} }

    await act(async () => {
      root.render(
        <ProviderPluginSettingsPanel
          controller={controller}
          loading={false}
          providerPlugins={{ items: [plugin], selectedPluginId: 'workbuddy', selectedPlugin: plugin, installStates: {} }}
          providerCapabilities={{ protocols: [{ value: 'openai', label: 'OpenAI 兼容', description: '' }] }}
          releaseView={null}
          onReleaseRefresh={() => {}}
          onCreateProviderWithPlugin={onCreateProviderWithPlugin}
        />,
      )
    })

    expect(host!.textContent).toContain('WorkBuddy')
    expect(host!.textContent).toContain('浏览器登录')
    expect(host!.textContent).toContain('服务区域')

    const createBtn = Array.from(host!.querySelectorAll('button')).find((b) => String(b.textContent || '').includes('用此插件新建供应商'))
    expect(createBtn).toBeTruthy()
    await act(async () => {
      createBtn!.click()
    })
    expect(onCreateProviderWithPlugin).toHaveBeenCalledWith('workbuddy')
  })

  it('供应商编辑器在供应商插件对接模式下隐藏 Key 表单并展示插件配置与认证区', async () => {
    const startAuth = vi.fn()
    const controller = {
      actions: {
        setDraft: vi.fn(),
        createProvider: vi.fn(),
        saveProvider: vi.fn(),
        refreshModels: vi.fn(),
        startProviderPluginAuth: startAuth,
        refreshProviderPluginAuthStatus: vi.fn(),
        logoutProviderPluginAuth: vi.fn(),
      },
    }
    const plugin = {
      id: 'workbuddy',
      sourceId: 'workbuddy',
      name: 'WorkBuddy',
      version: '0.1.0',
      status: 'active',
      enabled: true,
      defaultProtocol: 'openai',
      authMethods: [{ id: 'browser', type: 'browser', label: '浏览器登录', description: '网页登录' }],
      defaultConfig: { edition: 'china' },
      configSchema: { type: 'object', properties: { edition: { type: 'string', title: '服务区域' } } },
    }
    const provider = {
      id: 'p-wb',
      name: 'WorkBuddy 主号',
      connectionMode: 'provider_plugin',
      pluginId: 'workbuddy',
      pluginConfig: { edition: 'china' },
      registeredModels: [],
      modelsCache: { items: ['deepseek-v3'], protocols: { 'deepseek-v3': 'openai' }, fetchedAt: 1 },
    }
    const draft = {
      editProviderId: 'p-wb',
      providerName: 'WorkBuddy 主号',
      providerConnectionMode: 'provider_plugin',
      providerPluginId: 'workbuddy',
      providerPluginConfig: { edition: 'china' },
      providerRegisteredModels: [],
    }

    await act(async () => {
      root.render(
        <ProvidersSettingsPanel
          controller={controller}
          loading={false}
          providers={[provider]}
          draft={draft}
          models={null}
          providerCapabilities={{
            protocols: [{ value: 'openai', label: 'OpenAI 兼容', description: '' }],
            connectionModes: [
              { value: 'api', label: 'API 对接', description: '' },
              { value: 'provider_plugin', label: '供应商插件对接', description: '' },
            ],
            reasoningEfforts: [],
          }}
          providerPlugins={{
            items: [plugin],
            detailsById: { workbuddy: plugin },
            authStatusByProvider: { 'p-wb': { authenticated: false, accountLabel: '', methodId: '', expiresAt: '', needsReauth: false, message: '' } },
            authSessionByProvider: {},
            authBusyByProvider: {},
            authErrorByProvider: {},
          }}
        />,
      )
    })

    expect(host!.textContent).toContain('插件实例配置')
    expect(host!.textContent).toContain('账号认证')
    expect(host!.textContent).not.toContain('添加 Key')
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    const loginBtn = Array.from(host!.querySelectorAll('button')).find((b) => String(b.textContent || '').includes('浏览器登录'))
    expect(loginBtn).toBeTruthy()
    await act(async () => {
      loginBtn!.click()
    })
    expect(startAuth).toHaveBeenCalledWith('p-wb', 'browser')
  })

  it('多账号插件在供应商编辑器中展示已登录账号列表并支持手动切换与单号退出', async () => {
    const selectAccount = vi.fn()
    const logoutAuth = vi.fn()
    const controller = {
      actions: {
        setDraft: vi.fn(),
        createProvider: vi.fn(),
        saveProvider: vi.fn(),
        refreshModels: vi.fn(),
        startProviderPluginAuth: vi.fn(),
        refreshProviderPluginAuthStatus: vi.fn(),
        selectProviderPluginAuthAccount: selectAccount,
        logoutProviderPluginAuth: logoutAuth,
      },
    }
    const plugin = {
      id: 'openai-chatgpt',
      sourceId: 'openai-chatgpt',
      name: 'OpenAI ChatGPT 订阅',
      version: '0.1.0',
      status: 'active',
      enabled: true,
      defaultProtocol: 'openai',
      multiAccountAuth: true,
      authMethods: [{ id: 'chatgpt_oauth', type: 'browser', label: '使用 ChatGPT 官方账号登录', description: '浏览器 OAuth 授权' }],
      defaultConfig: {},
      configSchema: {},
    }
    const provider = {
      id: 'p-oai',
      name: 'ChatGPT 官方订阅',
      connectionMode: 'provider_plugin',
      pluginId: 'openai-chatgpt',
      pluginConfig: {},
      registeredModels: [],
      modelsCache: { items: [], protocols: {}, fetchedAt: 0 },
    }
    const draft = {
      editProviderId: 'p-oai',
      providerName: 'ChatGPT 官方订阅',
      providerConnectionMode: 'provider_plugin',
      providerPluginId: 'openai-chatgpt',
      providerPluginConfig: {},
      providerRegisteredModels: [],
    }

    await act(async () => {
      root.render(
        <ProvidersSettingsPanel
          controller={controller}
          loading={false}
          providers={[provider]}
          draft={draft}
          models={null}
          providerCapabilities={{
            protocols: [{ value: 'openai', label: 'OpenAI 兼容', description: '' }],
            connectionModes: [
              { value: 'api', label: 'API 对接', description: '' },
              { value: 'provider_plugin', label: '供应商插件对接', description: '' },
            ],
            reasoningEfforts: [],
          }}
          providerPlugins={{
            items: [plugin],
            detailsById: { 'openai-chatgpt': plugin },
            authStatusByProvider: {
              'p-oai': {
                authenticated: true,
                accountLabel: 'Alice',
                methodId: 'chatgpt_oauth',
                expiresAt: '',
                needsReauth: false,
                message: '',
                activeAccountId: 'acct-1',
                accounts: [
                  { id: 'acct-1', label: 'Alice', email: 'alice@example.com', methodId: 'chatgpt_oauth', active: true, expiresAt: '', needsReauth: false, message: '' },
                  { id: 'acct-2', label: 'Bob', email: 'bob@example.com', methodId: 'chatgpt_oauth', active: false, expiresAt: '', needsReauth: false, message: '' },
                ],
              },
            },
            authSessionByProvider: {},
            authBusyByProvider: {},
            authErrorByProvider: {},
          }}
        />,
      )
    })

    expect(host!.textContent).toContain('Alice')
    expect(host!.textContent).toContain('Bob')
    expect(host!.textContent).toContain('当前生效')
    expect(host!.textContent).toContain('可设为首选生效账号或按插件配置的多账号策略调度')
    expect(host!.textContent).not.toContain('不做自动轮询')

    const switchBtn = Array.from(host!.querySelectorAll('button')).find((b) => String(b.textContent || '').trim() === '设为生效')
    expect(switchBtn).toBeTruthy()
    await act(async () => {
      switchBtn!.click()
    })
    expect(selectAccount).toHaveBeenCalledWith('p-oai', 'acct-2')

    const logoutButtons = Array.from(host!.querySelectorAll('button')).filter((b) => String(b.textContent || '').trim() === '退出')
    expect(logoutButtons).toHaveLength(2)
    await act(async () => {
      logoutButtons[1]!.click()
    })
    expect(logoutAuth).toHaveBeenCalledWith('p-oai', 'acct-2')
  })
})

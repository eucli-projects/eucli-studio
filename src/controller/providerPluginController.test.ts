import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProviderPluginController } from './providerPluginController'

describe('供应商插件控制器', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('加载列表与详情并支持启停切换', async () => {
    const state: any = { providerPlugins: undefined }
    const netRequest = vi.fn(async (req: any) => {
      if (req.method === 'GET' && req.path === '/api/provider-plugins') {
        return {
          status: 200,
          body: [
            {
              id: 'workbuddy',
              name: 'WorkBuddy',
              version: '0.1.0',
              defaultProtocol: 'openai',
              status: 'active',
              enabled: true,
              authMethods: [{ id: 'browser', type: 'browser', label: '浏览器登录' }],
            },
          ],
        }
      }
      if (req.method === 'GET' && req.path === '/api/provider-plugins/workbuddy') {
        return {
          status: 200,
          body: {
            id: 'workbuddy',
            name: 'WorkBuddy',
            version: '0.1.0',
            defaultProtocol: 'openai',
            status: 'active',
            enabled: true,
            defaultConfig: { edition: 'china' },
            configSchema: { type: 'object', properties: { edition: { type: 'string' } } },
          },
        }
      }
      if (req.method === 'PUT' && req.path === '/api/provider-plugins/workbuddy/disable') {
        return {
          status: 200,
          body: { id: 'workbuddy', name: 'WorkBuddy', version: '0.1.0', status: 'active', enabled: false },
        }
      }
      return { status: 404, body: null }
    })

    const ctrl = createProviderPluginController({
      getState: () => state,
      getNetRequest: () => netRequest,
      emitScope: () => {},
    })

    await ctrl.refreshProviderPlugins(true)
    expect(state.providerPlugins.items).toHaveLength(1)
    expect(state.providerPlugins.selectedPlugin?.defaultConfig).toEqual({ edition: 'china' })
    expect(state.providerPlugins.detailsById.workbuddy?.configSchema?.type).toBe('object')

    await ctrl.setProviderPluginEnabled('workbuddy', false)
    expect(state.providerPlugins.items[0].enabled).toBe(false)
    expect(state.providerPlugins.selectedPlugin?.enabled).toBe(false)
    ctrl.dispose()
  })

  it('浏览器认证进入 pending 后自动轮询直到完成并可退出登录', async () => {
    vi.useFakeTimers()
    const state: any = { providerPlugins: undefined }
    let pollCount = 0
    const netRequest = vi.fn(async (req: any) => {
      if (req.method === 'POST' && req.path === '/api/providers/p1/plugin-auth/start') {
        return {
          status: 200,
          body: {
            status: 'pending',
            authSessionId: 'auth-1',
            methodId: 'browser',
            verificationUrl: 'https://copilot.tencent.com/login',
            instructions: '请在浏览器中完成登录',
          },
        }
      }
      if (req.method === 'POST' && req.path === '/api/providers/p1/plugin-auth/poll') {
        pollCount += 1
        if (pollCount === 1) {
          return { status: 200, body: { status: 'pending', authSessionId: 'auth-1' } }
        }
        return {
          status: 200,
          body: { status: 'completed', authenticated: true, accountLabel: 'alice@example.com', methodId: 'browser' },
        }
      }
      if (req.method === 'GET' && req.path === '/api/providers/p1/plugin-auth/status') {
        return { status: 200, body: { authenticated: true, accountLabel: 'alice@example.com', methodId: 'browser' } }
      }
      if (req.method === 'POST' && req.path === '/api/providers/p1/plugin-auth/logout') {
        return { status: 200, body: { ok: true } }
      }
      return { status: 404, body: null }
    })

    const ctrl = createProviderPluginController({
      getState: () => state,
      getNetRequest: () => netRequest,
      emitScope: () => {},
    })

    await ctrl.startProviderPluginAuth('p1', 'browser')
    expect(state.providerPlugins.authSessionByProvider.p1?.status).toBe('pending')

    await vi.advanceTimersByTimeAsync(2600)
    expect(pollCount).toBe(1)
    expect(state.providerPlugins.authSessionByProvider.p1?.status).toBe('pending')

    await vi.advanceTimersByTimeAsync(2600)
    expect(pollCount).toBe(2)
    expect(state.providerPlugins.authSessionByProvider.p1).toBeNull()
    expect(state.providerPlugins.authStatusByProvider.p1?.authenticated).toBe(true)
    expect(state.providerPlugins.authStatusByProvider.p1?.accountLabel).toBe('alice@example.com')

    await ctrl.logoutProviderPluginAuth('p1')
    expect(state.providerPlugins.authStatusByProvider.p1?.authenticated).toBe(false)
    ctrl.dispose()
  })

  it('刷新插件列表会清空陈旧详情缓存，重装恢复后能拉取最新配置与认证方式', async () => {
    const state: any = { providerPlugins: undefined }
    let repaired = false
    const netRequest = vi.fn(async (req: any) => {
      if (req.method === 'GET' && req.path === '/api/provider-plugins') {
        return {
          status: 200,
          body: [
            { id: 'opencode-zen-free', name: 'OpenCode Zen Free', version: '0.1.0', status: repaired ? 'active' : 'unavailable', enabled: true },
            { id: 'workbuddy', name: 'WorkBuddy', version: '0.1.0', status: repaired ? 'active' : 'unavailable', enabled: true },
          ],
        }
      }
      if (req.method === 'GET' && req.path === '/api/provider-plugins/opencode-zen-free') {
        return {
          status: 200,
          body: { id: 'opencode-zen-free', name: 'OpenCode Zen Free', version: '0.1.0', status: repaired ? 'active' : 'unavailable', enabled: true },
        }
      }
      if (req.method === 'GET' && req.path === '/api/provider-plugins/workbuddy') {
        if (!repaired) {
          return {
            status: 200,
            body: { id: 'workbuddy', name: 'WorkBuddy', version: '', status: 'unavailable', enabled: true, authMethods: [] },
          }
        }
        return {
          status: 200,
          body: {
            id: 'workbuddy',
            name: 'WorkBuddy',
            version: '0.1.0',
            status: 'active',
            enabled: true,
            defaultConfig: { edition: 'china' },
            configSchema: { type: 'object', properties: { edition: { type: 'string' } } },
            authMethods: [{ id: 'browser', type: 'browser', label: 'WorkBuddy 浏览器登录' }],
          },
        }
      }
      return { status: 404, body: null }
    })

    const ctrl = createProviderPluginController({
      getState: () => state,
      getNetRequest: () => netRequest,
      emitScope: () => {},
    })

    await ctrl.refreshProviderPlugins(true)
    await ctrl.openProviderPlugin('workbuddy')
    expect(state.providerPlugins.detailsById.workbuddy?.status).toBe('unavailable')

    repaired = true
    await ctrl.refreshProviderPlugins(true)
    const fresh = await ctrl.loadProviderPluginDetailCached('workbuddy')
    expect(fresh?.status).toBe('active')
    expect(fresh?.configSchema?.properties?.edition?.type).toBe('string')
    expect(fresh?.authMethods).toHaveLength(1)
    ctrl.dispose()
  })

  it('多账号插件支持保存多账号、手动切换生效账号以及按账号精准退出', async () => {
    const state: any = { providerPlugins: undefined }
    const netRequest = vi.fn(async (req: any) => {
      if (req.method === 'POST' && req.path === '/api/providers/p-oai/plugin-auth/select') {
        expect(req.body).toEqual({ accountId: 'acct-2' })
        return {
          status: 200,
          body: {
            authenticated: true,
            accountLabel: 'Work Account',
            activeAccountId: 'acct-2',
            accounts: [
              { id: 'acct-1', label: 'Personal', email: 'p@example.com', active: false },
              { id: 'acct-2', label: 'Work Account', email: 'w@example.com', active: true },
            ],
          },
        }
      }
      if (req.method === 'POST' && req.path === '/api/providers/p-oai/plugin-auth/logout') {
        if (req.body?.accountId === 'acct-2') {
          return {
            status: 200,
            body: {
              authenticated: false,
              accountLabel: '',
              activeAccountId: '',
              accounts: [
                { id: 'acct-1', label: 'Personal', email: 'p@example.com', active: false },
              ],
            },
          }
        }
        return {
          status: 200,
          body: { authenticated: false, accountLabel: '', activeAccountId: '', accounts: [] },
        }
      }
      return { status: 404, body: null }
    })

    const ctrl = createProviderPluginController({
      getState: () => state,
      getNetRequest: () => netRequest,
      emitScope: () => {},
    })

    await ctrl.selectProviderPluginAuthAccount('p-oai', 'acct-2')
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.activeAccountId).toBe('acct-2')
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.accounts).toHaveLength(2)

    await ctrl.logoutProviderPluginAuth('p-oai', 'acct-2')
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.authenticated).toBe(false)
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.activeAccountId).toBe('')
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.accounts).toHaveLength(1)

    await ctrl.logoutProviderPluginAuth('p-oai')
    expect(state.providerPlugins.authStatusByProvider['p-oai']?.accounts).toHaveLength(0)
    ctrl.dispose()
  })
})

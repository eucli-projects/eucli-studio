import { describe, expect, it } from 'vitest'
import {
  normalizeProviderPluginAuthResult,
  normalizeProviderPluginAuthStatus,
  normalizeProviderPluginDetail,
  normalizeProviderPluginSummaries,
  providerPluginAuthMethodLabel,
  providerPluginHostingLabel,
  providerPluginLocatorId,
  providerPluginStatusLabel,
} from './providerPlugin'

describe('供应商插件领域模型归一', () => {
  it('归一插件列表并过滤无身份项', () => {
    const list = normalizeProviderPluginSummaries([
      {
        id: 'workbuddy',
        sourceId: 'workbuddy',
        name: 'WorkBuddy',
        description: 'WorkBuddy 登录驱动',
        version: '0.1.0',
        defaultProtocol: 'openai',
        hosting: { start: 'lazy', resident: true, restart: 'on-failure', stopTimeoutMs: 5000 },
        authMethods: [
          { id: 'browser', type: 'browser', label: '浏览器登录', description: '扫码或网页登录' },
          { id: '', type: 'manual', label: '无效项' },
        ],
        status: 'active',
        installed: true,
        enabled: true,
      },
      { name: '缺少 ID' },
    ])
    expect(list).toHaveLength(1)
    expect(providerPluginLocatorId(list[0])).toBe('workbuddy')
    expect(list[0].defaultProtocol).toBe('openai')
    expect(list[0].authMethods).toHaveLength(1)
    expect(providerPluginHostingLabel(list[0].hosting)).toBe('常驻型')
    expect(providerPluginStatusLabel(list[0].status)).toBe('可用')
    expect(providerPluginAuthMethodLabel(list[0].authMethods[0])).toBe('浏览器登录')
  })

  it('归一插件详情保留默认配置与配置结构', () => {
    const detail = normalizeProviderPluginDetail({
      id: 'workbuddy',
      name: 'WorkBuddy',
      defaultConfig: { edition: 'china' },
      configSchema: { type: 'object', properties: { edition: { type: 'string' } } },
      status: 'active',
      enabled: true,
    })
    expect(detail.defaultConfig).toEqual({ edition: 'china' })
    expect(detail.configSchema?.type).toBe('object')
  })

  it('归一认证交互与状态事实', () => {
    const pending = normalizeProviderPluginAuthResult({
      status: 'pending',
      authSessionId: 'sess-1',
      methodId: 'browser',
      verificationUrl: 'https://example.com/login',
      userCode: 'ABCD-1234',
      instructions: '请在浏览器中确认',
    })
    expect(pending.status).toBe('pending')
    expect(pending.authSessionId).toBe('sess-1')
    expect(pending.verificationUrl).toBe('https://example.com/login')

    const status = normalizeProviderPluginAuthStatus({
      authenticated: true,
      accountLabel: 'user@example.com',
      methodId: 'browser',
      needsReauth: false,
      activeAccountId: 'acct-1',
      accounts: [
        { id: 'acct-1', label: '主账号', email: 'a@example.com', methodId: 'browser', active: true },
        { id: 'acct-2', label: '备用号', email: 'b@example.com', methodId: 'browser', active: false, needsReauth: true, message: '请重登' },
        { id: '', label: '无效项' },
      ],
    })
    expect(status.authenticated).toBe(true)
    expect(status.accountLabel).toBe('user@example.com')
    expect(status.activeAccountId).toBe('acct-1')
    expect(status.accounts).toHaveLength(2)
    expect(status.accounts[0]).toMatchObject({ id: 'acct-1', label: '主账号', email: 'a@example.com', active: true })
    expect(status.accounts[1]).toMatchObject({ id: 'acct-2', needsReauth: true, message: '请重登' })
  })

  it('归一多账号认证声明标志', () => {
    const detail = normalizeProviderPluginDetail({
      id: 'openai-chatgpt',
      name: 'OpenAI ChatGPT 订阅',
      multiAccountAuth: true,
      status: 'active',
      enabled: true,
    })
    expect(detail.multiAccountAuth).toBe(true)
  })
})

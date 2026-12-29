import { normalizeCompatibilityStatus, normalizeEucliBoxCompatibility, type CompatibilityStatus, type EucliBoxCompatibility } from './release'

export type ProviderPluginHosting = {
  start: string
  resident: boolean
  restart: string
  stopTimeoutMs: number
}

export type ProviderPluginAuthMethod = {
  id: string
  type: 'browser' | 'manual' | string
  label: string
  description: string
  inputSchema?: Record<string, any>
}

export type ProviderPluginSummary = {
  id: string
  sourceId: string
  name: string
  description: string
  version?: string
  eucliBoxCompatibility: EucliBoxCompatibility
  compatibility: CompatibilityStatus
  hosting: ProviderPluginHosting
  defaultProtocol: string
  multiAccountAuth?: boolean
  authMethods: ProviderPluginAuthMethod[]
  status: string
  statusMessage?: string
  installed?: boolean
  currentVersion?: string
  installStatus?: string
  installPhase?: string
  operationId?: string
  active?: boolean
  enabled: boolean
}

export type ProviderPluginDetail = ProviderPluginSummary & {
  defaultConfig?: Record<string, any>
  configSchema?: Record<string, any>
}

export type ProviderPluginAuthAccount = {
  id: string
  label: string
  email: string
  methodId: string
  active: boolean
  expiresAt: string
  needsReauth: boolean
  message: string
}

export type ProviderPluginAuthResult = {
  status: 'completed' | 'pending' | 'failed' | 'expired' | string
  authSessionId: string
  methodId: string
  verificationUrl: string
  userCode: string
  instructions: string
  authenticated: boolean
  accountLabel: string
  expiresAt: string
  needsReauth: boolean
  message: string
  activeAccountId: string
  accounts: ProviderPluginAuthAccount[]
}

export type ProviderPluginAuthStatus = {
  authenticated: boolean
  accountLabel: string
  methodId: string
  expiresAt: string
  needsReauth: boolean
  message: string
  activeAccountId: string
  accounts: ProviderPluginAuthAccount[]
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function objectMap(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, any>) } : {}
}

function normalizeHosting(value: unknown): ProviderPluginHosting {
  const box = value && typeof value === 'object' ? (value as any) : {}
  return {
    start: text(box.start),
    resident: box.resident === true,
    restart: text(box.restart),
    stopTimeoutMs: Number(box.stopTimeoutMs) || 0,
  }
}

export function normalizeProviderPluginAuthMethod(raw: unknown): ProviderPluginAuthMethod {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  const inputSchema = box.inputSchema && typeof box.inputSchema === 'object' && !Array.isArray(box.inputSchema)
    ? { ...(box.inputSchema as Record<string, any>) }
    : undefined
  return {
    id: text(box.id),
    type: text(box.type),
    label: text(box.label),
    description: text(box.description),
    ...(inputSchema ? { inputSchema } : {}),
  }
}

export function normalizeProviderPluginSummary(raw: unknown): ProviderPluginSummary {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  const authMethods = Array.isArray(box.authMethods)
    ? box.authMethods.map(normalizeProviderPluginAuthMethod).filter((item: ProviderPluginAuthMethod) => item.id)
    : []
  return {
    id: text(box.id),
    sourceId: text(box.sourceId),
    name: text(box.name),
    description: text(box.description),
    version: text(box.version),
    eucliBoxCompatibility: normalizeEucliBoxCompatibility(box.eucliBoxCompatibility),
    compatibility: normalizeCompatibilityStatus(box.compatibility),
    hosting: normalizeHosting(box.hosting),
    defaultProtocol: text(box.defaultProtocol),
    multiAccountAuth: box.multiAccountAuth === true,
    authMethods,
    status: text(box.status),
    statusMessage: text(box.statusMessage),
    installed: box.installed === true,
    currentVersion: text(box.currentVersion),
    installStatus: text(box.installStatus),
    installPhase: text(box.installPhase),
    operationId: text(box.operationId),
    active: box.active === true,
    enabled: box.enabled !== false,
  }
}

export function normalizeProviderPluginSummaries(raw: unknown): ProviderPluginSummary[] {
  const items = Array.isArray(raw) ? raw : []
  return items.map(normalizeProviderPluginSummary).filter(providerPluginLocatorId)
}

export function normalizeProviderPluginDetail(raw: unknown): ProviderPluginDetail {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  const summary = normalizeProviderPluginSummary(box)
  return {
    ...summary,
    defaultConfig: objectMap(box.defaultConfig),
    configSchema: objectMap(box.configSchema),
  }
}

export function normalizeProviderPluginAuthAccount(raw: unknown): ProviderPluginAuthAccount {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  return {
    id: text(box.id),
    label: text(box.label),
    email: text(box.email),
    methodId: text(box.methodId),
    active: box.active === true,
    expiresAt: text(box.expiresAt),
    needsReauth: box.needsReauth === true,
    message: text(box.message),
  }
}

function normalizeProviderPluginAuthAccounts(raw: unknown): ProviderPluginAuthAccount[] {
  const items = Array.isArray(raw) ? raw : []
  return items.map(normalizeProviderPluginAuthAccount).filter((item) => item.id)
}

export function normalizeProviderPluginAuthResult(raw: unknown): ProviderPluginAuthResult {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  return {
    status: text(box.status),
    authSessionId: text(box.authSessionId),
    methodId: text(box.methodId),
    verificationUrl: text(box.verificationUrl),
    userCode: text(box.userCode),
    instructions: text(box.instructions),
    authenticated: box.authenticated === true,
    accountLabel: text(box.accountLabel),
    expiresAt: text(box.expiresAt),
    needsReauth: box.needsReauth === true,
    message: text(box.message),
    activeAccountId: text(box.activeAccountId),
    accounts: normalizeProviderPluginAuthAccounts(box.accounts),
  }
}

export function normalizeProviderPluginAuthStatus(raw: unknown): ProviderPluginAuthStatus {
  const box = raw && typeof raw === 'object' ? (raw as any) : {}
  return {
    authenticated: box.authenticated === true,
    accountLabel: text(box.accountLabel),
    methodId: text(box.methodId),
    expiresAt: text(box.expiresAt),
    needsReauth: box.needsReauth === true,
    message: text(box.message),
    activeAccountId: text(box.activeAccountId),
    accounts: normalizeProviderPluginAuthAccounts(box.accounts),
  }
}

export function providerPluginLocatorId(plugin: Pick<ProviderPluginSummary, 'id' | 'sourceId'>): string {
  return text(plugin.id) || text(plugin.sourceId)
}

export function providerPluginHostingLabel(hosting: ProviderPluginHosting): string {
  if (!hosting || !hosting.start) return '未知类型'
  return hosting.resident ? '常驻型' : '按需型'
}

export function providerPluginStatusLabel(value: string): string {
  if (value === 'active') return '可用'
  if (value === 'unavailable') return '不可用'
  return value || '未知状态'
}

export function providerPluginAuthMethodLabel(method: Pick<ProviderPluginAuthMethod, 'type' | 'label' | 'id'>): string {
  if (text(method.label)) return text(method.label)
  if (method.type === 'browser') return '浏览器登录'
  if (method.type === 'manual') return '手动填写凭据'
  return text(method.id) || '认证'
}

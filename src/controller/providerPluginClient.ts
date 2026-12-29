import { normalizeArtifactInstallState, type ArtifactInstallState } from '../domain/release'
import {
  normalizeProviderPluginAuthResult,
  normalizeProviderPluginAuthStatus,
  normalizeProviderPluginDetail,
  normalizeProviderPluginSummaries,
  type ProviderPluginAuthResult,
  type ProviderPluginAuthStatus,
  type ProviderPluginDetail,
  type ProviderPluginSummary,
} from '../domain/providerPlugin'

type EbNetRequest = (req: any) => Promise<any>

export async function loadProviderPlugins(netRequest: EbNetRequest): Promise<ProviderPluginSummary[]> {
  const response = await netRequest({ method: 'GET', path: '/api/provider-plugins' })
  return normalizeProviderPluginSummaries(response?.body)
}

export async function loadProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ProviderPluginDetail> {
  const response = await netRequest({ method: 'GET', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}` })
  return normalizeProviderPluginDetail(response?.body)
}

export async function enableProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ProviderPluginDetail> {
  const response = await netRequest({ method: 'PUT', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/enable`, body: {} })
  return normalizeProviderPluginDetail(response?.body)
}

export async function disableProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ProviderPluginDetail> {
  const response = await netRequest({ method: 'PUT', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/disable`, body: {} })
  return normalizeProviderPluginDetail(response?.body)
}

export async function installProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ArtifactInstallState> {
  const response = await netRequest({ method: 'POST', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/install`, body: {} })
  return normalizeArtifactInstallState(response?.body)
}

export async function updateProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ArtifactInstallState> {
  const response = await netRequest({ method: 'POST', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/update`, body: {} })
  return normalizeArtifactInstallState(response?.body)
}

export async function cancelProviderPlugin(netRequest: EbNetRequest, pluginId: string): Promise<ArtifactInstallState> {
  const response = await netRequest({ method: 'POST', path: `/api/provider-plugins/${encodeURIComponent(pluginId)}/cancel`, body: {} })
  return normalizeArtifactInstallState(response?.body)
}

export async function startProviderPluginAuth(
  netRequest: EbNetRequest,
  providerId: string,
  request: { methodId: string; input?: Record<string, any> },
): Promise<ProviderPluginAuthResult> {
  const response = await netRequest({
    method: 'POST',
    path: `/api/providers/${encodeURIComponent(providerId)}/plugin-auth/start`,
    body: {
      methodId: String(request.methodId || '').trim(),
      ...(request.input && Object.keys(request.input).length ? { input: request.input } : {}),
    },
  })
  return normalizeProviderPluginAuthResult(response?.body)
}

export async function pollProviderPluginAuth(
  netRequest: EbNetRequest,
  providerId: string,
  authSessionId: string,
): Promise<ProviderPluginAuthResult> {
  const response = await netRequest({
    method: 'POST',
    path: `/api/providers/${encodeURIComponent(providerId)}/plugin-auth/poll`,
    body: { authSessionId: String(authSessionId || '').trim() },
  })
  return normalizeProviderPluginAuthResult(response?.body)
}

export async function loadProviderPluginAuthStatus(
  netRequest: EbNetRequest,
  providerId: string,
): Promise<ProviderPluginAuthStatus> {
  const response = await netRequest({
    method: 'GET',
    path: `/api/providers/${encodeURIComponent(providerId)}/plugin-auth/status`,
  })
  return normalizeProviderPluginAuthStatus(response?.body)
}

export async function selectProviderPluginAuthAccount(
  netRequest: EbNetRequest,
  providerId: string,
  accountId: string,
): Promise<ProviderPluginAuthStatus> {
  const response = await netRequest({
    method: 'POST',
    path: `/api/providers/${encodeURIComponent(providerId)}/plugin-auth/select`,
    body: { accountId: String(accountId || '').trim() },
  })
  return normalizeProviderPluginAuthStatus(response?.body)
}

export async function logoutProviderPluginAuth(
  netRequest: EbNetRequest,
  providerId: string,
  accountId?: string,
): Promise<ProviderPluginAuthStatus> {
  const trimmedAccountId = String(accountId || '').trim()
  const response = await netRequest({
    method: 'POST',
    path: `/api/providers/${encodeURIComponent(providerId)}/plugin-auth/logout`,
    body: trimmedAccountId ? { accountId: trimmedAccountId } : {},
  })
  return normalizeProviderPluginAuthStatus(response?.body)
}

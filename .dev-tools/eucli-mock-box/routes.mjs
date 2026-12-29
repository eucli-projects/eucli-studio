// HTTP route handlers for eucli-mock-box (providers, plugins, roles, sessions, runs, auxiliary endpoints).
import {
  cloneJson,
  defaultCapabilities,
  defaultRotationStrategies,
  summarizeProvider,
  summarizeProviderPlugin,
  summarizeRole,
  summarizeSession,
} from './state.mjs'
import { assessClientCompatibility, readJsonBody, sendData, sendError } from './http-utils.mjs'

async function handleMetadataRoutes({ req, res, method, pathname, state }) {
  if (method === 'GET' && pathname === '/api/capabilities') {
    sendData(res, 200, defaultCapabilities())
    return true
  }
  if (method === 'GET' && pathname === '/api/box/info') {
    const compat = assessClientCompatibility(req.headers, state.version)
    sendData(res, 200, {
      version: state.version,
      dataVersion: state.dataVersion,
      ...(compat ? { clientCompatibility: compat } : {}),
    })
    return true
  }
  if (method === 'GET' && pathname === '/api/artifact-installations') {
    const artifacts = Array.from(state.providerPlugins.values()).map((plugin) => ({
      artifact: { kind: 'provider-plugin', id: plugin.id },
      version: plugin.version,
      eucliBoxCompatibility: cloneJson(plugin.eucliBoxCompatibility),
    }))
    sendData(res, 200, { artifacts })
    return true
  }
  if (method === 'GET' && pathname === '/api/artifact-operations') {
    sendData(res, 200, { operations: [] })
    return true
  }
  if (method === 'GET' && pathname === '/api/release-candidates') {
    sendData(res, 200, { source: 'official', candidates: [] })
    return true
  }
  const installSourceMatch = /^\/api\/install-source\/([^/]+)$/.exec(pathname)
  if (installSourceMatch) {
    const kind = decodeURIComponent(installSourceMatch[1])
    if (method === 'GET') {
      sendData(res, 200, { kind, source: state.installSources[kind] || 'official', available: true })
      return true
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req)
      state.installSources[kind] = String(body.source || 'official')
      sendData(res, 200, { kind, source: state.installSources[kind], available: true })
      return true
    }
  }
  const sourcesMatch = /^\/api\/sources\/([^/]+)$/.exec(pathname)
  if (sourcesMatch && method === 'GET') {
    sendData(res, 200, {
      kind: decodeURIComponent(sourcesMatch[1]),
      sources: [{ name: 'official', kind: 'official', label: '官方源' }],
    })
    return true
  }
  return false
}

async function handleProviderAndModelRoutes({ req, res, method, pathname, state }) {
  if (method === 'GET' && pathname === '/api/providers') {
    sendData(res, 200, Array.from(state.providers.values()).map(summarizeProvider))
    return true
  }
  if (method === 'POST' && pathname === '/api/providers') {
    const body = await readJsonBody(req)
    if (!body.id || !body.name) {
      sendError(res, 400, 'gateway.invalid_request', 'provider id and name are required')
      return true
    }
    const now = new Date().toISOString()
    const existing = state.providers.get(body.id)
    state.providers.set(body.id, { ...existing, ...body, createdAt: existing?.createdAt || now, updatedAt: now })
    res.writeHead(204)
    res.end()
    return true
  }
  if (method === 'GET' && pathname === '/api/providers/model-request-config') {
    sendData(res, 200, cloneJson(state.modelRequestConfig))
    return true
  }
  if (method === 'PUT' && pathname === '/api/providers/model-request-config') {
    const body = await readJsonBody(req)
    state.modelRequestConfig = { ...state.modelRequestConfig, ...body, updatedAt: new Date().toISOString() }
    sendData(res, 200, cloneJson(state.modelRequestConfig))
    return true
  }
  const providerAuthStatusMatch = /^\/api\/providers\/([^/]+)\/plugin-auth\/status$/.exec(pathname)
  if (providerAuthStatusMatch && method === 'GET') {
    const providerId = decodeURIComponent(providerAuthStatusMatch[1])
    if (!state.providers.has(providerId)) {
      sendError(res, 404, 'provider.not_found', 'provider not found')
      return true
    }
    sendData(res, 200, { authenticated: true, accountLabel: 'mock-demo-account', methodId: 'manual' })
    return true
  }
  const providerDetailMatch = /^\/api\/providers\/([^/]+)$/.exec(pathname)
  if (providerDetailMatch) {
    const providerId = decodeURIComponent(providerDetailMatch[1])
    if (method === 'GET') {
      const provider = state.providers.get(providerId)
      if (!provider) {
        sendError(res, 404, 'provider.not_found', 'provider not found')
        return true
      }
      sendData(res, 200, cloneJson(provider))
      return true
    }
    if (method === 'DELETE') {
      state.providers.delete(providerId)
      res.writeHead(204)
      res.end()
      return true
    }
  }
  if (method === 'GET' && pathname === '/api/provider-plugins') {
    sendData(res, 200, Array.from(state.providerPlugins.values()).map(summarizeProviderPlugin))
    return true
  }
  const pluginInstallStateMatch = /^\/api\/provider-plugins\/([^/]+)\/install-state$/.exec(pathname)
  if (pluginInstallStateMatch && method === 'GET') {
    const pluginId = decodeURIComponent(pluginInstallStateMatch[1])
    sendData(res, 200, { artifact: { kind: 'provider-plugin', id: pluginId }, status: 'idle' })
    return true
  }
  const pluginToggleMatch = /^\/api\/provider-plugins\/([^/]+)\/(enable|disable)$/.exec(pathname)
  if (pluginToggleMatch && method === 'PUT') {
    const pluginId = decodeURIComponent(pluginToggleMatch[1])
    const plugin = state.providerPlugins.get(pluginId)
    if (!plugin) {
      sendError(res, 404, 'provider_plugin.not_found', 'provider plugin not found')
      return true
    }
    plugin.enabled = pluginToggleMatch[2] === 'enable'
    plugin.active = plugin.enabled
    plugin.status = plugin.enabled ? 'active' : 'unavailable'
    sendData(res, 200, cloneJson(plugin))
    return true
  }
  const pluginDetailMatch = /^\/api\/provider-plugins\/([^/]+)$/.exec(pathname)
  if (pluginDetailMatch && method === 'GET') {
    const pluginId = decodeURIComponent(pluginDetailMatch[1])
    const plugin = state.providerPlugins.get(pluginId)
    if (!plugin) {
      sendError(res, 404, 'provider_plugin.not_found', 'provider plugin not found')
      return true
    }
    sendData(res, 200, cloneJson(plugin))
    return true
  }
  if (method === 'GET' && pathname === '/api/model-groups') {
    sendData(res, 200, cloneJson(state.modelGroups))
    return true
  }
  if (method === 'PUT' && pathname === '/api/model-groups') {
    const body = await readJsonBody(req)
    state.modelGroups = Array.isArray(body) ? cloneJson(body) : []
    sendData(res, 200, cloneJson(state.modelGroups))
    return true
  }
  if (method === 'GET' && pathname === '/api/model-groups/strategies') {
    sendData(res, 200, defaultRotationStrategies())
    return true
  }
  return false
}

async function handleRoleAndSessionRoutes({ req, res, method, pathname, state, broadcastSessionChange }) {
  if (method === 'GET' && pathname === '/api/roles') {
    sendData(res, 200, Array.from(state.roles.values()).map(summarizeRole))
    return true
  }
  if (method === 'POST' && pathname === '/api/roles') {
    const body = await readJsonBody(req)
    if (!body.id || !body.name) {
      sendError(res, 400, 'gateway.invalid_request', 'role id and name are required')
      return true
    }
    const now = new Date().toISOString()
    const existing = state.roles.get(body.id)
    state.roles.set(body.id, { ...existing, ...body, createdAt: existing?.createdAt || now, updatedAt: now })
    if (!state.sessionsByRole.has(body.id)) state.sessionsByRole.set(body.id, new Map())
    res.writeHead(204)
    res.end()
    return true
  }
  if (/^\/api\/roles\/([^/]+)\/avatar$/.test(pathname)) {
    if (method === 'GET') {
      sendData(res, 200, '')
      return true
    }
    res.writeHead(204)
    res.end()
    return true
  }
  const roleSessionCreateMatch = /^\/api\/roles\/([^/]+)\/sessions\/create$/.exec(pathname)
  if (roleSessionCreateMatch && method === 'POST') {
    const roleId = decodeURIComponent(roleSessionCreateMatch[1])
    if (!state.roles.has(roleId)) {
      sendError(res, 404, 'role.not_found', 'role not found')
      return true
    }
    const body = await readJsonBody(req)
    const now = new Date().toISOString()
    const session = {
      id: state.nextId('session'),
      roleId,
      title: String(body.title || '新聊天').trim() || '新聊天',
      status: 'idle',
      version: 1,
      messages: [],
      metadata: {},
      createdAt: now,
      updatedAt: now,
      lastActive: now,
    }
    if (!state.sessionsByRole.has(roleId)) state.sessionsByRole.set(roleId, new Map())
    state.sessionsByRole.get(roleId).set(session.id, session)
    broadcastSessionChange(roleId, session.id, 'session_persisted', session.version)
    sendData(res, 201, cloneJson(session))
    return true
  }
  const roleSessionsListMatch = /^\/api\/roles\/([^/]+)\/sessions$/.exec(pathname)
  if (roleSessionsListMatch && method === 'GET') {
    const roleId = decodeURIComponent(roleSessionsListMatch[1])
    const bucket = state.sessionsByRole.get(roleId)
    sendData(res, 200, bucket ? Array.from(bucket.values()).map(summarizeSession) : [])
    return true
  }
  const roleSessionTitleMatch = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/title$/.exec(pathname)
  if (roleSessionTitleMatch && method === 'PATCH') {
    const roleId = decodeURIComponent(roleSessionTitleMatch[1])
    const sessionId = decodeURIComponent(roleSessionTitleMatch[2])
    const session = state.sessionsByRole.get(roleId)?.get(sessionId)
    if (!session) {
      sendError(res, 404, 'session.not_found', 'session not found')
      return true
    }
    const body = await readJsonBody(req)
    session.title = String(body.title || session.title).trim() || session.title
    session.version += 1
    session.updatedAt = new Date().toISOString()
    broadcastSessionChange(roleId, sessionId, 'session_persisted', session.version)
    sendData(res, 200, cloneJson(session))
    return true
  }
  const roleSessionSettingsMatch = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/settings$/.exec(pathname)
  if (roleSessionSettingsMatch && method === 'PATCH') {
    const roleId = decodeURIComponent(roleSessionSettingsMatch[1])
    const sessionId = decodeURIComponent(roleSessionSettingsMatch[2])
    const session = state.sessionsByRole.get(roleId)?.get(sessionId)
    if (!session) {
      sendError(res, 404, 'session.not_found', 'session not found')
      return true
    }
    const body = await readJsonBody(req)
    session.metadata = { ...(session.metadata || {}) }
    if (typeof body.streamEnabled === 'boolean') session.metadata.streamEnabled = String(body.streamEnabled)
    if (typeof body.reasoningEffort === 'string') session.metadata.reasoningEffort = body.reasoningEffort
    if (typeof body.permissionMode === 'string') session.metadata.permissionMode = body.permissionMode
    session.version += 1
    session.updatedAt = new Date().toISOString()
    sendData(res, 200, cloneJson(session))
    return true
  }
  const roleSessionDetailMatch = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)$/.exec(pathname)
  if (roleSessionDetailMatch) {
    const roleId = decodeURIComponent(roleSessionDetailMatch[1])
    const sessionId = decodeURIComponent(roleSessionDetailMatch[2])
    const bucket = state.sessionsByRole.get(roleId)
    if (method === 'GET') {
      const session = bucket?.get(sessionId)
      if (!session) {
        sendError(res, 404, 'session.not_found', 'session not found')
        return true
      }
      sendData(res, 200, cloneJson(session))
      return true
    }
    if (method === 'DELETE') {
      bucket?.delete(sessionId)
      res.writeHead(204)
      res.end()
      return true
    }
  }
  const roleDetailMatch = /^\/api\/roles\/([^/]+)$/.exec(pathname)
  if (roleDetailMatch) {
    const roleId = decodeURIComponent(roleDetailMatch[1])
    if (method === 'GET') {
      const role = state.roles.get(roleId)
      if (!role) {
        sendError(res, 404, 'role.not_found', 'role not found')
        return true
      }
      sendData(res, 200, cloneJson(role))
      return true
    }
    if (method === 'DELETE') {
      state.roles.delete(roleId)
      state.sessionsByRole.delete(roleId)
      res.writeHead(204)
      res.end()
      return true
    }
  }
  return false
}

async function handleRunRoutes({ req, res, method, pathname, state, broadcastEvent, broadcastSessionChange, executeMockRun, interjections }) {
  if (method === 'GET' && pathname === '/api/runs') {
    const active = Array.from(state.runs.values())
      .filter((r) => r.status === 'running' || r.status === 'created' || r.status === 'waiting_confirmation')
      .map(cloneJson)
    sendData(res, 200, active)
    return true
  }
  if (method === 'POST' && pathname === '/api/runs') {
    const body = await readJsonBody(req)
    const roleId = String(body.roleId || '').trim()
    const role = state.roles.get(roleId)
    if (!role) {
      sendError(res, 404, 'role.not_found', `role not found: ${roleId}`)
      return true
    }
    const messageText = String(body.message || '').trim()
    const attachments = Array.isArray(body.attachments) ? cloneJson(body.attachments) : []
    const userMessageId = String(body.userMessageId || '').trim()
    const contextMessageId = String(body.contextMessageId || '').trim()
    if (!messageText && attachments.length === 0 && !userMessageId && !contextMessageId) {
      sendError(res, 400, 'gateway.invalid_request', 'message is required')
      return true
    }
    if (!state.sessionsByRole.has(roleId)) state.sessionsByRole.set(roleId, new Map())
    const bucket = state.sessionsByRole.get(roleId)
    let sessionId = String(body.sessionId || '').trim()
    const workspaceId = String(body.workspaceId || '').trim()
    const explicitParentMessageId = String(body.parentMessageId || '').trim()

    // 对齐 eucli-box v0.1.48 StartRun 原子插话语义：普通消息发送命中同会话活动运行（或其前沿节点）时
    // 原子汇入该运行的插话队列，返回 deliveryMode="interjected" 与队列回执，绝不另起并发 run。
    if (!userMessageId && !contextMessageId && sessionId && !messageText.startsWith('/')) {
      const coalesced = interjections?.tryStartRunInterjection({
        roleId,
        workspaceId,
        sessionId,
        parentMessageId: explicitParentMessageId,
        message: messageText,
        attachments,
      })
      if (coalesced) {
        sendData(res, 201, {
          ...cloneJson(coalesced.runState),
          deliveryMode: 'interjected',
          interjection: coalesced.receipt,
        })
        return true
      }
    }

    const now = new Date().toISOString()
    let session = sessionId ? bucket.get(sessionId) : null
    if (!session) {
      sessionId = sessionId || state.nextId('session')
      session = {
        id: sessionId,
        roleId,
        title: messageText.slice(0, 32) || '新聊天',
        status: 'idle',
        version: 1,
        messages: [],
        metadata: {},
        createdAt: now,
        updatedAt: now,
        lastActive: now,
      }
      bucket.set(sessionId, session)
    }

    const parentMessageId =
      explicitParentMessageId ||
      (session.messages.length > 0 ? session.messages[session.messages.length - 1].id : '')
    const userMsg = {
      id: state.nextId('msg-user'),
      type: 'user',
      content: messageText,
      ...(parentMessageId ? { parentMessageId } : {}),
      createdAt: now,
      updatedAt: now,
    }
    session.messages.push(userMsg)
    session.status = 'running'
    session.version = Number(session.version || 1) + 1
    session.updatedAt = now
    session.lastActive = now

    const runState = {
      id: state.nextId('run'),
      roleId,
      workspaceId,
      sessionId: session.id,
      inputMessageId: userMsg.id,
      lastMessageId: userMsg.id,
      dependencyMessageIds: [],
      stream: body.stream !== false,
      status: 'running',
      reason: '',
      retry: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    }
    state.runs.set(runState.id, runState)
    interjections?.trackOwnedMessage(runState.id, userMsg.id)
    broadcastSessionChange(roleId, session.id, 'message_added', session.version)
    sendData(res, 201, {
      ...cloneJson(runState),
      deliveryMode: 'started',
    })
    executeMockRun(runState, role, session, userMsg, body)
    return true
  }
  if (interjections && (await interjections.handleRequest(req, res, method, pathname))) {
    return true
  }
  const runCancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(pathname)
  if (runCancelMatch && method === 'POST') {
    const runId = decodeURIComponent(runCancelMatch[1])
    const runState = state.runs.get(runId)
    if (runState && runState.status === 'running') {
      runState.status = 'cancelled'
      runState.updatedAt = new Date().toISOString()
      interjections?.returnAllOnTerminal(runState, 'cancelled')
      broadcastEvent({
        id: state.nextId('evt'),
        runId,
        type: 'run_cancelled',
        payload: cloneJson(runState),
        createdAt: runState.updatedAt,
      })
    }
    res.writeHead(204)
    res.end()
    return true
  }
  const runGetMatch = /^\/api\/runs\/([^/]+)$/.exec(pathname)
  if (runGetMatch && method === 'GET') {
    const runId = decodeURIComponent(runGetMatch[1])
    const runState = state.runs.get(runId)
    if (!runState) {
      sendError(res, 404, 'runtime.not_found', 'run not found')
      return true
    }
    sendData(res, 200, cloneJson(runState))
    return true
  }
  return false
}

async function handleAuxiliaryRoutes({ req, res, method, pathname, state }) {
  if (pathname === '/api/sessions/favorites') {
    if (method === 'GET') {
      sendData(res, 200, cloneJson(state.favorites))
      return true
    }
    if (method === 'PUT') {
      state.favorites = cloneJson(await readJsonBody(req))
      sendData(res, 200, cloneJson(state.favorites))
      return true
    }
  }
  if (pathname === '/api/sessions/desks') {
    if (method === 'GET') {
      sendData(res, 200, cloneJson(state.desks))
      return true
    }
    if (method === 'PUT') {
      state.desks = cloneJson(await readJsonBody(req))
      sendData(res, 200, cloneJson(state.desks))
      return true
    }
  }
  const assistMatch = /^\/api\/assist\/(mermaid-fix|chat-title|stickers\/name|context-compression)\/config$/.exec(pathname)
  if (assistMatch) {
    const key = assistMatch[1]
    if (method === 'GET') {
      sendData(res, 200, cloneJson(state.assistConfigs[key]))
      return true
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req)
      state.assistConfigs[key] = { ...state.assistConfigs[key], ...body, updatedAt: new Date().toISOString() }
      sendData(res, 200, cloneJson(state.assistConfigs[key]))
      return true
    }
  }
  if (pathname === '/api/tools/work-directory') {
    if (method === 'GET') {
      sendData(res, 200, cloneJson(state.toolWorkDirectory))
      return true
    }
    if (method === 'PUT') {
      const body = await readJsonBody(req)
      state.toolWorkDirectory = {
        directory: String(body.directory || '').trim(),
        updatedAt: new Date().toISOString(),
      }
      sendData(res, 200, cloneJson(state.toolWorkDirectory))
      return true
    }
  }
  if (method !== 'GET') return false

  const staticGetRoutes = {
    '/api/workspaces': () => Array.from(state.workspaces.values()).map(cloneJson),
    '/api/stickers': () => cloneJson(state.stickers),
    '/api/hook-prompts': () => cloneJson(state.hookPrompts),
    '/api/placeholders': () => cloneJson(state.placeholders),
    '/api/placeholders/problems': () => [],
    '/api/placeholders/plugin-interfaces': () => [],
    '/api/system-plugins': () => cloneJson(state.systemPlugins),
    '/api/tools': () => cloneJson(state.tools),
    '/api/tools/auto-async/config': () => cloneJson(state.toolAutoAsyncConfig),
    '/api/tools/parallel-limit/config': () => cloneJson(state.toolParallelLimitConfig),
    '/api/conversation-image/config': () => cloneJson(state.conversationImageConfig),
    '/api/request-records': () => [],
    '/api/request-records/config': () => cloneJson(state.requestRecordConfig),
    '/api/access/persistent-ports': () => [],
    '/api/access/persistent-keys': () => [],
    '/api/access/relay-keys': () => [],
    '/api/async-tool-tasks': () => [],
  }
  if (Object.hasOwn(staticGetRoutes, pathname)) {
    sendData(res, 200, staticGetRoutes[pathname]())
    return true
  }
  if (/^\/api\/prompt-library\/[^/]+$/.test(pathname)) {
    sendData(res, 200, { prompts: [] })
    return true
  }
  if (/^\/api\/prompt-folders\/[^/]+$/.test(pathname)) {
    sendData(res, 200, { folders: [] })
    return true
  }
  if (/^\/api\/tasks\/[^/]+$/.test(pathname)) {
    sendData(res, 200, { nodes: [] })
    return true
  }
  return false
}

export async function dispatchMockBusinessRoute(ctx) {
  for (const handler of [
    handleMetadataRoutes,
    handleProviderAndModelRoutes,
    handleRoleAndSessionRoutes,
    handleRunRoutes,
    handleAuxiliaryRoutes,
  ]) {
    if (await handler(ctx)) return true
  }
  return false
}

// Deterministic HTTP + WebSocket mock server implementing the real eucli-box protocol.
import http from 'node:http'
import {
  DEFAULT_API_KEY,
  cloneJson,
  createMockBoxState,
  createReadyStartupStatus,
  defaultCapabilities,
  defaultRotationStrategies,
  summarizeProvider,
  summarizeProviderPlugin,
  summarizeRole,
  summarizeSession,
} from './state.mjs'
import { acceptWebSocket, rejectUpgrade } from './ws.mjs'

function parseSemver(raw) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(raw || '').trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareSemver(left, right) {
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1
  }
  return 0
}

export function assessClientCompatibility(headers, boxVersion) {
  const clientVersion = String(headers['x-eucli-studio-version'] || '').trim()
  const minimumVersion = String(headers['x-eucli-studio-minimum-box-version'] || '').trim()
  const maximumVersionExclusive = String(headers['x-eucli-studio-maximum-box-version'] || '').trim()
  if (!clientVersion && !minimumVersion && !maximumVersionExclusive) return null

  const required = { minimumVersion, maximumVersionExclusive }
  const current = parseSemver(boxVersion)
  const min = parseSemver(minimumVersion)
  const max = parseSemver(maximumVersionExclusive)
  if (!current || !min || !max) {
    return {
      compatible: false,
      reason: `版本格式无效（current=${boxVersion}, range=[${minimumVersion}, ${maximumVersionExclusive})）`,
      currentEucliBoxVersion: boxVersion,
      requiredEucliBoxCompatibility: required,
    }
  }
  const ok = compareSemver(current, min) >= 0 && compareSemver(current, max) < 0
  return {
    compatible: ok,
    ...(ok ? {} : { reason: `eucli-box ${boxVersion} 不在客户端适用范围 [${minimumVersion}, ${maximumVersionExclusive}) 内` }),
    currentEucliBoxVersion: boxVersion,
    requiredEucliBoxCompatibility: required,
  }
}

function extractRequestKey(req, urlObj) {
  const auth = String(req.headers.authorization || '').trim()
  if (auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim()
  }
  return String(urlObj.searchParams.get('token') || '').trim()
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendData(res, statusCode, data) {
  sendJson(res, statusCode, { data })
}

function sendError(res, statusCode, code, message, details) {
  const payload = {
    code,
    message,
    system: 'gateway',
    ...(details === undefined ? {} : { details }),
  }
  sendJson(res, statusCode, { error: payload })
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    req.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > 16 * 1024 * 1024) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(text))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function splitReplyIntoChunks(replyText) {
  const chars = Array.from(String(replyText || ''))
  if (chars.length <= 6) return [chars.join('')]
  const size = Math.max(1, Math.ceil(chars.length / 3))
  const chunks = []
  for (let i = 0; i < chars.length; i += size) {
    chunks.push(chars.slice(i, i + size).join(''))
  }
  return chunks
}

function defaultReplyBuilder(runRequest) {
  return `MockBox 回复：已收到「${String(runRequest.message || '').trim()}」`
}

export async function startMockBoxServer(options = {}) {
  const host = String(options.host || '127.0.0.1')
  const requestedPort = Number.isInteger(options.port) ? options.port : 0
  const apiKey = options.apiKey !== undefined ? String(options.apiKey) : DEFAULT_API_KEY
  const chunkDelayMs = Number.isFinite(options.chunkDelayMs) ? Math.max(0, Number(options.chunkDelayMs)) : 25
  const replyBuilder = typeof options.replyBuilder === 'function' ? options.replyBuilder : defaultReplyBuilder

  const state = createMockBoxState(options)
  const wsClients = new Set()
  const activeTimers = new Set()
  const requestLog = []

  const scheduleTimer = (fn, ms) => {
    const timer = setTimeout(() => {
      activeTimers.delete(timer)
      fn()
    }, ms)
    activeTimers.add(timer)
    return timer
  }

  const broadcastEvent = (event) => {
    for (const client of wsClients) {
      if (client.isOpen()) {
        client.sendJson(event)
      }
    }
  }

  const broadcastSessionChange = (roleId, sessionId, changeType, version) => {
    broadcastEvent({
      targetKind: changeType === 'session_persisted' ? 'session' : 'message',
      location: {
        kind: 'role',
        roleId,
        sessionId,
      },
      changeType,
      version,
      occurredAt: new Date().toISOString(),
    })
  }

  const resolveRequestModel = (role, modelOverride) => {
    if (modelOverride && modelOverride.providerId && modelOverride.modelId) {
      const provider = state.providers.get(modelOverride.providerId)
      return {
        providerId: modelOverride.providerId,
        providerName: provider?.name || modelOverride.providerName || modelOverride.providerId,
        modelId: modelOverride.modelId,
      }
    }
    const candidates = role?.modelConfig?.candidates || []
    const defaultId = role?.modelConfig?.defaultCandidateId || ''
    const chosen = candidates.find((c) => c.id === defaultId) || candidates[0]
    const coord = chosen?.coordinate || {}
    const providerId = coord.providerId || 'provider-api-demo'
    const provider = state.providers.get(providerId)
    return {
      providerId,
      providerName: provider?.name || coord.providerName || providerId,
      modelId: coord.modelId || 'mock-gpt-4o',
    }
  }

  const executeMockRun = (runState, role, session, userMsg, requestBody) => {
    const assistantMsgId = state.nextId('msg-assistant')
    const createdAt = new Date().toISOString()
    const replyText = String(replyBuilder({ ...requestBody, roleId: role.id, sessionId: session.id }))
    const chunks = splitReplyIntoChunks(replyText)
    const requestModel = resolveRequestModel(role, requestBody.modelOverride)

    const isCancelled = () => {
      const live = state.runs.get(runState.id)
      return !live || live.status === 'cancelled'
    }

    scheduleTimer(() => {
      if (isCancelled()) return
      broadcastEvent({
        id: state.nextId('evt'),
        runId: runState.id,
        type: 'run_started',
        payload: cloneJson(runState),
        createdAt: new Date().toISOString(),
      })

      let accumulated = ''
      const emitChunk = (index) => {
        if (isCancelled()) return
        if (index < chunks.length) {
          const delta = chunks[index]
          accumulated += delta
          broadcastEvent({
            id: state.nextId('evt'),
            runId: runState.id,
            type: 'assistant_message_delta',
            payload: {
              runId: runState.id,
              roleId: role.id,
              sessionId: session.id,
              messageId: assistantMsgId,
              parentMessageId: userMsg.id,
              messageType: 'assistant',
              messageCreatedAt: createdAt,
              stream: true,
              status: 'running',
              contentDelta: delta,
              createdAt: new Date().toISOString(),
            },
            createdAt: new Date().toISOString(),
          })
          scheduleTimer(() => emitChunk(index + 1), chunkDelayMs)
          return
        }

        const finishedAt = new Date().toISOString()
        const assistantMsg = {
          id: assistantMsgId,
          type: 'assistant',
          content: accumulated,
          parentMessageId: userMsg.id,
          parts: [
            {
              id: state.nextId('part'),
              type: 'text',
              text: accumulated,
              createdAt,
              updatedAt: finishedAt,
            },
          ],
          requestModel,
          modelDurationMs: Math.max(15, chunks.length * Math.max(1, chunkDelayMs)),
          firstTokenMs: Math.max(5, chunkDelayMs),
          createdAt,
          updatedAt: finishedAt,
        }
        session.messages.push(assistantMsg)
        session.status = 'idle'
        session.version = Number(session.version || 1) + 1
        session.updatedAt = finishedAt
        session.lastActive = finishedAt

        runState.status = 'completed'
        runState.lastMessageId = assistantMsgId
        runState.updatedAt = finishedAt

        broadcastEvent({
          id: state.nextId('evt'),
          runId: runState.id,
          type: 'assistant_message_update',
          payload: {
            runId: runState.id,
            roleId: role.id,
            sessionId: session.id,
            stream: runState.stream,
            status: 'completed',
            message: cloneJson(assistantMsg),
            createdAt: finishedAt,
          },
          createdAt: finishedAt,
        })
        broadcastSessionChange(role.id, session.id, 'session_persisted', session.version)
        broadcastEvent({
          id: state.nextId('evt'),
          runId: runState.id,
          type: 'run_completed',
          payload: cloneJson(runState),
          createdAt: finishedAt,
        })
      }

      scheduleTimer(() => emitChunk(0), chunkDelayMs)
    }, Math.min(20, chunkDelayMs))
  }

  const handleHttpRequest = async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const pathname = urlObj.pathname
    const method = String(req.method || 'GET').toUpperCase()
    requestLog.push({ method, path: pathname, at: Date.now() })

    if (apiKey !== '') {
      const provided = extractRequestKey(req, urlObj)
      if (provided !== apiKey) {
        sendError(res, 401, 'gateway.unauthorized', 'eucli-box key mismatch')
        return
      }
    }

    // Internal test-control endpoints for CLI/external drivers
    if (method === 'POST' && pathname === '/__mock/migration/progress') {
      const body = await readJsonBody(req)
      state.startup = { ...state.startup, ...body, ready: Boolean(body.ready) }
      sendData(res, 200, cloneJson(state.startup))
      return
    }
    if (method === 'POST' && pathname === '/__mock/migration/complete') {
      state.startup = createReadyStartupStatus()
      sendData(res, 200, cloneJson(state.startup))
      return
    }

    // Release endpoint is always allowed (including during migration, matching StartupGate)
    if (method === 'GET' && pathname === '/api/release') {
      const info = {
        version: state.version,
        dataVersion: state.dataVersion,
        startup: cloneJson(state.startup),
      }
      const compat = assessClientCompatibility(req.headers, state.version)
      if (compat) info.clientCompatibility = compat
      sendData(res, 200, info)
      return
    }

    // Startup migration gate: reject all non-release business traffic with 503
    if (state.startup && !state.startup.ready) {
      sendError(
        res,
        503,
        'gateway.box_migrating',
        state.startup.message || 'eucli-box 正在升级数据，请稍候完成后再试',
        cloneJson(state.startup),
      )
      return
    }

    // Client compatibility gate on ready business routes
    if (pathname !== '/api/artifact-installations' && pathname !== '/api/release-candidates') {
      const compat = assessClientCompatibility(req.headers, state.version)
      if (compat && !compat.compatible) {
        sendError(res, 409, 'gateway.incompatible_client', compat.reason || 'client incompatible', compat)
        return
      }
    }

    // Capabilities & release/box metadata
    if (method === 'GET' && pathname === '/api/capabilities') {
      sendData(res, 200, defaultCapabilities())
      return
    }
    if (method === 'GET' && pathname === '/api/box/info') {
      const compat = assessClientCompatibility(req.headers, state.version)
      sendData(res, 200, {
        version: state.version,
        dataVersion: state.dataVersion,
        ...(compat ? { clientCompatibility: compat } : {}),
      })
      return
    }
    if (method === 'GET' && pathname === '/api/artifact-installations') {
      const artifacts = Array.from(state.providerPlugins.values()).map((plugin) => ({
        artifact: { kind: 'provider-plugin', id: plugin.id },
        version: plugin.version,
        eucliBoxCompatibility: cloneJson(plugin.eucliBoxCompatibility),
      }))
      sendData(res, 200, { artifacts })
      return
    }
    if (method === 'GET' && pathname === '/api/artifact-operations') {
      sendData(res, 200, { operations: [] })
      return
    }
    if (method === 'GET' && pathname === '/api/release-candidates') {
      sendData(res, 200, { source: 'official', candidates: [] })
      return
    }
    const installSourceMatch = /^\/api\/install-source\/([^/]+)$/.exec(pathname)
    if (installSourceMatch) {
      const kind = decodeURIComponent(installSourceMatch[1])
      if (method === 'GET') {
        sendData(res, 200, { kind, source: state.installSources[kind] || 'official', available: true })
        return
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req)
        state.installSources[kind] = String(body.source || 'official')
        sendData(res, 200, { kind, source: state.installSources[kind], available: true })
        return
      }
    }
    const sourcesMatch = /^\/api\/sources\/([^/]+)$/.exec(pathname)
    if (sourcesMatch && method === 'GET') {
      sendData(res, 200, {
        kind: decodeURIComponent(sourcesMatch[1]),
        sources: [{ name: 'official', kind: 'official', label: '官方源' }],
      })
      return
    }

    // Providers
    if (method === 'GET' && pathname === '/api/providers') {
      sendData(res, 200, Array.from(state.providers.values()).map(summarizeProvider))
      return
    }
    if (method === 'POST' && pathname === '/api/providers') {
      const body = await readJsonBody(req)
      if (!body.id || !body.name) {
        sendError(res, 400, 'gateway.invalid_request', 'provider id and name are required')
        return
      }
      const now = new Date().toISOString()
      const existing = state.providers.get(body.id)
      state.providers.set(body.id, {
        ...existing,
        ...body,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      })
      res.writeHead(204)
      res.end()
      return
    }
    if (method === 'GET' && pathname === '/api/providers/model-request-config') {
      sendData(res, 200, cloneJson(state.modelRequestConfig))
      return
    }
    if (method === 'PUT' && pathname === '/api/providers/model-request-config') {
      const body = await readJsonBody(req)
      state.modelRequestConfig = { ...state.modelRequestConfig, ...body, updatedAt: new Date().toISOString() }
      sendData(res, 200, cloneJson(state.modelRequestConfig))
      return
    }
    const providerAuthStatusMatch = /^\/api\/providers\/([^/]+)\/plugin-auth\/status$/.exec(pathname)
    if (providerAuthStatusMatch && method === 'GET') {
      const providerId = decodeURIComponent(providerAuthStatusMatch[1])
      const provider = state.providers.get(providerId)
      if (!provider) {
        sendError(res, 404, 'provider.not_found', 'provider not found')
        return
      }
      sendData(res, 200, {
        authenticated: true,
        accountLabel: 'mock-demo-account',
        methodId: 'manual',
      })
      return
    }
    const providerDetailMatch = /^\/api\/providers\/([^/]+)$/.exec(pathname)
    if (providerDetailMatch) {
      const providerId = decodeURIComponent(providerDetailMatch[1])
      if (method === 'GET') {
        const provider = state.providers.get(providerId)
        if (!provider) {
          sendError(res, 404, 'provider.not_found', 'provider not found')
          return
        }
        sendData(res, 200, cloneJson(provider))
        return
      }
      if (method === 'DELETE') {
        state.providers.delete(providerId)
        res.writeHead(204)
        res.end()
        return
      }
    }

    // Provider Plugins
    if (method === 'GET' && pathname === '/api/provider-plugins') {
      sendData(res, 200, Array.from(state.providerPlugins.values()).map(summarizeProviderPlugin))
      return
    }
    const pluginInstallStateMatch = /^\/api\/provider-plugins\/([^/]+)\/install-state$/.exec(pathname)
    if (pluginInstallStateMatch && method === 'GET') {
      const pluginId = decodeURIComponent(pluginInstallStateMatch[1])
      sendData(res, 200, { artifact: { kind: 'provider-plugin', id: pluginId }, status: 'idle' })
      return
    }
    const pluginToggleMatch = /^\/api\/provider-plugins\/([^/]+)\/(enable|disable)$/.exec(pathname)
    if (pluginToggleMatch && method === 'PUT') {
      const pluginId = decodeURIComponent(pluginToggleMatch[1])
      const plugin = state.providerPlugins.get(pluginId)
      if (!plugin) {
        sendError(res, 404, 'provider_plugin.not_found', 'provider plugin not found')
        return
      }
      plugin.enabled = pluginToggleMatch[2] === 'enable'
      plugin.active = plugin.enabled
      plugin.status = plugin.enabled ? 'active' : 'unavailable'
      sendData(res, 200, cloneJson(plugin))
      return
    }
    const pluginDetailMatch = /^\/api\/provider-plugins\/([^/]+)$/.exec(pathname)
    if (pluginDetailMatch && method === 'GET') {
      const pluginId = decodeURIComponent(pluginDetailMatch[1])
      const plugin = state.providerPlugins.get(pluginId)
      if (!plugin) {
        sendError(res, 404, 'provider_plugin.not_found', 'provider plugin not found')
        return
      }
      sendData(res, 200, cloneJson(plugin))
      return
    }

    // Model groups
    if (method === 'GET' && pathname === '/api/model-groups') {
      sendData(res, 200, cloneJson(state.modelGroups))
      return
    }
    if (method === 'PUT' && pathname === '/api/model-groups') {
      const body = await readJsonBody(req)
      state.modelGroups = Array.isArray(body) ? cloneJson(body) : []
      sendData(res, 200, cloneJson(state.modelGroups))
      return
    }
    if (method === 'GET' && pathname === '/api/model-groups/strategies') {
      sendData(res, 200, defaultRotationStrategies())
      return
    }

    // Roles & Role Sessions
    if (method === 'GET' && pathname === '/api/roles') {
      sendData(res, 200, Array.from(state.roles.values()).map(summarizeRole))
      return
    }
    if (method === 'POST' && pathname === '/api/roles') {
      const body = await readJsonBody(req)
      if (!body.id || !body.name) {
        sendError(res, 400, 'gateway.invalid_request', 'role id and name are required')
        return
      }
      const now = new Date().toISOString()
      const existing = state.roles.get(body.id)
      state.roles.set(body.id, {
        ...existing,
        ...body,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      })
      if (!state.sessionsByRole.has(body.id)) {
        state.sessionsByRole.set(body.id, new Map())
      }
      res.writeHead(204)
      res.end()
      return
    }
    const roleAvatarMatch = /^\/api\/roles\/([^/]+)\/avatar$/.exec(pathname)
    if (roleAvatarMatch) {
      if (method === 'GET') {
        sendData(res, 200, '')
        return
      }
      res.writeHead(204)
      res.end()
      return
    }
    const roleSessionCreateMatch = /^\/api\/roles\/([^/]+)\/sessions\/create$/.exec(pathname)
    if (roleSessionCreateMatch && method === 'POST') {
      const roleId = decodeURIComponent(roleSessionCreateMatch[1])
      if (!state.roles.has(roleId)) {
        sendError(res, 404, 'role.not_found', 'role not found')
        return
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
      return
    }
    const roleSessionsListMatch = /^\/api\/roles\/([^/]+)\/sessions$/.exec(pathname)
    if (roleSessionsListMatch && method === 'GET') {
      const roleId = decodeURIComponent(roleSessionsListMatch[1])
      const bucket = state.sessionsByRole.get(roleId)
      const list = bucket ? Array.from(bucket.values()).map(summarizeSession) : []
      sendData(res, 200, list)
      return
    }
    const roleSessionTitleMatch = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/title$/.exec(pathname)
    if (roleSessionTitleMatch && method === 'PATCH') {
      const roleId = decodeURIComponent(roleSessionTitleMatch[1])
      const sessionId = decodeURIComponent(roleSessionTitleMatch[2])
      const session = state.sessionsByRole.get(roleId)?.get(sessionId)
      if (!session) {
        sendError(res, 404, 'session.not_found', 'session not found')
        return
      }
      const body = await readJsonBody(req)
      session.title = String(body.title || session.title).trim() || session.title
      session.version += 1
      session.updatedAt = new Date().toISOString()
      broadcastSessionChange(roleId, sessionId, 'session_persisted', session.version)
      sendData(res, 200, cloneJson(session))
      return
    }
    const roleSessionSettingsMatch = /^\/api\/roles\/([^/]+)\/sessions\/([^/]+)\/settings$/.exec(pathname)
    if (roleSessionSettingsMatch && method === 'PATCH') {
      const roleId = decodeURIComponent(roleSessionSettingsMatch[1])
      const sessionId = decodeURIComponent(roleSessionSettingsMatch[2])
      const session = state.sessionsByRole.get(roleId)?.get(sessionId)
      if (!session) {
        sendError(res, 404, 'session.not_found', 'session not found')
        return
      }
      const body = await readJsonBody(req)
      session.metadata = { ...(session.metadata || {}) }
      if (typeof body.streamEnabled === 'boolean') session.metadata.streamEnabled = String(body.streamEnabled)
      if (typeof body.reasoningEffort === 'string') session.metadata.reasoningEffort = body.reasoningEffort
      if (typeof body.permissionMode === 'string') session.metadata.permissionMode = body.permissionMode
      session.version += 1
      session.updatedAt = new Date().toISOString()
      sendData(res, 200, cloneJson(session))
      return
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
          return
        }
        sendData(res, 200, cloneJson(session))
        return
      }
      if (method === 'DELETE') {
        bucket?.delete(sessionId)
        res.writeHead(204)
        res.end()
        return
      }
    }
    const roleDetailMatch = /^\/api\/roles\/([^/]+)$/.exec(pathname)
    if (roleDetailMatch) {
      const roleId = decodeURIComponent(roleDetailMatch[1])
      if (method === 'GET') {
        const role = state.roles.get(roleId)
        if (!role) {
          sendError(res, 404, 'role.not_found', 'role not found')
          return
        }
        sendData(res, 200, cloneJson(role))
        return
      }
      if (method === 'DELETE') {
        state.roles.delete(roleId)
        state.sessionsByRole.delete(roleId)
        res.writeHead(204)
        res.end()
        return
      }
    }

    // Runs (Streaming Chat Engine)
    if (method === 'GET' && pathname === '/api/runs') {
      const active = Array.from(state.runs.values())
        .filter((r) => r.status === 'running' || r.status === 'created' || r.status === 'waiting_confirmation')
        .map(cloneJson)
      sendData(res, 200, active)
      return
    }
    if (method === 'POST' && pathname === '/api/runs') {
      const body = await readJsonBody(req)
      const roleId = String(body.roleId || '').trim()
      const role = state.roles.get(roleId)
      if (!role) {
        sendError(res, 404, 'role.not_found', `role not found: ${roleId}`)
        return
      }
      const messageText = String(body.message || '').trim()
      if (!messageText) {
        sendError(res, 400, 'gateway.invalid_request', 'message is required')
        return
      }
      if (!state.sessionsByRole.has(roleId)) state.sessionsByRole.set(roleId, new Map())
      const bucket = state.sessionsByRole.get(roleId)
      let sessionId = String(body.sessionId || '').trim()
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
        String(body.parentMessageId || '').trim() ||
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
        workspaceId: String(body.workspaceId || '').trim(),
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
      broadcastSessionChange(roleId, session.id, 'message_added', session.version)
      sendData(res, 201, cloneJson(runState))
      executeMockRun(runState, role, session, userMsg, body)
      return
    }
    const runCancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(pathname)
    if (runCancelMatch && method === 'POST') {
      const runId = decodeURIComponent(runCancelMatch[1])
      const runState = state.runs.get(runId)
      if (runState && runState.status === 'running') {
        runState.status = 'cancelled'
        runState.updatedAt = new Date().toISOString()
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
      return
    }
    const runGetMatch = /^\/api\/runs\/([^/]+)$/.exec(pathname)
    if (runGetMatch && method === 'GET') {
      const runId = decodeURIComponent(runGetMatch[1])
      const runState = state.runs.get(runId)
      if (!runState) {
        sendError(res, 404, 'runtime.not_found', 'run not found')
        return
      }
      sendData(res, 200, cloneJson(runState))
      return
    }

    // Sessions favorites & desks
    if (pathname === '/api/sessions/favorites') {
      if (method === 'GET') {
        sendData(res, 200, cloneJson(state.favorites))
        return
      }
      if (method === 'PUT') {
        state.favorites = cloneJson(await readJsonBody(req))
        sendData(res, 200, cloneJson(state.favorites))
        return
      }
    }
    if (pathname === '/api/sessions/desks') {
      if (method === 'GET') {
        sendData(res, 200, cloneJson(state.desks))
        return
      }
      if (method === 'PUT') {
        state.desks = cloneJson(await readJsonBody(req))
        sendData(res, 200, cloneJson(state.desks))
        return
      }
    }

    // Assist configs
    const assistMatch = /^\/api\/assist\/(mermaid-fix|chat-title|stickers\/name|context-compression)\/config$/.exec(pathname)
    if (assistMatch) {
      const key = assistMatch[1]
      if (method === 'GET') {
        sendData(res, 200, cloneJson(state.assistConfigs[key]))
        return
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req)
        state.assistConfigs[key] = { ...state.assistConfigs[key], ...body, updatedAt: new Date().toISOString() }
        sendData(res, 200, cloneJson(state.assistConfigs[key]))
        return
      }
    }

    // Auxiliary read endpoints used by studio startup & settings panels
    if (method === 'GET' && pathname === '/api/workspaces') {
      sendData(res, 200, Array.from(state.workspaces.values()).map(cloneJson))
      return
    }
    if (method === 'GET' && pathname === '/api/stickers') {
      sendData(res, 200, cloneJson(state.stickers))
      return
    }
    if (method === 'GET' && pathname === '/api/hook-prompts') {
      sendData(res, 200, cloneJson(state.hookPrompts))
      return
    }
    if (method === 'GET' && pathname === '/api/placeholders') {
      sendData(res, 200, cloneJson(state.placeholders))
      return
    }
    if (method === 'GET' && pathname === '/api/placeholders/problems') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/placeholders/plugin-interfaces') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/system-plugins') {
      sendData(res, 200, cloneJson(state.systemPlugins))
      return
    }
    if (method === 'GET' && pathname === '/api/tools') {
      sendData(res, 200, cloneJson(state.tools))
      return
    }
    if (pathname === '/api/tools/work-directory') {
      if (method === 'GET') {
        sendData(res, 200, cloneJson(state.toolWorkDirectory))
        return
      }
      if (method === 'PUT') {
        const body = await readJsonBody(req)
        state.toolWorkDirectory = {
          directory: String(body.directory || '').trim(),
          updatedAt: new Date().toISOString(),
        }
        sendData(res, 200, cloneJson(state.toolWorkDirectory))
        return
      }
    }
    if (method === 'GET' && pathname === '/api/tools/auto-async/config') {
      sendData(res, 200, cloneJson(state.toolAutoAsyncConfig))
      return
    }
    if (method === 'GET' && pathname === '/api/tools/parallel-limit/config') {
      sendData(res, 200, cloneJson(state.toolParallelLimitConfig))
      return
    }
    if (method === 'GET' && pathname === '/api/conversation-image/config') {
      sendData(res, 200, cloneJson(state.conversationImageConfig))
      return
    }
    if (method === 'GET' && pathname === '/api/request-records') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/request-records/config') {
      sendData(res, 200, cloneJson(state.requestRecordConfig))
      return
    }
    if (method === 'GET' && pathname === '/api/access/persistent-ports') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/access/persistent-keys') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/access/relay-keys') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && pathname === '/api/async-tool-tasks') {
      sendData(res, 200, [])
      return
    }
    if (method === 'GET' && /^\/api\/prompt-library\/[^/]+$/.test(pathname)) {
      sendData(res, 200, { prompts: [] })
      return
    }
    if (method === 'GET' && /^\/api\/prompt-folders\/[^/]+$/.test(pathname)) {
      sendData(res, 200, { folders: [] })
      return
    }
    if (method === 'GET' && /^\/api\/tasks\/[^/]+$/.test(pathname)) {
      sendData(res, 200, { nodes: [] })
      return
    }

    sendError(res, 404, 'gateway.not_found', `mock endpoint not found: ${method} ${pathname}`)
  }

  const server = http.createServer((req, res) => {
    Promise.resolve(handleHttpRequest(req, res)).catch((error) => {
      if (!res.headersSent) {
        sendError(res, 500, 'gateway.internal_error', String(error?.message || error))
      }
    })
  })

  server.on('upgrade', (req, socket, head) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    if (urlObj.pathname !== '/ws/events') {
      rejectUpgrade(socket, 404, 'Not Found')
      return
    }
    if (apiKey !== '' && extractRequestKey(req, urlObj) !== apiKey) {
      rejectUpgrade(socket, 401, 'Unauthorized', JSON.stringify({ error: { code: 'gateway.unauthorized', message: 'eucli-box key mismatch' } }))
      return
    }
    if (state.startup && !state.startup.ready) {
      rejectUpgrade(socket, 503, 'Service Unavailable', JSON.stringify({ error: { code: 'gateway.box_migrating', message: state.startup.message || 'migrating' } }))
      return
    }
    const compat = assessClientCompatibility(req.headers, state.version)
    if (compat && !compat.compatible) {
      rejectUpgrade(socket, 409, 'Conflict', JSON.stringify({ error: { code: 'gateway.incompatible_client', message: compat.reason || 'incompatible' } }))
      return
    }
    let client = null
    client = acceptWebSocket(req, socket, head, {
      onClose() {
        if (client) wsClients.delete(client)
      },
    })
    if (client) wsClients.add(client)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(requestedPort, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort
  const baseUrl = `http://${host}:${actualPort}`

  if (options.migrating && Number.isFinite(options.migrationAutoCompleteMs) && options.migrationAutoCompleteMs > 0) {
    scheduleTimer(() => {
      state.startup = createReadyStartupStatus()
    }, Number(options.migrationAutoCompleteMs))
  }

  return {
    port: actualPort,
    baseUrl,
    wsUrl: `ws://${host}:${actualPort}/ws/events`,
    apiKey,
    state,
    requestLog,
    setStartupStatus(patch) {
      state.startup = { ...state.startup, ...patch }
      return cloneJson(state.startup)
    },
    completeMigration() {
      state.startup = createReadyStartupStatus()
      return cloneJson(state.startup)
    },
    connectedWsCount() {
      return wsClients.size
    },
    async close() {
      for (const timer of activeTimers) clearTimeout(timer)
      activeTimers.clear()
      for (const client of Array.from(wsClients)) {
        client.close(1001, 'server closing')
      }
      wsClients.clear()
      await new Promise((resolve) => {
        server.close(() => resolve())
      })
    },
  }
}

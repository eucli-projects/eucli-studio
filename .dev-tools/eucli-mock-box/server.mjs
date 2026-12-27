// Deterministic HTTP + WebSocket mock server implementing the real eucli-box protocol.
import http from 'node:http'
import {
  DEFAULT_API_KEY,
  cloneJson,
  createMockBoxState,
  createReadyStartupStatus,
} from './state.mjs'
import { acceptWebSocket, rejectUpgrade } from './ws.mjs'
import {
  assessClientCompatibility,
  defaultReplyBuilder,
  extractRequestKey,
  readJsonBody,
  sendData,
  sendError,
} from './http-utils.mjs'
import { createMockInterjectionController } from './interjections.mjs'
import { dispatchMockBusinessRoute } from './routes.mjs'
import { createMockRunExecutor } from './run-engine.mjs'

export { assessClientCompatibility }

export async function startMockBoxServer(options = {}) {
  const host = String(options.host || '127.0.0.1')
  const requestedPort = Number.isInteger(options.port) ? options.port : 0
  const apiKey = options.apiKey !== undefined ? String(options.apiKey) : DEFAULT_API_KEY
  let chunkDelayMs = Number.isFinite(options.chunkDelayMs) ? Math.max(0, Number(options.chunkDelayMs)) : 25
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

  const interjections = createMockInterjectionController({
    state,
    broadcastEvent,
    sendData,
    sendError,
    readJsonBody,
  })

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

  const executeMockRun = createMockRunExecutor({
    state,
    resolveRequestModel,
    replyBuilder,
    getChunkDelayMs: () => chunkDelayMs,
    scheduleTimer,
    broadcastEvent,
    broadcastSessionChange,
    interjections,
  })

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

    if (pathname !== '/api/artifact-installations' && pathname !== '/api/release-candidates') {
      const compat = assessClientCompatibility(req.headers, state.version)
      if (compat && !compat.compatible) {
        sendError(res, 409, 'gateway.incompatible_client', compat.reason || 'client incompatible', compat)
        return
      }
    }

    const handled = await dispatchMockBusinessRoute({
      req,
      res,
      method,
      pathname,
      state,
      broadcastEvent,
      broadcastSessionChange,
      executeMockRun,
      interjections,
    })
    if (!handled) {
      sendError(res, 404, 'gateway.not_found', `mock endpoint not found: ${method} ${pathname}`)
    }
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
    setChunkDelayMs(nextMs) {
      if (Number.isFinite(nextMs) && Number(nextMs) >= 0) {
        chunkDelayMs = Number(nextMs)
      }
      return chunkDelayMs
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

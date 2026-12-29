// Mid-run interjection queue state & HTTP/event helpers for eucli-mock-box.
import { cloneJson } from './state.mjs'

function isActiveRunStatus(status) {
  return status === 'created' || status === 'running' || status === 'waiting_confirmation'
}

function summarizeAttachments(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return undefined
  return attachments.map((att) => ({
    kind: String(att?.kind || 'image').trim() || 'image',
    name: String(att?.name || '图片').trim() || '图片',
    ...(att?.mime ? { mime: String(att.mime).trim() } : {}),
  }))
}

function toItemView(entry) {
  const attachments = summarizeAttachments(entry.attachments)
  return {
    id: entry.id,
    ...(entry.message ? { message: entry.message } : {}),
    ...(attachments ? { attachments } : {}),
    createdAt: entry.createdAt,
  }
}

export function createMockInterjectionController({ state, broadcastEvent, sendData, sendError, readJsonBody }) {
  const queuesByRunId = new Map()
  const ownedMessageIdsByRunId = new Map()

  const ensureQueue = (runId) => {
    let q = queuesByRunId.get(runId)
    if (!q) {
      q = { revision: 0, items: [] }
      queuesByRunId.set(runId, q)
    }
    return q
  }

  const trackOwnedMessage = (runId, messageId) => {
    const rid = String(runId || '').trim()
    const mid = String(messageId || '').trim()
    if (!rid || !mid) return
    let owned = ownedMessageIdsByRunId.get(rid)
    if (!owned) {
      owned = new Set()
      ownedMessageIdsByRunId.set(rid, owned)
    }
    owned.add(mid)
  }

  const isMessageOnRunFrontier = (runState, parentMessageId) => {
    if (!parentMessageId) return true
    if (runState.inputMessageId === parentMessageId || runState.lastMessageId === parentMessageId) {
      return true
    }
    const owned = ownedMessageIdsByRunId.get(runState.id)
    return Boolean(owned && owned.has(parentMessageId))
  }

  const findActiveTargetForStartRun = ({ roleId, workspaceId = '', sessionId = '', parentMessageId = '' }) => {
    const rid = String(roleId || '').trim()
    const wid = String(workspaceId || '').trim()
    const sid = String(sessionId || '').trim()
    const pid = String(parentMessageId || '').trim()
    if (!rid || !sid) return null
    const runs = Array.from(state.runs.values())
    for (let i = runs.length - 1; i >= 0; i -= 1) {
      const candidate = runs[i]
      if (!candidate || !isActiveRunStatus(candidate.status)) continue
      if (candidate.roleId !== rid) continue
      if (String(candidate.workspaceId || '').trim() !== wid) continue
      if (candidate.sessionId !== sid) continue
      if (!isMessageOnRunFrontier(candidate, pid)) continue
      return candidate
    }
    return null
  }

  const broadcastQueueUpdate = (runState, action, queue, { returnedItems, reason } = {}) => {
    const now = new Date().toISOString()
    broadcastEvent({
      id: state.nextId('evt'),
      runId: runState.id,
      type: 'run_interjection_queue_updated',
      payload: {
        runId: runState.id,
        roleId: runState.roleId,
        ...(runState.workspaceId ? { workspaceId: runState.workspaceId } : {}),
        sessionId: runState.sessionId,
        action,
        revision: queue.revision,
        items: queue.items.map(toItemView),
        ...(Array.isArray(returnedItems) && returnedItems.length > 0 ? { returnedItems: cloneJson(returnedItems) } : {}),
        ...(reason ? { reason } : {}),
        updatedAt: now,
      },
      createdAt: now,
    })
  }

  const enqueueEntry = (runState, { message = '', attachments = [] }) => {
    const queue = ensureQueue(runState.id)
    const now = new Date().toISOString()
    const entry = {
      id: state.nextId('interjection'),
      message,
      attachments: Array.isArray(attachments) ? cloneJson(attachments) : [],
      createdAt: now,
    }
    queue.items.push(entry)
    queue.revision += 1
    broadcastQueueUpdate(runState, 'enqueued', queue)
    return {
      runId: runState.id,
      sessionId: runState.sessionId,
      item: toItemView(entry),
      revision: queue.revision,
      items: queue.items.map(toItemView),
      updatedAt: now,
    }
  }

  const tryStartRunInterjection = ({ roleId, workspaceId = '', sessionId = '', parentMessageId = '', message = '', attachments = [] }) => {
    const targetRun = findActiveTargetForStartRun({ roleId, workspaceId, sessionId, parentMessageId })
    if (!targetRun) return null
    const receipt = enqueueEntry(targetRun, { message, attachments })
    return { runState: targetRun, receipt }
  }

  const consumeAll = (runState) => {
    const queue = queuesByRunId.get(runState.id)
    if (!queue || queue.items.length === 0) return []
    const batch = queue.items.splice(0, queue.items.length)
    queue.revision += 1
    broadcastQueueUpdate(runState, 'consumed', queue)
    return batch
  }

  const returnAllOnTerminal = (runState, reason) => {
    const queue = queuesByRunId.get(runState.id)
    if (!queue || queue.items.length === 0) return []
    const returned = queue.items.splice(0, queue.items.length).map((entry) => ({
      id: entry.id,
      ...(entry.message ? { message: entry.message } : {}),
      ...(Array.isArray(entry.attachments) && entry.attachments.length > 0 ? { attachments: cloneJson(entry.attachments) } : {}),
      createdAt: entry.createdAt,
    }))
    queue.revision += 1
    broadcastQueueUpdate(runState, 'returned', queue, { returnedItems: returned, reason })
    return returned
  }

  const handleRequest = async (req, res, method, pathname) => {
    const itemMatch = /^\/api\/runs\/([^/]+)\/interjections\/([^/]+)$/.exec(pathname)
    if (itemMatch && method === 'DELETE') {
      const runId = decodeURIComponent(itemMatch[1])
      const itemId = decodeURIComponent(itemMatch[2])
      const runState = state.runs.get(runId)
      if (!runState) {
        sendError(res, 404, 'runtime.not_found', 'run was not found')
        return true
      }
      if (!isActiveRunStatus(runState.status)) {
        sendError(res, 409, 'runtime.run_not_active', 'run is no longer active')
        return true
      }
      const queue = ensureQueue(runId)
      const index = queue.items.findIndex((item) => item.id === itemId)
      if (index < 0) {
        sendError(res, 404, 'runtime.not_found', 'queued interjection was not found')
        return true
      }
      const [removed] = queue.items.splice(index, 1)
      queue.revision += 1
      broadcastQueueUpdate(runState, 'removed', queue)
      sendData(res, 200, {
        runId,
        sessionId: runState.sessionId,
        item: toItemView(removed),
        revision: queue.revision,
        items: queue.items.map(toItemView),
        updatedAt: new Date().toISOString(),
      })
      return true
    }

    const listMatch = /^\/api\/runs\/([^/]+)\/interjections$/.exec(pathname)
    if (!listMatch) return false
    const runId = decodeURIComponent(listMatch[1])
    const runState = state.runs.get(runId)
    if (!runState) {
      sendError(res, 404, 'runtime.not_found', 'run was not found')
      return true
    }
    const queue = ensureQueue(runId)

    if (method === 'GET') {
      sendData(res, 200, {
        runId,
        sessionId: runState.sessionId,
        revision: queue.revision,
        items: queue.items.map(toItemView),
        updatedAt: new Date().toISOString(),
      })
      return true
    }

    if (method === 'DELETE') {
      if (!isActiveRunStatus(runState.status)) {
        sendError(res, 409, 'runtime.run_not_active', 'run is no longer active')
        return true
      }
      const had = queue.items.length > 0
      queue.items = []
      if (had) {
        queue.revision += 1
        broadcastQueueUpdate(runState, 'cleared', queue)
      }
      sendData(res, 200, {
        runId,
        sessionId: runState.sessionId,
        revision: queue.revision,
        items: [],
        updatedAt: new Date().toISOString(),
      })
      return true
    }

    if (method === 'POST') {
      if (!isActiveRunStatus(runState.status)) {
        sendError(res, 409, 'runtime.run_not_active', 'run is no longer active')
        return true
      }
      const body = await readJsonBody(req)
      const message = String(body.message || '').trim()
      const attachments = Array.isArray(body.attachments) ? cloneJson(body.attachments) : []
      if (!message && attachments.length === 0) {
        sendError(res, 400, 'gateway.invalid_request', 'message or attachments is required')
        return true
      }
      if (message.startsWith('/')) {
        sendError(res, 400, 'gateway.invalid_request', 'slash commands are not supported in mid-run interjections')
        return true
      }
      const receipt = enqueueEntry(runState, { message, attachments })
      sendData(res, 201, receipt)
      return true
    }

    return false
  }

  return {
    consumeAll,
    returnAllOnTerminal,
    trackOwnedMessage,
    tryStartRunInterjection,
    handleRequest,
  }
}

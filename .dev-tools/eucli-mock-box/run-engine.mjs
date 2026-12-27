// Streaming run execution loop for eucli-mock-box (supports turn safe-point batch interjection consumption).
import { cloneJson } from './state.mjs'

export function createMockRunExecutor({
  state,
  resolveRequestModel,
  replyBuilder,
  getChunkDelayMs,
  scheduleTimer,
  broadcastEvent,
  broadcastSessionChange,
  interjections,
}) {
  return function executeMockRun(runState, role, session, initialUserMsg, requestBody) {
    const requestModel = resolveRequestModel(role, requestBody.modelOverride)

    const isCancelled = () => {
      const live = state.runs.get(runState.id)
      return !live || live.status === 'cancelled'
    }

    const runTurn = (parentUserMsg, turnMessage) => {
      const assistantMsgId = state.nextId('msg-assistant')
      const createdAt = new Date().toISOString()
      const replyText = String(replyBuilder({ ...requestBody, message: turnMessage, roleId: role.id, sessionId: session.id }))
      const chars = Array.from(replyText)
      const size = chars.length <= 6 ? Math.max(1, chars.length) : Math.max(1, Math.ceil(chars.length / 3))
      const chunks = []
      for (let i = 0; i < chars.length; i += size) {
        chunks.push(chars.slice(i, i + size).join(''))
      }
      let accumulated = ''

      const emitChunk = (index) => {
        if (isCancelled()) return
        const delayMs = getChunkDelayMs()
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
              parentMessageId: parentUserMsg.id,
              messageType: 'assistant',
              messageCreatedAt: createdAt,
              stream: true,
              status: 'running',
              contentDelta: delta,
              createdAt: new Date().toISOString(),
            },
            createdAt: new Date().toISOString(),
          })
          scheduleTimer(() => emitChunk(index + 1), delayMs)
          return
        }

        const finishedAt = new Date().toISOString()
        const assistantMsg = {
          id: assistantMsgId,
          type: 'assistant',
          content: accumulated,
          parentMessageId: parentUserMsg.id,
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
          modelDurationMs: Math.max(15, chunks.length * Math.max(1, delayMs)),
          firstTokenMs: Math.max(5, delayMs),
          createdAt,
          updatedAt: finishedAt,
        }
        session.messages.push(assistantMsg)
        session.version = Number(session.version || 1) + 1
        session.updatedAt = finishedAt
        session.lastActive = finishedAt

        const queuedBatch = interjections.consumeAll(runState)
        if (queuedBatch.length > 0) {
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
              status: 'running',
              message: cloneJson(assistantMsg),
              createdAt: finishedAt,
            },
            createdAt: finishedAt,
          })

          let prevParentId = assistantMsgId
          let lastUserMsg = assistantMsg
          for (const entry of queuedBatch) {
            const msgTime = new Date().toISOString()
            const userMsg = {
              id: state.nextId('msg-user'),
              type: 'user',
              content: entry.message || '',
              parentMessageId: prevParentId,
              createdAt: msgTime,
              updatedAt: msgTime,
            }
            session.messages.push(userMsg)
            session.version = Number(session.version || 1) + 1
            session.updatedAt = msgTime
            session.lastActive = msgTime
            prevParentId = userMsg.id
            lastUserMsg = userMsg
            runState.inputMessageId = userMsg.id
            runState.lastMessageId = userMsg.id
            runState.updatedAt = msgTime
            broadcastEvent({
              id: state.nextId('evt'),
              runId: runState.id,
              type: 'run_message_update',
              payload: {
                runId: runState.id,
                roleId: role.id,
                sessionId: session.id,
                stream: runState.stream,
                status: 'running',
                message: cloneJson(userMsg),
                createdAt: msgTime,
              },
              createdAt: msgTime,
            })
          }
          broadcastSessionChange(role.id, session.id, 'message_added', session.version)
          const nextPrompt = queuedBatch.map((entry) => entry.message).filter(Boolean).join(' / ')
          scheduleTimer(() => runTurn(lastUserMsg, nextPrompt), delayMs)
          return
        }

        session.status = 'idle'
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

      scheduleTimer(() => emitChunk(0), getChunkDelayMs())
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
      runTurn(initialUserMsg, requestBody.message)
    }, Math.min(20, getChunkDelayMs()))
  }
}

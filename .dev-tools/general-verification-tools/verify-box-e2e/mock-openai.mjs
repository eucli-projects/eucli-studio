// Lightweight zero-dependency OpenAI-compatible HTTP/SSE mock LLM server for real eucli-box E2E tests.
import http from 'node:http'

function extractMessageText(content) {
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && part.type === 'text' ? String(part.text || '') : ''))
      .join('')
      .trim()
  }
  return ''
}

function extractLastUserMessage(messages) {
  if (!Array.isArray(messages)) return ''
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const item = messages[i]
    if (item && String(item.role || '').trim() === 'user') {
      const text = extractMessageText(item.content)
      if (text) return text
    }
  }
  return ''
}

function splitIntoChunks(text) {
  const chars = Array.from(String(text || ''))
  if (chars.length <= 6) return [chars.join('')]
  const size = Math.max(1, Math.ceil(chars.length / 3))
  const chunks = []
  for (let i = 0; i < chars.length; i += size) {
    chunks.push(chars.slice(i, i + size).join(''))
  }
  return chunks
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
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

export function defaultMockOpenAiReply({ lastUserMessage }) {
  return `RealBox E2E 回复：已通过真实 eucli-box 收到「${lastUserMessage}」`
}

export async function startMockOpenAiServer(options = {}) {
  const host = String(options.host || '127.0.0.1')
  const requestedPort = Number.isInteger(options.port) ? options.port : 0
  const modelId = String(options.modelId || 'e2e-mock-model')
  const chunkDelayMs = Number.isFinite(options.chunkDelayMs) ? Math.max(0, Number(options.chunkDelayMs)) : 20
  const replyBuilder = typeof options.replyBuilder === 'function' ? options.replyBuilder : defaultMockOpenAiReply

  const requests = []
  const activeTimers = new Set()
  let seq = 0

  const schedule = (fn, ms) => {
    const timer = setTimeout(() => {
      activeTimers.delete(timer)
      fn()
    }, ms)
    activeTimers.add(timer)
    return timer
  }

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const method = String(req.method || 'GET').toUpperCase()
    const pathname = urlObj.pathname

    if (method === 'GET' && (pathname === '/v1/models' || pathname === '/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: modelId, object: 'model' }] }))
      return
    }

    if (method === 'POST' && (pathname === '/v1/chat/completions' || pathname === '/chat/completions')) {
      readJsonBody(req)
        .then((body) => {
          seq += 1
          const completionId = `chatcmpl-e2e-${seq}`
          const model = String(body.model || modelId)
          const stream = Boolean(body.stream)
          const lastUserMessage = extractLastUserMessage(body.messages)
          requests.push({
            id: completionId,
            model,
            stream,
            lastUserMessage,
            messageCount: Array.isArray(body.messages) ? body.messages.length : 0,
            receivedAt: Date.now(),
          })

          const replyText = String(replyBuilder({ lastUserMessage, model, body, seq }))
          const usage = {
            prompt_tokens: 24,
            completion_tokens: Math.max(8, replyText.length),
            total_tokens: 24 + Math.max(8, replyText.length),
          }

          if (!stream) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(
              JSON.stringify({
                id: completionId,
                object: 'chat.completion',
                created: Math.floor(Date.now() / 1000),
                model,
                choices: [
                  {
                    index: 0,
                    message: { role: 'assistant', content: replyText },
                    finish_reason: 'stop',
                  },
                ],
                usage,
              }),
            )
            return
          }

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          })

          const chunks = splitIntoChunks(replyText)
          const created = Math.floor(Date.now() / 1000)

          const emitChunk = (index) => {
            if (res.writableEnded || res.destroyed) return
            if (index < chunks.length) {
              const delta = index === 0 ? { role: 'assistant', content: chunks[index] } : { content: chunks[index] }
              const frame = {
                id: completionId,
                object: 'chat.completion.chunk',
                created,
                model,
                choices: [{ index: 0, delta, finish_reason: null }],
              }
              res.write(`data: ${JSON.stringify(frame)}\n\n`)
              schedule(() => emitChunk(index + 1), chunkDelayMs)
              return
            }

            const finalFrame = {
              id: completionId,
              object: 'chat.completion.chunk',
              created,
              model,
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
              usage,
            }
            res.write(`data: ${JSON.stringify(finalFrame)}\n\n`)
            res.write('data: [DONE]\n\n')
            res.end()
          }

          schedule(() => emitChunk(0), chunkDelayMs)
        })
        .catch((error) => {
          if (!res.headersSent) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: { message: String(error?.message || error) } }))
          }
        })
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: { message: `not found: ${method} ${pathname}` } }))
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

  return {
    port: actualPort,
    baseUrl: `http://${host}:${actualPort}`,
    requests,
    async close() {
      for (const timer of activeTimers) clearTimeout(timer)
      activeTimers.clear()
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

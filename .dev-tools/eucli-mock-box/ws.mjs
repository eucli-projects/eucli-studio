// Zero-dependency RFC 6455 WebSocket server primitive for Node built-in http.Server upgrade.
import crypto from 'node:crypto'

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const OPCODE_TEXT = 0x1
const OPCODE_CLOSE = 0x8
const OPCODE_PING = 0x9
const OPCODE_PONG = 0xa

export function computeAcceptKey(secWebSocketKey) {
  return crypto
    .createHash('sha1')
    .update(`${String(secWebSocketKey || '').trim()}${WS_GUID}`)
    .digest('base64')
}

export function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload ?? ''), 'utf8')
  const length = body.length
  let header
  if (length < 126) {
    header = Buffer.alloc(2)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = length
  } else if (length < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | (opcode & 0x0f)
    header[1] = 127
    header.writeBigUInt64BE(BigInt(length), 2)
  }
  return Buffer.concat([header, body])
}

export function decodeFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset]
    const second = buffer[offset + 1]
    const opcode = first & 0x0f
    const masked = (second & 0x80) !== 0
    let payloadLength = second & 0x7f
    let headerLen = 2

    if (payloadLength === 126) {
      if (offset + 4 > buffer.length) break
      payloadLength = buffer.readUInt16BE(offset + 2)
      headerLen = 4
    } else if (payloadLength === 127) {
      if (offset + 10 > buffer.length) break
      const bigLen = buffer.readBigUInt64BE(offset + 2)
      if (bigLen > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error('WebSocket frame payload exceeds safe integer length')
      }
      payloadLength = Number(bigLen)
      headerLen = 10
    }

    const maskLen = masked ? 4 : 0
    const frameLen = headerLen + maskLen + payloadLength
    if (offset + frameLen > buffer.length) break

    const payloadStart = offset + headerLen + maskLen
    const payload = Buffer.alloc(payloadLength)
    if (masked) {
      const maskOffset = offset + headerLen
      for (let i = 0; i < payloadLength; i += 1) {
        payload[i] = buffer[payloadStart + i] ^ buffer[maskOffset + (i % 4)]
      }
    } else {
      buffer.copy(payload, 0, payloadStart, payloadStart + payloadLength)
    }

    frames.push({ opcode, payload })
    offset += frameLen
  }
  return { frames, remaining: buffer.subarray(offset) }
}

export function rejectUpgrade(socket, statusCode, statusText, body = '') {
  const payload = body ? Buffer.from(body, 'utf8') : Buffer.alloc(0)
  const headers = [
    `HTTP/1.1 ${statusCode} ${statusText}`,
    'Connection: close',
    ...(payload.length > 0
      ? ['Content-Type: application/json; charset=utf-8', `Content-Length: ${payload.length}`]
      : ['Content-Length: 0']),
    '',
    '',
  ].join('\r\n')
  try {
    socket.write(headers)
    if (payload.length > 0) socket.write(payload)
    socket.end()
  } catch {
    socket.destroy()
  }
}

export function acceptWebSocket(req, socket, head, { onMessage, onClose } = {}) {
  const key = String(req.headers['sec-websocket-key'] || '').trim()
  if (!key) {
    rejectUpgrade(socket, 400, 'Bad Request')
    return null
  }
  const accept = computeAcceptKey(key)
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'),
  )
  socket.setNoDelay(true)

  let closed = false
  let pending = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0)

  const finishClose = () => {
    if (closed) return
    closed = true
    try {
      onClose?.()
    } catch {
      // Listener errors must not crash socket teardown.
    }
  }

  const sendRaw = (opcode, payload) => {
    if (closed || socket.destroyed || !socket.writable) return false
    try {
      socket.write(encodeFrame(opcode, payload))
      return true
    } catch {
      return false
    }
  }

  const handleChunk = (chunk) => {
    if (closed) return
    pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : Buffer.from(chunk)
    let parsed
    try {
      parsed = decodeFrames(pending)
    } catch {
      close(1002, 'protocol error')
      return
    }
    pending = parsed.remaining
    for (const frame of parsed.frames) {
      if (frame.opcode === OPCODE_CLOSE) {
        sendRaw(OPCODE_CLOSE, frame.payload.subarray(0, 2))
        socket.end()
        finishClose()
        return
      }
      if (frame.opcode === OPCODE_PING) {
        sendRaw(OPCODE_PONG, frame.payload)
        continue
      }
      if (frame.opcode === OPCODE_TEXT) {
        try {
          onMessage?.(frame.payload.toString('utf8'))
        } catch {
          // Ignore listener failure on test socket.
        }
      }
    }
  }

  const close = (code = 1000, reason = '') => {
    if (closed) return
    const reasonBuf = Buffer.from(String(reason || ''), 'utf8')
    const payload = Buffer.alloc(2 + reasonBuf.length)
    payload.writeUInt16BE(code, 0)
    reasonBuf.copy(payload, 2)
    sendRaw(OPCODE_CLOSE, payload)
    closed = true
    try {
      socket.end()
      socket.destroy()
    } catch {
      // Ignore already-closed socket.
    }
    try {
      onClose?.()
    } catch {
      // Ignore teardown listener error.
    }
  }

  socket.on('data', handleChunk)
  socket.on('close', finishClose)
  socket.on('end', finishClose)
  socket.on('error', finishClose)

  if (pending.length > 0) {
    const initial = pending
    pending = Buffer.alloc(0)
    handleChunk(initial)
  }

  return {
    isOpen() {
      return !closed && !socket.destroyed && socket.writable
    },
    sendText(text) {
      return sendRaw(OPCODE_TEXT, Buffer.from(String(text ?? ''), 'utf8'))
    },
    sendJson(value) {
      return sendRaw(OPCODE_TEXT, Buffer.from(JSON.stringify(value), 'utf8'))
    },
    close,
  }
}

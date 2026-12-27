// HTTP helpers and client-version compatibility checks for eucli-mock-box.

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

export function extractRequestKey(req, urlObj) {
  const auth = String(req.headers.authorization || '').trim()
  if (auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim()
  }
  return String(urlObj.searchParams.get('token') || '').trim()
}

export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

export function sendData(res, statusCode, data) {
  sendJson(res, statusCode, { data })
}

export function sendError(res, statusCode, code, message, details) {
  const payload = {
    code,
    message,
    system: 'gateway',
    ...(details === undefined ? {} : { details }),
  }
  sendJson(res, statusCode, { error: payload })
}

export function readJsonBody(req) {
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

export function splitReplyIntoChunks(replyText) {
  const chars = Array.from(String(replyText || ''))
  if (chars.length <= 6) return [chars.join('')]
  const size = Math.max(1, Math.ceil(chars.length / 3))
  const chunks = []
  for (let i = 0; i < chars.length; i += size) {
    chunks.push(chars.slice(i, i + size).join(''))
  }
  return chunks
}

export function defaultReplyBuilder(runRequest) {
  return `MockBox 回复：已收到「${String(runRequest.message || '').trim()}」`
}

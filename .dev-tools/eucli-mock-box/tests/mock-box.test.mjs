import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_API_KEY,
  DEFAULT_BOX_VERSION,
  assessClientCompatibility,
  decodeFrames,
  encodeFrame,
  readDefaultStudioCompatibility,
  startMockBoxServer,
} from '../index.mjs'
import { parseCliArgs } from '../cli.mjs'

function compatHeaders(apiKey = DEFAULT_API_KEY) {
  const compat = readDefaultStudioCompatibility()
  return {
    Authorization: `Bearer ${apiKey}`,
    'X-Eucli-Studio-Version': '0.7.20',
    'X-Eucli-Studio-Minimum-Box-Version': compat.minimumVersion,
    'X-Eucli-Studio-Maximum-Box-Version': compat.maximumVersionExclusive,
  }
}

test('WebSocket frame codec handles short and extended text frames', () => {
  const shortText = 'hello mock box'
  const shortEncoded = encodeFrame(0x1, Buffer.from(shortText, 'utf8'))
  const shortDecoded = decodeFrames(shortEncoded)
  assert.equal(shortDecoded.frames.length, 1)
  assert.equal(shortDecoded.frames[0].opcode, 0x1)
  assert.equal(shortDecoded.frames[0].payload.toString('utf8'), shortText)
  assert.equal(shortDecoded.remaining.length, 0)

  const longText = 'x'.repeat(2048)
  const longEncoded = encodeFrame(0x1, Buffer.from(longText, 'utf8'))
  const longDecoded = decodeFrames(longEncoded)
  assert.equal(longDecoded.frames.length, 1)
  assert.equal(longDecoded.frames[0].payload.toString('utf8'), longText)
})

test('assessClientCompatibility matches semver range boundaries', () => {
  const ok = assessClientCompatibility(
    {
      'x-eucli-studio-version': '0.7.15',
      'x-eucli-studio-minimum-box-version': '0.1.41',
      'x-eucli-studio-maximum-box-version': '0.2.0',
    },
    '0.1.42',
  )
  assert.equal(ok.compatible, true)

  const tooHigh = assessClientCompatibility(
    {
      'x-eucli-studio-version': '0.7.15',
      'x-eucli-studio-minimum-box-version': '0.1.41',
      'x-eucli-studio-maximum-box-version': '0.2.0',
    },
    '0.2.0',
  )
  assert.equal(tooHigh.compatible, false)
})

test('parseCliArgs parses flags and rejects invalid port', () => {
  const parsed = parseCliArgs(['--port', '8765', '--key=k1', '--migrating', '--migrate-ms', '500'])
  assert.deepEqual(parsed, {
    port: 8765,
    apiKey: 'k1',
    migrating: true,
    migrationAutoCompleteMs: 500,
    chunkDelayMs: 25,
    help: false,
  })
  assert.throws(() => parseCliArgs(['--port', '99999']), /--port 非法/)
})

test('migration gate serves /api/release progress, blocks business routes with 503, and transitions cleanly to ready', async (t) => {
  const server = await startMockBoxServer({
    migrating: { stepIndex: 2, stepTotal: 5, percent: 40 },
    chunkDelayMs: 5,
  })
  t.after(() => server.close())

  // Unauthorized request rejected with 401
  const unauth = await fetch(`${server.baseUrl}/api/release`)
  assert.equal(unauth.status, 401)

  // /api/release returns migrating progress
  const releaseResp = await fetch(`${server.baseUrl}/api/release`, { headers: compatHeaders() })
  assert.equal(releaseResp.status, 200)
  const releaseJson = await releaseResp.json()
  assert.equal(releaseJson.data.clientCompatibility.compatible, true)
  assert.equal(releaseJson.data.startup.phase, 'migrating')
  assert.equal(releaseJson.data.startup.ready, false)
  assert.equal(releaseJson.data.startup.stepIndex, 2)
  assert.equal(releaseJson.data.startup.stepTotal, 5)
  assert.equal(releaseJson.data.startup.percent, 40)

  // Business endpoints return 503 while migrating
  const blocked = await fetch(`${server.baseUrl}/api/providers`, { headers: compatHeaders() })
  assert.equal(blocked.status, 503)
  const blockedJson = await blocked.json()
  assert.equal(blockedJson.error.code, 'gateway.box_migrating')

  // Transition to ready
  server.completeMigration()
  const readyResp = await fetch(`${server.baseUrl}/api/release`, { headers: compatHeaders() })
  assert.equal(readyResp.status, 200)
  const readyJson = await readyResp.json()
  assert.equal(readyJson.data.startup.ready, true)

  // Business endpoints now succeed and serve API + plugin providers, provider plugins, and roles
  const providersResp = await fetch(`${server.baseUrl}/api/providers`, { headers: compatHeaders() })
  assert.equal(providersResp.status, 200)
  const providers = (await providersResp.json()).data
  assert.equal(providers.some((p) => p.connectionMode === 'api'), true)
  assert.equal(providers.some((p) => p.connectionMode === 'provider_plugin'), true)

  const pluginsResp = await fetch(`${server.baseUrl}/api/provider-plugins`, { headers: compatHeaders() })
  assert.equal(pluginsResp.status, 200)
  const plugins = (await pluginsResp.json()).data
  assert.equal(plugins.length >= 1, true)
  assert.equal(plugins[0].id, 'mock-zen-plugin')
  assert.equal(plugins[0].status, 'active')
})

test('streaming chat run broadcasts deltas over /ws/events and persists conversation in memory', async (t) => {
  const server = await startMockBoxServer({ migrating: false, chunkDelayMs: 5 })
  t.after(() => server.close())

  const ws = new WebSocket(`${server.wsUrl}?token=${encodeURIComponent(server.apiKey)}`)
  t.after(() => {
    try {
      ws.close()
    } catch {
      // ignore
    }
  })

  const events = []
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS open timeout')), 5_000)
    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolve()
    })
    ws.addEventListener('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
  ws.addEventListener('message', (event) => {
    events.push(JSON.parse(String(event.data)))
  })

  const runResp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: {
      ...compatHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      message: 'MOCK-STREAM-PING',
      stream: true,
    }),
  })
  assert.equal(runResp.status, 201)
  const runData = (await runResp.json()).data
  assert.equal(runData.status, 'running')

  // Wait for run_completed event
  const deadline = Date.now() + 5_000
  while (Date.now() < deadline && !events.some((e) => e.type === 'run_completed')) {
    await new Promise((r) => setTimeout(r, 15))
  }

  const deltas = events.filter((e) => e.type === 'assistant_message_delta')
  assert.equal(deltas.length >= 2, true, 'expected multiple streamed deltas')
  const streamedText = deltas.map((e) => e.payload.contentDelta).join('')
  assert.equal(streamedText, 'MockBox 回复：已收到「MOCK-STREAM-PING」')
  assert.equal(events.some((e) => e.type === 'run_completed'), true)
  assert.equal(events.some((e) => e.changeType === 'session_persisted'), true)

  // Verify persistence when fetching session again
  const sessionResp = await fetch(`${server.baseUrl}/api/roles/role-assistant/sessions/session-welcome`, {
    headers: compatHeaders(),
  })
  assert.equal(sessionResp.status, 200)
  const session = (await sessionResp.json()).data
  assert.equal(session.messages.some((m) => m.type === 'user' && m.content === 'MOCK-STREAM-PING'), true)
  assert.equal(
    session.messages.some((m) => m.type === 'assistant' && m.content === 'MockBox 回复：已收到「MOCK-STREAM-PING」'),
    true,
  )
})

test('mid-run interjection queue supports enqueue/remove/clear, safe-point batch consume, and cancel return', async (t) => {
  const server = await startMockBoxServer({ migrating: false, chunkDelayMs: 60 })
  t.after(() => server.close())

  const ws = new WebSocket(`${server.wsUrl}?token=${encodeURIComponent(server.apiKey)}`)
  t.after(() => {
    try {
      ws.close()
    } catch {
      // ignore
    }
  })

  const events = []
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS open timeout')), 5_000)
    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolve()
    })
    ws.addEventListener('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
  ws.addEventListener('message', (event) => {
    events.push(JSON.parse(String(event.data)))
  })

  // Start slow run and enqueue 2 interjections, remove 1, let remaining 1 be consumed at turn safe point
  const runResp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      message: 'FIRST-TURN',
      stream: true,
    }),
  })
  assert.equal(runResp.status, 201)
  const run = (await runResp.json()).data

  const enq1 = await fetch(`${server.baseUrl}/api/runs/${run.id}/interjections`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'KEEP-INTERJECTION' }),
  })
  assert.equal(enq1.status, 201)
  const enq2 = await fetch(`${server.baseUrl}/api/runs/${run.id}/interjections`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'REMOVE-INTERJECTION' }),
  })
  assert.equal(enq2.status, 201)
  const enq2Data = (await enq2.json()).data

  const delResp = await fetch(`${server.baseUrl}/api/runs/${run.id}/interjections/${enq2Data.item.id}`, {
    method: 'DELETE',
    headers: compatHeaders(),
  })
  assert.equal(delResp.status, 200)
  const delData = (await delResp.json()).data
  assert.equal(delData.items.length, 1)

  const deadline = Date.now() + 8_000
  while (Date.now() < deadline && !events.some((e) => e.runId === run.id && e.type === 'run_completed')) {
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(events.some((e) => e.runId === run.id && e.type === 'run_completed'), true)
  assert.equal(
    events.some((e) => e.runId === run.id && e.type === 'run_interjection_queue_updated' && e.payload?.action === 'consumed'),
    true,
  )

  // Post-completion enqueue must fail with 409 runtime.run_not_active
  const late = await fetch(`${server.baseUrl}/api/runs/${run.id}/interjections`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'TOO-LATE' }),
  })
  assert.equal(late.status, 409)
  assert.equal((await late.json()).error.code, 'runtime.run_not_active')

  // Start another run, enqueue, then cancel -> returned event carries original text
  const run2Resp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      message: 'CANCEL-TURN',
      stream: true,
    }),
  })
  const run2 = (await run2Resp.json()).data
  await fetch(`${server.baseUrl}/api/runs/${run2.id}/interjections`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'RETURN-ME-ON-CANCEL' }),
  })
  await fetch(`${server.baseUrl}/api/runs/${run2.id}/cancel`, {
    method: 'POST',
    headers: compatHeaders(),
  })

  const deadline2 = Date.now() + 5_000
  while (Date.now() < deadline2 && !events.some((e) => e.runId === run2.id && e.type === 'run_cancelled')) {
    await new Promise((r) => setTimeout(r, 20))
  }
  const returnedEvt = events.find(
    (e) => e.runId === run2.id && e.type === 'run_interjection_queue_updated' && e.payload?.action === 'returned',
  )
  assert.ok(returnedEvt, 'expected returned interjection event on cancel')
  assert.equal(returnedEvt.payload.returnedItems[0].message, 'RETURN-ME-ON-CANCEL')
})

test('DEFAULT_BOX_VERSION derives from release.json compatibility SSOT and stays compatible', () => {
  const compat = readDefaultStudioCompatibility()
  assert.equal(DEFAULT_BOX_VERSION, compat.minimumVersion)
  const check = assessClientCompatibility(
    {
      'x-eucli-studio-version': '0.7.20',
      'x-eucli-studio-minimum-box-version': compat.minimumVersion,
      'x-eucli-studio-maximum-box-version': compat.maximumVersionExclusive,
    },
    DEFAULT_BOX_VERSION,
  )
  assert.equal(check.compatible, true)
})

test('POST /api/runs coalesces same-session and active-frontier sends into interjections while allowing historical forks', async (t) => {
  const server = await startMockBoxServer({ migrating: false, chunkDelayMs: 80 })
  t.after(() => server.close())

  const ws = new WebSocket(`${server.wsUrl}?token=${encodeURIComponent(server.apiKey)}`)
  t.after(() => {
    try {
      ws.close()
    } catch {
      // ignore
    }
  })

  const events = []
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS open timeout')), 5_000)
    ws.addEventListener('open', () => {
      clearTimeout(timer)
      resolve()
    })
    ws.addEventListener('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
  ws.addEventListener('message', (event) => {
    events.push(JSON.parse(String(event.data)))
  })

  const startResp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      message: 'UNIFIED-BASE',
      stream: true,
    }),
  })
  assert.equal(startResp.status, 201)
  const started = (await startResp.json()).data
  assert.equal(started.deliveryMode, 'started')

  // Plain same-session POST /api/runs without parentMessageId coalesces into the active run
  const interject1Resp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      message: 'UNIFIED-INTERJECT-1',
      stream: true,
    }),
  })
  assert.equal(interject1Resp.status, 201)
  const interject1 = (await interject1Resp.json()).data
  assert.equal(interject1.deliveryMode, 'interjected')
  assert.equal(interject1.id, started.id)
  assert.equal(interject1.interjection.items.length, 1)
  assert.equal(interject1.interjection.item.message, 'UNIFIED-INTERJECT-1')

  // POST /api/runs targeting active run frontier parentMessageId also coalesces
  const interject2Resp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      parentMessageId: started.inputMessageId,
      message: 'UNIFIED-INTERJECT-2',
      stream: true,
    }),
  })
  assert.equal(interject2Resp.status, 201)
  const interject2 = (await interject2Resp.json()).data
  assert.equal(interject2.deliveryMode, 'interjected')
  assert.equal(interject2.id, started.id)
  assert.equal(interject2.interjection.items.length, 2)

  // POST /api/runs targeting a historical ancestor forks a separate parallel run
  const forkResp = await fetch(`${server.baseUrl}/api/runs`, {
    method: 'POST',
    headers: { ...compatHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roleId: 'role-assistant',
      sessionId: 'session-welcome',
      parentMessageId: 'msg-welcome-user-1',
      message: 'HISTORICAL-FORK',
      stream: true,
    }),
  })
  assert.equal(forkResp.status, 201)
  const forked = (await forkResp.json()).data
  assert.equal(forked.deliveryMode, 'started')
  assert.notEqual(forked.id, started.id)

  const deadline = Date.now() + 8_000
  while (
    Date.now() < deadline &&
    (!events.some((e) => e.runId === started.id && e.type === 'run_completed') ||
      !events.some((e) => e.runId === forked.id && e.type === 'run_completed'))
  ) {
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(events.some((e) => e.runId === started.id && e.type === 'run_completed'), true)
  assert.equal(events.some((e) => e.runId === forked.id && e.type === 'run_completed'), true)
  assert.equal(
    events.some((e) => e.runId === started.id && e.type === 'run_interjection_queue_updated' && e.payload?.action === 'consumed'),
    true,
  )
})


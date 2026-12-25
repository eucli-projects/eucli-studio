import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { resolveBoxBinarySource } from './box-runner.mjs'
import { defaultMockOpenAiReply, startMockOpenAiServer } from './mock-openai.mjs'
import {
  E2E_MOCK_PLUGIN_ID,
  E2E_MOCK_PLUGIN_NAME,
  E2E_MOCK_PLUGIN_VERSION,
  E2E_PLUGIN_MODEL_ID,
  buildMockProviderPluginArchive,
  buildMockProviderPluginManifest,
  resolveGoTargetPlatform,
} from './mock-provider-plugin.mjs'
import { BOX_E2E_CHAT_PROMPT, BOX_E2E_EXPECTED_REPLY, parseArgs } from './run.mjs'

test('verify-box-e2e parseArgs parses flags and rejects unknown args', () => {
  assert.deepEqual(parseArgs([]), { boxBin: '', boxRepo: '', backendExe: '', help: false })
  assert.deepEqual(parseArgs(['--box-bin', 'a.exe', '--box-repo=repo', '--backend-exe', 'b.exe']), {
    boxBin: 'a.exe',
    boxRepo: 'repo',
    backendExe: 'b.exe',
    help: false,
  })
  assert.deepEqual(parseArgs(['-h']), { boxBin: '', boxRepo: '', backendExe: '', help: true })
  assert.throws(() => parseArgs(['--box-bin']), /缺少路径参数/)
  assert.throws(() => parseArgs(['--bogus']), /未知参数/)
})

test('resolveBoxBinarySource enforces priority --box-bin > EUCLI_BOX_BIN > --box-repo and fails fast when missing', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-box-e2e-unit-'))
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }))

  const binA = path.join(tmpDir, 'box-cli.exe')
  const binB = path.join(tmpDir, 'box-env.exe')
  fs.writeFileSync(binA, 'binary-a')
  fs.writeFileSync(binB, 'binary-b')

  const repoDir = path.join(tmpDir, 'fake-box-repo')
  fs.mkdirSync(path.join(repoDir, 'cmd', 'eucli-box'), { recursive: true })
  fs.writeFileSync(path.join(repoDir, 'cmd', 'eucli-box', 'main.go'), 'package main\n')

  // Missing all inputs -> clear actionable fail-fast error
  assert.throws(
    () => resolveBoxBinarySource({ env: {} }),
    /未定位到真实 eucli-box 可执行文件/,
  )

  // Priority 1: --box-bin beats EUCLI_BOX_BIN and --box-repo
  const fromCli = resolveBoxBinarySource({
    boxBin: binA,
    boxRepo: repoDir,
    env: { EUCLI_BOX_BIN: binB },
  })
  assert.equal(fromCli.mode, 'binary')
  assert.equal(fromCli.source, '--box-bin')
  assert.equal(fromCli.binaryPath, binA)

  // Priority 2: EUCLI_BOX_BIN beats --box-repo
  const fromEnv = resolveBoxBinarySource({
    boxRepo: repoDir,
    env: { EUCLI_BOX_BIN: binB },
  })
  assert.equal(fromEnv.mode, 'binary')
  assert.equal(fromEnv.source, 'EUCLI_BOX_BIN')
  assert.equal(fromEnv.binaryPath, binB)

  // Priority 3: --box-repo auto-build
  const fromRepo = resolveBoxBinarySource({
    boxRepo: repoDir,
    env: {},
  })
  assert.equal(fromRepo.mode, 'build')
  assert.equal(fromRepo.source, '--box-repo')
  assert.equal(fromRepo.repoDir, repoDir)
})

test('resolveGoTargetPlatform and buildMockProviderPluginManifest produce valid eucli-box manifest metadata', () => {
  assert.deepEqual(resolveGoTargetPlatform('win32', 'x64'), {
    goos: 'windows',
    goarch: 'amd64',
    binaryName: `${E2E_MOCK_PLUGIN_ID}.exe`,
  })
  assert.deepEqual(resolveGoTargetPlatform('linux', 'arm64'), {
    goos: 'linux',
    goarch: 'arm64',
    binaryName: E2E_MOCK_PLUGIN_ID,
  })
  assert.throws(() => resolveGoTargetPlatform('sunos', 'x64'), /不支持的目标平台/)
  assert.throws(() => resolveGoTargetPlatform('linux', 'mips'), /不支持的目标架构/)

  const manifest = buildMockProviderPluginManifest({
    goos: 'windows',
    goarch: 'amd64',
    relBinaryPath: `bin/${E2E_MOCK_PLUGIN_ID}.exe`,
    compatibility: { minimumVersion: '0.1.41', maximumVersionExclusive: '0.2.0' },
  })
  assert.equal(manifest.protocolVersion, 1)
  assert.equal(manifest.id, E2E_MOCK_PLUGIN_ID)
  assert.equal(manifest.name, E2E_MOCK_PLUGIN_NAME)
  assert.equal(manifest.version, E2E_MOCK_PLUGIN_VERSION)
  assert.equal(manifest.defaultProtocol, 'openai')
  assert.deepEqual(manifest.eucliBoxCompatibility, {
    minimumVersion: '0.1.41',
    maximumVersionExclusive: '0.2.0',
  })
  assert.deepEqual(manifest.binaries, [
    { goos: 'windows', goarch: 'amd64', path: `bin/${E2E_MOCK_PLUGIN_ID}.exe` },
  ])
  assert.equal(manifest.authMethods.length, 1)
  assert.equal(manifest.authMethods[0].id, 'browser')
})

test('buildMockProviderPluginArchive builds a runnable Go mock provider plugin and valid ZIP archive', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-box-e2e-plugin-'))
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }))

  const built = buildMockProviderPluginArchive({
    tempDir: tmpDir,
    compatibility: { minimumVersion: '0.1.41', maximumVersionExclusive: '0.2.0' },
  })
  assert.equal(built.pluginId, E2E_MOCK_PLUGIN_ID)
  assert.equal(built.pluginName, E2E_MOCK_PLUGIN_NAME)
  assert.equal(built.pluginVersion, E2E_MOCK_PLUGIN_VERSION)
  assert.ok(fs.statSync(built.archivePath).size > 100)
  assert.ok(fs.statSync(built.binaryPath).size > 100)

  // Verify ZIP signature & required entries exist inside the archive
  const zipBytes = fs.readFileSync(built.archivePath)
  assert.equal(zipBytes.readUInt32LE(0), 0x04034b50)
  assert.ok(zipBytes.includes(Buffer.from('manifest.json', 'utf8')))
  assert.ok(zipBytes.includes(Buffer.from('config.json', 'utf8')))
  assert.ok(zipBytes.includes(Buffer.from(built.relBinaryPath, 'utf8')))

  // Exercise --data-migration mode
  const migDir = path.join(tmpDir, 'mig-data')
  const migRes = spawnSync(built.binaryPath, ['--data-migration', migDir], {
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(migRes.status, 0, migRes.stderr)
  assert.deepEqual(JSON.parse(migRes.stdout.trim()), {
    status: 'success',
    migrationState: 'data-unchanged',
  })
  assert.equal(fs.existsSync(migDir), true)

  // Exercise real provider-plugin JSON line protocol: hello -> ready, ping -> pong, list_models -> models_result, stop
  const inputLines = [
    JSON.stringify({ protocolVersion: 1, type: 'hello', pluginId: E2E_MOCK_PLUGIN_ID }),
    JSON.stringify({ protocolVersion: 1, type: 'ping', sequence: 7 }),
    JSON.stringify({ protocolVersion: 1, type: 'list_models', requestId: 'req-models-1' }),
    JSON.stringify({ protocolVersion: 1, type: 'stop' }),
  ].join('\n') + '\n'

  const protoRes = spawnSync(built.binaryPath, [], {
    input: inputLines,
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(protoRes.status, 0, protoRes.stderr)
  const replies = protoRes.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line))

  assert.equal(replies.length, 3)
  assert.deepEqual(replies[0], { protocolVersion: 1, type: 'ready', pluginId: E2E_MOCK_PLUGIN_ID })
  assert.deepEqual(replies[1], { protocolVersion: 1, type: 'pong', sequence: 7 })
  assert.equal(replies[2].type, 'models_result')
  assert.equal(replies[2].requestId, 'req-models-1')
  assert.equal(replies[2].status, 'success')
  assert.equal(replies[2].models[0].id, E2E_PLUGIN_MODEL_ID)
})

test('mock OpenAI server serves /v1/models and streaming/non-streaming /v1/chat/completions', async (t) => {
  const srv = await startMockOpenAiServer({ modelId: 'e2e-mock-model', chunkDelayMs: 5 })
  t.after(() => srv.close())

  const modelsResp = await fetch(`${srv.baseUrl}/v1/models`)
  assert.equal(modelsResp.status, 200)
  const modelsJson = await modelsResp.json()
  assert.equal(modelsJson.data[0].id, 'e2e-mock-model')

  // Non-streaming completion
  const nonStreamResp = await fetch(`${srv.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'e2e-mock-model',
      stream: false,
      messages: [{ role: 'user', content: 'HELLO-NONSTREAM' }],
    }),
  })
  assert.equal(nonStreamResp.status, 200)
  const nonStreamJson = await nonStreamResp.json()
  assert.equal(
    nonStreamJson.choices[0].message.content,
    defaultMockOpenAiReply({ lastUserMessage: 'HELLO-NONSTREAM' }),
  )

  // Streaming SSE completion
  const streamResp = await fetch(`${srv.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'e2e-mock-model',
      stream: true,
      messages: [{ role: 'user', content: BOX_E2E_CHAT_PROMPT }],
    }),
  })
  assert.equal(streamResp.status, 200)
  assert.equal(String(streamResp.headers.get('content-type') || '').includes('text/event-stream'), true)
  const sseText = await streamResp.text()
  assert.equal(sseText.includes('data: [DONE]'), true)

  const content = sseText
    .split('\n')
    .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
    .map((line) => JSON.parse(line.slice('data: '.length)))
    .map((frame) => frame.choices?.[0]?.delta?.content || '')
    .join('')

  assert.equal(content, BOX_E2E_EXPECTED_REPLY)
  assert.equal(srv.requests.length, 2)
})

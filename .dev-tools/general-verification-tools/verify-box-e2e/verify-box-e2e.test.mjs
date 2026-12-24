import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { resolveBoxBinarySource } from './box-runner.mjs'
import { defaultMockOpenAiReply, startMockOpenAiServer } from './mock-openai.mjs'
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

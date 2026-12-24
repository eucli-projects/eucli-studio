import assert from 'node:assert/strict'
import test from 'node:test'
import { isAllowedWorkspaceConsoleNoise } from '../../common/studio-cdp.mjs'
import { WORKSPACE_CHAT_EXPECTED_REPLY, WORKSPACE_CHAT_PROMPT, parseArgs } from './run.mjs'

test('verify-ui-workspace parseArgs handles backend-exe and help flags', () => {
  assert.deepEqual(parseArgs([]), { backendExe: '', help: false })
  assert.deepEqual(parseArgs(['--backend-exe', 'tmp/sidecar.exe']), {
    backendExe: 'tmp/sidecar.exe',
    help: false,
  })
  assert.deepEqual(parseArgs(['--backend-exe=tmp/sidecar.exe']), {
    backendExe: 'tmp/sidecar.exe',
    help: false,
  })
  assert.deepEqual(parseArgs(['--help']), { backendExe: '', help: true })
  assert.throws(() => parseArgs(['--backend-exe']), /缺少路径参数/)
  assert.throws(() => parseArgs(['--unknown']), /未知参数/)
})

test('isAllowedWorkspaceConsoleNoise filters only known Emotion dev SSR hint', () => {
  assert.equal(
    isAllowedWorkspaceConsoleNoise(
      'The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering. Try changing it to ":nth-of-type".',
    ),
    true,
  )
  assert.equal(isAllowedWorkspaceConsoleNoise('TypeError: Cannot read properties of undefined'), false)
  assert.equal(isAllowedWorkspaceConsoleNoise('Failed to load resource: net::ERR_CONNECTION_REFUSED'), false)
})

test('workspace prompt and expected deterministic mock reply remain aligned', () => {
  assert.equal(WORKSPACE_CHAT_EXPECTED_REPLY.includes(WORKSPACE_CHAT_PROMPT), true)
})

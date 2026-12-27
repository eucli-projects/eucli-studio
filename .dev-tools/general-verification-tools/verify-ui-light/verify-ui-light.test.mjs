import assert from 'node:assert/strict'
import test from 'node:test'
import { isKnownConsoleNoise, parseArgs } from './run.mjs'

test('verify-ui-light: parseArgs handles defaults, flags, and rejects invalid arguments', () => {
  assert.deepEqual(parseArgs([]), { backendExe: '', help: false })
  assert.deepEqual(parseArgs(['--backend-exe', 'sidecar.exe']), {
    backendExe: 'sidecar.exe',
    help: false,
  })
  assert.deepEqual(parseArgs(['--backend-exe=sidecar.exe']), {
    backendExe: 'sidecar.exe',
    help: false,
  })
  assert.deepEqual(parseArgs(['--help']), { backendExe: '', help: true })
  assert.throws(() => parseArgs(['--backend-exe']), /缺少路径参数/)
  assert.throws(() => parseArgs(['--unknown']), /未知参数/)
})

test('verify-ui-light: isKnownConsoleNoise only filters allowed expected dev noise', () => {
  assert.equal(isKnownConsoleNoise('Failed to connect to http://127.0.0.1:1/api'), true)
  assert.equal(isKnownConsoleNoise('The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering'), true)
  assert.equal(isKnownConsoleNoise('Failed to connect to http://127.0.0.1:1234/api'), false)
  assert.equal(isKnownConsoleNoise('Uncaught TypeError: cannot read properties of undefined'), false)
})

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { isPortListening, terminateProcessTree } from '../../common/localinst/index.mjs'
import {
  CliUsageError,
  DEFAULT_CONNECTED_PRESET,
  DEFAULT_STANDALONE_PRESET,
  PRESETS,
  parseArgs,
} from '../args.mjs'
import { buildCleanLaunchEnv } from '../runner.mjs'
import { restoreSchemaDir, snapshotSchemaDir, withSchemaGuard } from '../schema-guard.mjs'

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(TEST_DIR, '..', '..', '..')
const RUN_SCRIPT = path.resolve(TEST_DIR, '..', 'run.mjs')
const DEV_PACKAGE_DIR = path.join(REPO_ROOT, 'dist-app', 'v5-windows-dev', 'package')
const DEV_APP_EXE = path.join(DEV_PACKAGE_DIR, 'eucli-studio-app.exe')
const DEV_BACKEND_EXE = path.join(DEV_PACKAGE_DIR, 'eucli-studio-backend.exe')

test('parseArgs handles standalone defaults, --box-url/--box-key parsing, and default preset switching', () => {
  assert.equal(DEFAULT_CONNECTED_PRESET, 'connected-ready')
  assert.equal(DEFAULT_STANDALONE_PRESET, 'fresh-onboarding')
  assert.deepEqual(PRESETS, [
    'connected-ready',
    'fresh-onboarding',
    'disconnected',
    'stress-layout',
    'none',
  ])

  const standalone = parseArgs([])
  assert.equal(standalone.help, false)
  assert.equal(standalone.preset, 'fresh-onboarding')
  assert.equal(standalone.presetExplicit, false)
  assert.equal(standalone.instance, '')
  assert.equal(standalone.dataDir, '')
  assert.equal(standalone.keepData, false)
  assert.equal(standalone.port, 0)
  assert.equal(standalone.noBuild, false)
  assert.equal(standalone.appDir, '')
  assert.equal(standalone.headless, false)
  assert.equal(standalone.boxUrl, '')
  assert.equal(standalone.boxKey, '')
  assert.equal(standalone.readyFile, '')
  assert.equal(standalone.stopOnStdinEof, false)

  const withBox = parseArgs([
    '--box-url',
    'http://127.0.0.1:18765///',
    '--box-key',
    'demo=key==',
  ])
  assert.equal(withBox.preset, 'connected-ready')
  assert.equal(withBox.presetExplicit, false)
  assert.equal(withBox.boxUrl, 'http://127.0.0.1:18765')
  assert.equal(withBox.boxKey, 'demo=key==')

  const inlineAndOverride = parseArgs([
    '--box-url=https://box.local:8443/',
    '--box-key=secret=token==',
    '--preset',
    'disconnected',
    '--port',
    '29222',
    '--no-build',
    '--headless',
    '--keep-data',
    '--stop-on-stdin-eof',
    '--instance',
    'preview_01.test-a',
  ])
  assert.equal(inlineAndOverride.boxUrl, 'https://box.local:8443')
  assert.equal(inlineAndOverride.boxKey, 'secret=token==')
  assert.equal(inlineAndOverride.preset, 'disconnected')
  assert.equal(inlineAndOverride.presetExplicit, true)
  assert.equal(inlineAndOverride.port, 29222)
  assert.equal(inlineAndOverride.noBuild, true)
  assert.equal(inlineAndOverride.headless, true)
  assert.equal(inlineAndOverride.keepData, true)
  assert.equal(inlineAndOverride.stopOnStdinEof, true)
  assert.equal(inlineAndOverride.instance, 'preview_01.test-a')

  const keyOnly = parseArgs(['--box-key', 'only-key'])
  assert.equal(keyOnly.boxUrl, '')
  assert.equal(keyOnly.boxKey, 'only-key')
  assert.equal(keyOnly.preset, 'fresh-onboarding')
})

test('parseArgs rejects invalid ports, malformed --box-url/--box-key, removed protocol flags, and unknown flags', () => {
  const badArgLists = [
    ['--describe'],
    ['--dep', 'eucli-box.url=http://127.0.0.1:18765'],
    ['--port', '80'],
    ['--port', '1023'],
    ['--port', '65536'],
    ['--port', '-1'],
    ['--port', 'abc'],
    ['--port', '12.5'],
    ['--box-url'],
    ['--box-url='],
    ['--box-url', '   '],
    ['--box-url', 'not-a-url'],
    ['--box-url', 'ftp://127.0.0.1:8080'],
    ['--box-key'],
    ['--box-key='],
    ['--box-key', '   '],
    ['--preset', 'not-a-preset'],
    ['--instance', '../bad'],
    ['--unknown-flag'],
    ['--port'],
    ['--headless=true'],
  ]

  for (const argv of badArgLists) {
    assert.throws(
      () => parseArgs(argv),
      CliUsageError,
      `预期拒绝非法参数：${argv.join(' ')}`,
    )
  }
})

test('buildCleanLaunchEnv strips WEBVIEW2_USER_DATA_FOLDER and EUCLI_STUDIO overrides', () => {
  const cleaned = buildCleanLaunchEnv({
    PATH: 'C:\\Windows\\System32',
    WEBVIEW2_USER_DATA_FOLDER: 'C:\\poison\\webview2',
    webview2_user_data_folder: 'C:\\poison\\lower',
    EUCLI_STUDIO_BACKEND_PORT: '19999',
    EUCLI_STUDIO_CDP_PORT: '19222',
    CUSTOM_SAFE_VAR: 'keep-me',
  })
  assert.equal(cleaned.WEBVIEW2_USER_DATA_FOLDER, undefined)
  assert.equal(cleaned.webview2_user_data_folder, undefined)
  assert.equal(cleaned.EUCLI_STUDIO_BACKEND_PORT, undefined)
  assert.equal(cleaned.EUCLI_STUDIO_CDP_PORT, undefined)
  assert.equal(cleaned.CUSTOM_SAFE_VAR, 'keep-me')
  assert.equal(cleaned.PATH, 'C:\\Windows\\System32')
})

test('schema-guard restores modified/deleted json files and removes newly created json files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucli-schema-guard-test-'))
  try {
    const originalFile = path.join(tmpDir, 'desktop-schema.json')
    const deletedFile = path.join(tmpDir, 'acl-manifests.json')
    const createdFile = path.join(tmpDir, 'newly-generated.json')
    const nonJsonFile = path.join(tmpDir, 'keep.txt')

    const originalBytes = Buffer.from('{\n  "version": 1\n}\n', 'utf8')
    const deletedBytes = Buffer.from('{"acl":true}\n', 'utf8')
    fs.writeFileSync(originalFile, originalBytes)
    fs.writeFileSync(deletedFile, deletedBytes)
    fs.writeFileSync(nonJsonFile, 'untouched', 'utf8')

    const snapshot = snapshotSchemaDir(tmpDir)
    fs.writeFileSync(originalFile, '{"version":999,"mutated":true}', 'utf8')
    fs.rmSync(deletedFile)
    fs.writeFileSync(createdFile, '{"created":true}', 'utf8')

    const outcome = restoreSchemaDir(snapshot)
    assert.deepEqual(outcome.restored.sort(), ['acl-manifests.json', 'desktop-schema.json'])
    assert.deepEqual(outcome.removed, ['newly-generated.json'])
    assert.deepEqual(fs.readFileSync(originalFile), originalBytes)
    assert.deepEqual(fs.readFileSync(deletedFile), deletedBytes)
    assert.equal(fs.existsSync(createdFile), false)
    assert.equal(fs.readFileSync(nonJsonFile, 'utf8'), 'untouched')

    await assert.rejects(
      () =>
        withSchemaGuard(tmpDir, async () => {
          fs.writeFileSync(originalFile, '{"corrupted":true}', 'utf8')
          fs.writeFileSync(createdFile, '{"extra":true}', 'utf8')
          throw new Error('simulated-build-failure')
        }),
      /simulated-build-failure/,
    )
    assert.deepEqual(fs.readFileSync(originalFile), originalBytes)
    assert.equal(fs.existsSync(createdFile), false)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

const hasBuiltDevPackage =
  process.platform === 'win32' &&
  fs.existsSync(DEV_APP_EXE) &&
  fs.existsSync(DEV_BACKEND_EXE)

test(
  'real headless dev-preview emits plain JSON stdout line, serves live CDP, and tears down cleanly on stdin EOF',
  { skip: !hasBuiltDevPackage, timeout: 120_000 },
  async () => {
    const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eucli-dev-preview-it-'))
    const readyFile = path.join(scratchDir, 'ready.json')

    const child = spawn(
      process.execPath,
      [
        RUN_SCRIPT,
        '--no-build',
        '--headless',
        '--stop-on-stdin-eof',
        '--ready-file',
        readyFile,
      ],
      {
        cwd: REPO_ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )

    let stdoutBuf = ''
    let stderrBuf = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk
    })

    const exitPromise = new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }))
    })

    try {
      const readyLine = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`等待 stdout JSON 就绪行超时\nstdout:\n${stdoutBuf}\nstderr:\n${stderrBuf}`))
        }, 90_000)

        const onData = (chunk) => {
          stdoutBuf += chunk
          const newlineIndex = stdoutBuf.indexOf('\n')
          if (newlineIndex !== -1) {
            const firstLine = stdoutBuf.slice(0, newlineIndex).replace(/\r$/u, '')
            clearTimeout(timer)
            child.stdout.off('data', onData)
            resolve(firstLine)
          }
        }

        child.stdout.on('data', onData)
        exitPromise.then(({ code, signal }) => {
          clearTimeout(timer)
          child.stdout.off('data', onData)
          reject(
            new Error(
              `dev-preview 在输出 JSON 前退出（code=${code} signal=${signal}）\nstdout:\n${stdoutBuf}\nstderr:\n${stderrBuf}`,
            ),
          )
        })
      })

      const readyInfo = JSON.parse(readyLine)
      assert.deepEqual(Object.keys(readyInfo).sort(), [
        'app',
        'boxUrl',
        'branch',
        'cdpPort',
        'cdpUrl',
        'dataDir',
        'headless',
        'instance',
        'pid',
        'preset',
      ])
      assert.equal(readyInfo.app, 'eucli-studio')
      assert.equal(readyInfo.preset, 'fresh-onboarding')
      assert.equal(readyInfo.headless, true)
      assert.equal(readyInfo.boxUrl, '')
      assert.equal(typeof readyInfo.branch, 'string')
      assert.ok(readyInfo.branch.length > 0)
      assert.equal(typeof readyInfo.instance, 'string')
      assert.ok(readyInfo.instance.length > 0)
      assert.equal(Number.isInteger(readyInfo.pid) && readyInfo.pid > 0, true)

      const cdpPort = readyInfo.cdpPort
      assert.equal(Number.isInteger(cdpPort) && cdpPort >= 1024 && cdpPort <= 65535, true)
      assert.equal(readyInfo.cdpUrl, `http://127.0.0.1:${cdpPort}`)

      assert.equal(fs.existsSync(readyFile), true)
      const fileInfo = JSON.parse(fs.readFileSync(readyFile, 'utf8'))
      assert.deepEqual(fileInfo, readyInfo)

      assert.equal(fs.existsSync(readyInfo.dataDir), true)
      assert.equal(
        fs.existsSync(path.join(readyInfo.dataDir, 'data', '.testdata-manifest.json')),
        true,
      )

      const versionRes = await fetch(`${readyInfo.cdpUrl}/json/version`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      })
      assert.equal(versionRes.ok, true)

      // 触发 stdin EOF 优雅关闭。
      child.stdin.end()
      const exitInfo = await Promise.race([
        exitPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`等待 dev-preview 退出超时\nstderr:\n${stderrBuf}`)), 30_000),
        ),
      ])

      assert.equal(exitInfo.code, 0, `非零退出码：${exitInfo.code}\nstderr:\n${stderrBuf}`)

      // stdout 只能有唯一的纯 JSON 单行，绝无前缀或构建/诊断杂音。
      const nonEmptyStdoutLines = stdoutBuf
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean)
      assert.equal(nonEmptyStdoutLines.length, 1)
      assert.equal(nonEmptyStdoutLines[0], readyLine)

      assert.equal(await isPortListening(cdpPort), false, `退出后 CDP 端口 ${cdpPort} 仍在监听`)
      assert.equal(
        fs.existsSync(readyInfo.dataDir),
        false,
        `退出后自动创建的临时实例目录未被删除：${readyInfo.dataDir}`,
      )
      assert.equal(
        fs.existsSync(path.dirname(readyInfo.dataDir)),
        false,
        `退出后临时运行根目录未被删除：${path.dirname(readyInfo.dataDir)}`,
      )
    } finally {
      if (child.exitCode === null && child.pid) {
        terminateProcessTree(child.pid)
      }
      fs.rmSync(scratchDir, { recursive: true, force: true })
    }
  },
)

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  inspectActionForPassthrough,
  parseArgs,
  resolveActionCommand,
  tokenizeCommand,
} from '../run-eucli-actions.mjs'

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(TESTS_DIR, '..', '..')
const RUNNER_PATH = path.join(REPO_ROOT, 'scripts', 'run-eucli-actions.mjs')

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [RUNNER_PATH, ...args], {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    env: options.env ?? process.env,
  })
}

function withTempManifest(actions, fn) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-eucli-actions-'))
  const manifestPath = path.join(tempDir, 'eucli-run.json')
  fs.writeFileSync(manifestPath, `${JSON.stringify({ actions }, null, 2)}\n`, 'utf8')
  try {
    return fn(tempDir, manifestPath)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

test('parseArgs 解析 --list、--manifest、动作名列表与 -- 透传参数', () => {
  assert.deepEqual(parseArgs(['--list']), {
    help: false,
    list: true,
    manifestPath: '',
    names: [],
    passthroughArgs: [],
    hasPassthrough: false,
  })
  assert.deepEqual(parseArgs(['--manifest', 'custom.json', 'verify-static', 'verify-unit']), {
    help: false,
    list: false,
    manifestPath: 'custom.json',
    names: ['verify-static', 'verify-unit'],
    passthroughArgs: [],
    hasPassthrough: false,
  })
  assert.deepEqual(
    parseArgs(['atom-e2e-with-box', '--', '--box-bin', 'C:\\dir with spaces\\eucli-box.exe', '--help']),
    {
      help: false,
      list: false,
      manifestPath: '',
      names: ['atom-e2e-with-box'],
      passthroughArgs: ['--box-bin', 'C:\\dir with spaces\\eucli-box.exe', '--help'],
      hasPassthrough: true,
    },
  )
  assert.throws(() => parseArgs(['--unknown']), /未知参数/)
  assert.throws(() => parseArgs(['--unknown', '--', '--box-bin', 'box.exe']), /未知参数/)
})

test('tokenizeCommand 正确拆分引号并识别复合 Shell 操作符', () => {
  assert.deepEqual(tokenizeCommand('node .dev-tools/verify-box-e2e/run.mjs --flag "hello world"'), {
    tokens: ['node', '.dev-tools/verify-box-e2e/run.mjs', '--flag', 'hello world'],
    hasShellOperators: false,
  })
  assert.deepEqual(tokenizeCommand('echo a && echo b'), {
    tokens: ['echo', 'a', '&&', 'echo', 'b'],
    hasShellOperators: true,
  })
  assert.deepEqual(tokenizeCommand('node a.mjs; node b.mjs'), {
    tokens: ['node', 'a.mjs', ';', 'node', 'b.mjs'],
    hasShellOperators: true,
  })
})

test('inspectActionForPassthrough 放行单命令动作并拒绝多子动作组合与复合 Shell 命令', () => {
  const actions = {
    leaf: 'node .dev-tools/general-verification-tools/verify-box-e2e/run.mjs',
    aliasLeaf: 'node scripts/run-eucli-actions.mjs leaf',
    composite: 'node scripts/run-eucli-actions.mjs leaf other',
    nestedComposite: 'node scripts/run-eucli-actions.mjs composite',
    shellChained: 'node a.mjs && node b.mjs',
  }

  const leafResult = inspectActionForPassthrough('leaf', actions.leaf, actions)
  assert.equal(leafResult.composite, false)
  assert.equal(leafResult.isSelfRunnerWrapper, false)

  const aliasResult = inspectActionForPassthrough('aliasLeaf', actions.aliasLeaf, actions)
  assert.equal(aliasResult.composite, false)
  assert.equal(aliasResult.isSelfRunnerWrapper, true)

  const compositeResult = inspectActionForPassthrough('composite', actions.composite, actions)
  assert.equal(compositeResult.composite, true)
  assert.match(compositeResult.reason, /多个子动作/)

  const nestedResult = inspectActionForPassthrough('nestedComposite', actions.nestedComposite, actions)
  assert.equal(nestedResult.composite, true)
  assert.match(nestedResult.reason, /组合动作/)

  const shellResult = inspectActionForPassthrough('shellChained', actions.shellChained, actions)
  assert.equal(shellResult.composite, true)
  assert.match(shellResult.reason, /复合 Shell/)
})

test('resolveActionCommand 支持字符串与对象命令，拒绝未知和空动作', () => {
  const actions = {
    simple: 'echo ok',
    package: { command: 'pnpm run --silent build:app:package', artifact: {} },
    empty: '   ',
  }
  assert.equal(resolveActionCommand(actions, 'simple'), 'echo ok')
  assert.equal(resolveActionCommand(actions, 'package'), 'pnpm run --silent build:app:package')
  assert.throws(() => resolveActionCommand(actions, 'missing'), /未知动作/)
  assert.throws(() => resolveActionCommand(actions, 'empty'), /动作缺少命令/)
})

test('--list 输出仓根 eucli-run.json 声明的全部核心动作', () => {
  const result = runCli(['--list'])
  assert.equal(result.status, 0, result.stderr)
  const names = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (const required of [
    'package',
    'atom-test-localinst',
    'atom-test-ci-route',
    'atom-verify-isolation',
    'verify-static',
    'verify-unit',
    'verify-instances',
    'verify-instances-local',
    'verify-fast',
    'verify-all',
    'verify-all-local',
    'ci-status',
    'ci-watch',
  ]) {
    assert.ok(names.includes(required), `缺少动作：${required}`)
  }
})

test('支持串行执行与嵌套组合动作', () => {
  const runnerQuoted = JSON.stringify(RUNNER_PATH)
  withTempManifest(
    {
      stepA: `${JSON.stringify(process.execPath)} -e "require('node:fs').appendFileSync('trace.txt','A\\n')"`,
      stepB: {
        command: `${JSON.stringify(process.execPath)} -e "require('node:fs').appendFileSync('trace.txt','B\\n')"`,
      },
      composite: `${JSON.stringify(process.execPath)} ${runnerQuoted} --manifest eucli-run.json stepA stepB`,
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, 'composite'], { cwd: tempDir })
      assert.equal(result.status, 0, result.stderr)
      const trace = fs.readFileSync(path.join(tempDir, 'trace.txt'), 'utf8')
      assert.equal(trace, 'A\nB\n')
    },
  )
})

test('支持单个动作通过 -- 安全透传参数（含空格、引号、Shell 元字符与 --help）', () => {
  withTempManifest(
    {
      dumpArgs: 'node dump-args.mjs --preset base',
    },
    (tempDir, manifestPath) => {
      fs.writeFileSync(
        path.join(tempDir, 'dump-args.mjs'),
        `import fs from 'node:fs'\nfs.writeFileSync('argv.json', JSON.stringify(process.argv.slice(2)), 'utf8')\n`,
        'utf8',
      )
      const extraArgs = [
        '--box-bin',
        'C:\\Program Files\\Eucli Box\\eucli-box.exe',
        '--label',
        'a & b | $(echo no) %OS% "quoted"',
        '--help',
      ]
      const result = runCli(['--manifest', manifestPath, 'dumpArgs', '--', ...extraArgs], { cwd: tempDir })
      assert.equal(result.status, 0, result.stderr)
      const received = JSON.parse(fs.readFileSync(path.join(tempDir, 'argv.json'), 'utf8'))
      assert.deepEqual(received, ['--preset', 'base', ...extraArgs])
    },
  )
})

test('多个顶层动作配合 -- 透传时快速失败并给出明确中文错误', () => {
  withTempManifest(
    {
      stepA: 'node -e "process.exit(0)"',
      stepB: 'node -e "process.exit(0)"',
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, 'stepA', 'stepB', '--', '--flag'], { cwd: tempDir })
      assert.equal(result.status, 2)
      assert.match(result.stderr, /参数透传（--）仅支持单个动作/)
    },
  )
})

test('缺少动作名直接使用 -- 透传时快速失败', () => {
  withTempManifest(
    {
      stepA: 'node -e "process.exit(0)"',
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, '--', '--flag'], { cwd: tempDir })
      assert.equal(result.status, 2)
      assert.match(result.stderr, /参数透传（--）/)
    },
  )
})

test('组合动作（包含多个子动作或复合 Shell 操作符）配合 -- 透传时快速失败', () => {
  const runnerQuoted = JSON.stringify(RUNNER_PATH)
  withTempManifest(
    {
      stepA: 'node -e "process.exit(0)"',
      stepB: 'node -e "process.exit(0)"',
      composite: `${JSON.stringify(process.execPath)} ${runnerQuoted} --manifest eucli-run.json stepA stepB`,
      nestedComposite: `${JSON.stringify(process.execPath)} ${runnerQuoted} --manifest eucli-run.json composite`,
      chained: 'node -e "process.exit(0)" && node -e "process.exit(0)"',
    },
    (tempDir, manifestPath) => {
      const r1 = runCli(['--manifest', manifestPath, 'composite', '--', '--flag'], { cwd: tempDir })
      assert.equal(r1.status, 2)
      assert.match(r1.stderr, /多个子动作/)

      const r2 = runCli(['--manifest', manifestPath, 'nestedComposite', '--', '--flag'], { cwd: tempDir })
      assert.equal(r2.status, 2)
      assert.match(r2.stderr, /组合动作/)

      const r3 = runCli(['--manifest', manifestPath, 'chained', '--', '--flag'], { cwd: tempDir })
      assert.equal(r3.status, 2)
      assert.match(r3.stderr, /复合 Shell/)
    },
  )
})

test('-- 之前的未知参数依然快速失败并返回退出码 2', () => {
  withTempManifest(
    {
      stepA: 'node -e "process.exit(0)"',
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, '--bogus', 'stepA', '--', '--ok'], { cwd: tempDir })
      assert.equal(result.status, 2)
      assert.match(result.stderr, /未知参数：--bogus/)
    },
  )
})

test('动作失败时立即透传退出码并阻断后续动作', () => {
  withTempManifest(
    {
      failStep: `${JSON.stringify(process.execPath)} -e "process.exit(7)"`,
      afterFail: `${JSON.stringify(process.execPath)} -e "require('node:fs').writeFileSync('ran.txt','yes')"`,
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, 'failStep', 'afterFail'], { cwd: tempDir })
      assert.equal(result.status, 7)
      assert.equal(fs.existsSync(path.join(tempDir, 'ran.txt')), false)
    },
  )
})

test('检测到循环引用时拒绝执行并返回退出码 2', () => {
  const runnerQuoted = JSON.stringify(RUNNER_PATH)
  withTempManifest(
    {
      loopA: `${JSON.stringify(process.execPath)} ${runnerQuoted} --manifest eucli-run.json loopB`,
      loopB: `${JSON.stringify(process.execPath)} ${runnerQuoted} --manifest eucli-run.json loopA`,
    },
    (tempDir, manifestPath) => {
      const result = runCli(['--manifest', manifestPath, 'loopA'], { cwd: tempDir })
      assert.equal(result.status, 2)
      assert.match(result.stderr, /循环引用/)
    },
  )
})

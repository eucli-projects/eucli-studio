#!/usr/bin/env node
// Standalone CLI entry for eucli-mock-box.
import process from 'node:process'
import { DEFAULT_API_KEY, startMockBoxServer } from './index.mjs'

const HELP_TEXT = `eucli-mock-box：零外部依赖的确定性 eucli-box 协议模拟服务端

用法：
  node .dev-tools/eucli-mock-box/cli.mjs [选项]

选项：
  --port <port>                  监听端口（默认 0 由系统分配）
  --key <apiKey>                 访问 Key（默认 ${DEFAULT_API_KEY}）
  --migrating                    以数据迁移中状态启动（默认 2/5, 40%）
  --migrate-ms <ms>              迁移态自动转为 ready 的毫秒数（默认 0，需手动 POST /__mock/migration/complete）
  --chunk-delay-ms <ms>          流式回复分片延迟毫秒数（默认 25）
  -h, --help                     显示本帮助
`

export function parseCliArgs(argv) {
  const options = {
    port: 0,
    apiKey: DEFAULT_API_KEY,
    migrating: false,
    migrationAutoCompleteMs: 0,
    chunkDelayMs: 25,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const nextVal = (flag) => {
      if (i + 1 >= argv.length) throw new Error(`${flag} 缺少参数值`)
      i += 1
      return argv[i]
    }
    if (arg === '--port') options.port = Number(nextVal('--port'))
    else if (arg.startsWith('--port=')) options.port = Number(arg.slice('--port='.length))
    else if (arg === '--key') options.apiKey = nextVal('--key')
    else if (arg.startsWith('--key=')) options.apiKey = arg.slice('--key='.length)
    else if (arg === '--migrating') options.migrating = true
    else if (arg === '--migrate-ms') options.migrationAutoCompleteMs = Number(nextVal('--migrate-ms'))
    else if (arg.startsWith('--migrate-ms=')) options.migrationAutoCompleteMs = Number(arg.slice('--migrate-ms='.length))
    else if (arg === '--chunk-delay-ms') options.chunkDelayMs = Number(nextVal('--chunk-delay-ms'))
    else if (arg.startsWith('--chunk-delay-ms=')) options.chunkDelayMs = Number(arg.slice('--chunk-delay-ms='.length))
    else if (arg === '-h' || arg === '--help') options.help = true
    else throw new Error(`未知参数：${arg}`)
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error(`--port 非法：${options.port}`)
  }
  if (!Number.isFinite(options.migrationAutoCompleteMs) || options.migrationAutoCompleteMs < 0) {
    throw new Error(`--migrate-ms 非法：${options.migrationAutoCompleteMs}`)
  }
  return options
}

async function main(argv) {
  const options = parseCliArgs(argv)
  if (options.help) {
    process.stdout.write(HELP_TEXT)
    return
  }
  const server = await startMockBoxServer(options)
  process.stdout.write(
    `${JSON.stringify({
      type: 'ready',
      baseUrl: server.baseUrl,
      wsUrl: server.wsUrl,
      port: server.port,
      apiKey: server.apiKey,
      migrating: Boolean(options.migrating),
    })}\n`,
  )
  const shutdown = async () => {
    await server.close()
    process.exit(0)
  }
  process.once('SIGINT', () => void shutdown())
  process.once('SIGTERM', () => void shutdown())
}

const isDirectEntry = process.argv[1] && new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href === import.meta.url
if (isDirectEntry) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`[eucli-mock-box] ${String(error?.message || error)}\n`)
    process.exitCode = 1
  })
}

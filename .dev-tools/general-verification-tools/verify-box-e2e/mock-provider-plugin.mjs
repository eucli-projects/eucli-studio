// On-the-fly compiler and standard ZIP packager for the self-contained Go mock provider plugin
// used by verify-box-e2e to exercise real eucli-box `provider_plugin`-mode providers.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import { isUsableFile } from '../../common/studio-cdp.mjs'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
export const MOCK_PROVIDER_PLUGIN_SRC_DIR = path.join(MODULE_DIR, 'mock-provider-plugin')

export const E2E_MOCK_PLUGIN_ID = 'e2e-mock-provider'
export const E2E_MOCK_PLUGIN_NAME = 'E2E Mock Provider Plugin'
export const E2E_MOCK_PLUGIN_VERSION = '1.0.0'
export const E2E_PLUGIN_PROVIDER_ID = 'e2e-plugin-provider'
export const E2E_PLUGIN_PROVIDER_NAME = 'E2E Plugin Provider'
export const E2E_PLUGIN_MODEL_ID = 'e2e-plugin-fast'

const PLATFORM_TO_GOOS = {
  win32: 'windows',
  linux: 'linux',
  darwin: 'darwin',
}

const ARCH_TO_GOARCH = {
  x64: 'amd64',
  arm64: 'arm64',
  ia32: '386',
}

const ZIP_LOCAL_HEADER_SIG = 0x04034b50
const ZIP_CENTRAL_HEADER_SIG = 0x02014b50
const ZIP_EOCD_SIG = 0x06054b50
const ZIP_UTF8_FLAG = 0x0800
const ZIP_METHOD_DEFLATE = 8
const ZIP_VERSION_MADE_BY_UNIX = (3 << 8) | 20
const UNIX_FILE_MODE_EXEC = 0o100755
const UNIX_FILE_MODE_REGULAR = 0o100644

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let value = i
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[i] = value >>> 0
  }
  return table
})()

function crc32(buffer) {
  let checksum = 0xffffffff
  for (const byte of buffer) {
    checksum = CRC32_TABLE[(checksum ^ byte) & 0xff] ^ (checksum >>> 8)
  }
  return (checksum ^ 0xffffffff) >>> 0
}

function toDosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980)
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (Math.floor(date.getSeconds() / 2) & 0x1f)
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, date: day }
}

function collectFiles(sourceDir) {
  const files = []
  const walk = (currentDir, prefix) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const absolute = path.join(currentDir, entry.name)
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        walk(absolute, relative)
      } else if (entry.isFile()) {
        files.push({ absolute, relative, modified: fs.statSync(absolute).mtime })
      }
    }
  }
  walk(sourceDir, '')
  return files
}

export function resolveGoTargetPlatform(platform = process.platform, arch = process.arch) {
  const goos = PLATFORM_TO_GOOS[platform]
  if (!goos) throw new Error(`不支持的目标平台（GOOS 映射缺失）：${platform}`)
  const goarch = ARCH_TO_GOARCH[arch]
  if (!goarch) throw new Error(`不支持的目标架构（GOARCH 映射缺失）：${arch}`)
  const binaryName = goos === 'windows' ? `${E2E_MOCK_PLUGIN_ID}.exe` : E2E_MOCK_PLUGIN_ID
  return { goos, goarch, binaryName }
}

export function buildMockProviderPluginManifest({ goos, goarch, relBinaryPath, compatibility }) {
  const minimumVersion = String(compatibility?.minimumVersion || '').trim()
  const maximumVersionExclusive = String(compatibility?.maximumVersionExclusive || '').trim()
  if (!minimumVersion || !maximumVersionExclusive) {
    throw new Error('构建模拟供应商插件 manifest 缺少 eucliBoxCompatibility 版本范围')
  }
  return {
    protocolVersion: 1,
    id: E2E_MOCK_PLUGIN_ID,
    name: E2E_MOCK_PLUGIN_NAME,
    description: 'Deterministic single-binary mock provider plugin for verify-box-e2e dual-end verification',
    version: E2E_MOCK_PLUGIN_VERSION,
    eucliBoxCompatibility: {
      minimumVersion,
      maximumVersionExclusive,
    },
    hosting: {
      start: 'boot',
      resident: true,
      restart: 'on-failure',
      stopTimeoutMs: 3000,
    },
    binaries: [
      {
        goos,
        goarch,
        path: relBinaryPath,
      },
    ],
    defaultProtocol: 'openai',
    configSchema: {
      type: 'object',
      properties: {
        region: {
          type: 'string',
          title: '服务区域',
          enum: ['cn', 'intl'],
          description: 'E2E 模拟供应商区域选择',
        },
      },
    },
    authMethods: [
      {
        id: 'browser',
        type: 'browser',
        label: '模拟浏览器登录',
        description: '确定性模拟交互式认证流程',
      },
    ],
  }
}

export function packProviderPluginZip(sourceDir, archivePath) {
  const files = collectFiles(sourceDir)
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const file of files) {
    const name = Buffer.from(file.relative, 'utf8')
    const data = fs.readFileSync(file.absolute)
    const compressed = deflateRawSync(data)
    const checksum = crc32(data)
    const stamps = toDosDateTime(file.modified)
    const flags = /[^\x00-\x7f]/.test(file.relative) ? ZIP_UTF8_FLAG : 0
    const unixMode = file.relative.startsWith('bin/') ? UNIX_FILE_MODE_EXEC : UNIX_FILE_MODE_REGULAR
    const externalAttrs = (unixMode << 16) >>> 0

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(ZIP_LOCAL_HEADER_SIG, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(flags, 6)
    localHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 8)
    localHeader.writeUInt16LE(stamps.time, 10)
    localHeader.writeUInt16LE(stamps.date, 12)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(data.length, 22)
    localHeader.writeUInt16LE(name.length, 26)
    localHeader.writeUInt16LE(0, 28)
    localParts.push(localHeader, name, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(ZIP_CENTRAL_HEADER_SIG, 0)
    centralHeader.writeUInt16LE(ZIP_VERSION_MADE_BY_UNIX, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(flags, 8)
    centralHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 10)
    centralHeader.writeUInt16LE(stamps.time, 12)
    centralHeader.writeUInt16LE(stamps.date, 14)
    centralHeader.writeUInt32LE(checksum, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(data.length, 24)
    centralHeader.writeUInt16LE(name.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(externalAttrs, 38)
    centralHeader.writeUInt32LE(offset, 42)
    centralParts.push(centralHeader, name)

    offset += localHeader.length + name.length + compressed.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  fs.writeFileSync(archivePath, Buffer.concat([...localParts, centralDirectory, eocd]))
}

export function buildMockProviderPluginArchive({ tempDir, compatibility, log = () => {} }) {
  const { goos, goarch, binaryName } = resolveGoTargetPlatform()
  const relBinaryPath = `bin/${binaryName}`
  const stageDir = path.join(tempDir, 'mock-provider-plugin-stage')
  const binaryPath = path.join(stageDir, 'bin', binaryName)
  fs.mkdirSync(path.dirname(binaryPath), { recursive: true })

  log(`现场编译自包含 Go 模拟供应商插件（${E2E_MOCK_PLUGIN_ID}）到隔离临时目录…`)
  const build = spawnSync('go', ['build', '-trimpath', '-o', binaryPath, '.'], {
    cwd: MOCK_PROVIDER_PLUGIN_SRC_DIR,
    env: { ...process.env, CGO_ENABLED: '0' },
    encoding: 'utf8',
    windowsHide: true,
  })
  if (build.error) {
    throw new Error(`无法执行 go build 编译模拟供应商插件：${build.error.message}`)
  }
  if (build.status !== 0) {
    const detail = `${build.stderr || ''}\n${build.stdout || ''}`.trim()
    throw new Error(`编译模拟供应商插件失败（退出码 ${build.status ?? 'null'}）：${detail}`)
  }
  if (!isUsableFile(binaryPath)) {
    throw new Error(`go build 未产出有效模拟供应商插件二进制：${binaryPath}`)
  }
  if (process.platform !== 'win32') {
    fs.chmodSync(binaryPath, 0o755)
  }

  const manifest = buildMockProviderPluginManifest({
    goos,
    goarch,
    relBinaryPath,
    compatibility,
  })
  fs.writeFileSync(path.join(stageDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  fs.writeFileSync(path.join(stageDir, 'config.json'), `${JSON.stringify({ region: 'cn' }, null, 2)}\n`, 'utf8')

  const archivePath = path.join(tempDir, `provider-plugin-${E2E_MOCK_PLUGIN_ID}_${E2E_MOCK_PLUGIN_VERSION}.zip`)
  packProviderPluginZip(stageDir, archivePath)
  if (!isUsableFile(archivePath)) {
    throw new Error(`打包模拟供应商插件 ZIP 失败：${archivePath}`)
  }

  return {
    pluginId: E2E_MOCK_PLUGIN_ID,
    pluginName: E2E_MOCK_PLUGIN_NAME,
    pluginVersion: E2E_MOCK_PLUGIN_VERSION,
    relBinaryPath,
    binaryPath,
    archivePath,
  }
}

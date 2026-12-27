// Isolated real eucli-box resolver, launcher, readiness waiter, provider-plugin importer, and HTTP API seeder.
// ZERO hardcoded host paths: resolves strictly via --box-bin > EUCLI_BOX_BIN > --box-repo (or EUCLI_BOX_REPO).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { reserveLoopbackPort, waitForCondition } from '../../common/node-cdp/index.mjs'

const BOX_RELEASE_PROBE_TIMEOUT_MS = 5_000
const BOX_API_REQUEST_TIMEOUT_MS = 20_000
const BOX_PLUGIN_IMPORT_TIMEOUT_MS = 30_000
import { isUsableFile } from '../../common/studio-cdp.mjs'
import {
  E2E_PLUGIN_MODEL_ID,
  E2E_PLUGIN_PROVIDER_ID,
  E2E_PLUGIN_PROVIDER_NAME,
} from './mock-provider-plugin.mjs'

const IS_WINDOWS = process.platform === 'win32'
export const BOX_EXE_NAME = IS_WINDOWS ? 'eucli-box.exe' : 'eucli-box'

const TERMINAL_INSTALL_FAILURE_STATUSES = new Set(['failed', 'blocked', 'cancelled', 'unavailable'])

export function resolveBoxBinarySource({ boxBin = '', boxRepo = '', env = process.env, cwd = process.cwd() } = {}) {
  const cliBin = String(boxBin || '').trim()
  if (cliBin) {
    const resolved = path.resolve(cwd, cliBin)
    if (!isUsableFile(resolved)) {
      throw new Error(`--box-bin 指定的 eucli-box 可执行文件不存在或为空：${resolved}`)
    }
    return { mode: 'binary', source: '--box-bin', binaryPath: resolved }
  }

  const envBin = String(env.EUCLI_BOX_BIN || '').trim()
  if (envBin) {
    const resolved = path.resolve(cwd, envBin)
    if (!isUsableFile(resolved)) {
      throw new Error(`环境变量 EUCLI_BOX_BIN 指定的 eucli-box 可执行文件不存在或为空：${resolved}`)
    }
    return { mode: 'binary', source: 'EUCLI_BOX_BIN', binaryPath: resolved }
  }

  const repoRaw = String(boxRepo || env.EUCLI_BOX_REPO || '').trim()
  if (repoRaw) {
    const repoDir = path.resolve(cwd, repoRaw)
    const mainGo = path.join(repoDir, 'cmd', 'eucli-box', 'main.go')
    if (!isUsableFile(mainGo)) {
      throw new Error(
        `${boxRepo ? '--box-repo' : 'EUCLI_BOX_REPO'} 指定的目录不是有效的 eucli-box 源码仓（缺少 cmd/eucli-box/main.go）：${repoDir}`,
      )
    }
    return { mode: 'build', source: boxRepo ? '--box-repo' : 'EUCLI_BOX_REPO', repoDir }
  }

  throw new Error(
    '未定位到真实 eucli-box 可执行文件（禁止硬编码宿主路径）。请通过以下任一方式提供：\n' +
      '  1. CLI 参数：--box-bin <eucli-box 可执行文件路径>\n' +
      '  2. 环境变量：EUCLI_BOX_BIN=<eucli-box 可执行文件路径>\n' +
      '  3. 现场编译：--box-repo <eucli-box 源码目录>（或设置 EUCLI_BOX_REPO）',
  )
}

// Copy or build the real eucli-box binary into session tempDir/box-runtime so that eucli-box's
// sibling `programs/` directory is always created inside the isolated session rather than beside a caller's binary.
export function prepareIsolatedBoxBinary(resolvedSource, tempDir, log = () => {}) {
  const runtimeDir = path.join(tempDir, 'box-runtime')
  fs.mkdirSync(runtimeDir, { recursive: true })
  const targetExe = path.join(runtimeDir, BOX_EXE_NAME)

  if (resolvedSource.mode === 'binary') {
    log(`复制真实 eucli-box（${resolvedSource.source}）到隔离运行目录：${targetExe}`)
    fs.copyFileSync(resolvedSource.binaryPath, targetExe)
    if (!IS_WINDOWS) {
      fs.chmodSync(targetExe, 0o755)
    }
    if (!isUsableFile(targetExe)) {
      throw new Error(`复制 eucli-box 到隔离运行目录失败：${targetExe}`)
    }
    return targetExe
  }

  log(`现场编译真实 eucli-box（${resolvedSource.source}=${resolvedSource.repoDir}）到隔离目录…`)
  const build = spawnSync('go', ['build', '-o', targetExe, './cmd/eucli-box'], {
    cwd: resolvedSource.repoDir,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (build.error) throw new Error(`无法执行 go build 编译 eucli-box：${build.error.message}`)
  if (build.status !== 0) throw new Error(`编译 eucli-box 失败（退出码 ${build.status ?? 'null'}）`)
  if (!isUsableFile(targetExe)) throw new Error(`go build 未产出有效 eucli-box：${targetExe}`)
  return targetExe
}

export function readStudioReleaseMetadata(repoRoot) {
  const raw = JSON.parse(fs.readFileSync(path.join(repoRoot, 'release.json'), 'utf8'))
  const version = String(raw?.version || '').trim()
  const minimumVersion = String(raw?.eucliBoxCompatibility?.minimumVersion || '').trim()
  const maximumVersionExclusive = String(raw?.eucliBoxCompatibility?.maximumVersionExclusive || '').trim()
  if (!version || !minimumVersion || !maximumVersionExclusive) {
    throw new Error('eucli-studio release.json 缺少有效的版本或本体适用范围')
  }
  return { version, minimumVersion, maximumVersionExclusive }
}

export function buildBoxApiHeaders(apiKey, studioRelease) {
  return {
    Authorization: `Bearer ${apiKey}`,
    'X-Eucli-Studio-Version': studioRelease.version,
    'X-Eucli-Studio-Minimum-Box-Version': studioRelease.minimumVersion,
    'X-Eucli-Studio-Maximum-Box-Version': studioRelease.maximumVersionExclusive,
  }
}

export async function launchIsolatedRealBox({ session, binaryPath, studioRelease, log = () => {} }) {
  const boxPort = session.trackPort(await reserveLoopbackPort())
  const boxDataDir = path.join(session.rootDir, 'box-data')
  fs.mkdirSync(boxDataDir, { recursive: true })

  log(`启动真实隔离 eucli-box（port=${boxPort} dataDir=${boxDataDir}）…`)
  const proc = session.spawn(
    'eucli-box',
    binaryPath,
    ['-data-dir', boxDataDir, '-port', String(boxPort), '-instance', 'verify-box-e2e'],
    {
      cwd: path.dirname(binaryPath),
      env: session.isolatedEnv(),
    },
  )

  const profilePath = path.join(boxDataDir, 'service-profile.json')
  const profile = await waitForCondition(
    '真实 eucli-box 生成 service-profile.json',
    async () => {
      if (proc.exited()) {
        throw new Error(`eucli-box 提前退出：\n${proc.stderr() || proc.stdout()}`)
      }
      if (!fs.existsSync(profilePath)) return null
      try {
        const parsed = JSON.parse(fs.readFileSync(profilePath, 'utf8'))
        const key = String(parsed?.key || '').trim()
        const port = Number(parsed?.port)
        if (!key || !Number.isInteger(port) || port <= 0) return null
        return { key, port }
      } catch {
        return null
      }
    },
    { timeoutMs: 45_000, intervalMs: 150 },
  )

  const baseUrl = `http://127.0.0.1:${boxPort}`
  const headers = buildBoxApiHeaders(profile.key, studioRelease)
  const releaseInfo = await waitForCondition(
    '真实 eucli-box /api/release 就绪',
    async () => {
      if (proc.exited()) {
        throw new Error(`eucli-box 启动期间意外退出：\n${proc.stderr() || proc.stdout()}`)
      }
      let response
      try {
        response = await fetch(`${baseUrl}/api/release`, {
          cache: 'no-store',
          headers,
          signal: AbortSignal.timeout(BOX_RELEASE_PROBE_TIMEOUT_MS),
        })
      } catch {
        return null
      }
      if (!response.ok) return null
      const payload = await response.json()
      const info = payload?.data
      if (!info || !info.version) return null
      if (info.startup && info.startup.ready === false) return null
      if (info.clientCompatibility && info.clientCompatibility.compatible === false) {
        throw new Error(
          `真实 eucli-box（v${info.version}）与当前 eucli-studio（v${studioRelease.version}）版本不兼容：${info.clientCompatibility.reason || ''}`,
        )
      }
      return info
    },
    { timeoutMs: 45_000, intervalMs: 200 },
  )

  log(`真实 eucli-box 已就绪：${baseUrl}（v${releaseInfo.version}, dataVersion=${releaseInfo.dataVersion || '-'}）`)
  return {
    proc,
    port: boxPort,
    baseUrl,
    apiKey: profile.key,
    dataDir: boxDataDir,
    releaseInfo,
  }
}

async function boxApiRequest({ baseUrl, apiKey, studioRelease, method, apiPath, body, timeoutMs = BOX_API_REQUEST_TIMEOUT_MS }) {
  const response = await fetch(`${baseUrl}${apiPath}`, {
    method,
    headers: {
      ...buildBoxApiHeaders(apiKey, studioRelease),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`真实 eucli-box API ${method} ${apiPath} 返回 HTTP ${response.status}：${text}`)
  }
  if (!text.trim()) return null
  const parsed = JSON.parse(text)
  return parsed && typeof parsed === 'object' && 'data' in parsed ? parsed.data : parsed
}

export async function importProviderPluginArchive({
  baseUrl,
  apiKey,
  studioRelease,
  archivePath,
  pluginId,
  expectedVersion,
  log = () => {},
}) {
  const archiveBytes = fs.readFileSync(archivePath)
  log(`向真实 eucli-box 导入模拟供应商插件 ${pluginId}（${archiveBytes.length}B）…`)
  const response = await fetch(`${baseUrl}/api/provider-plugins/import`, {
    method: 'POST',
    headers: {
      ...buildBoxApiHeaders(apiKey, studioRelease),
      'Content-Type': 'application/zip',
    },
    body: archiveBytes,
    signal: AbortSignal.timeout(BOX_PLUGIN_IMPORT_TIMEOUT_MS),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`导入供应商插件 POST /api/provider-plugins/import 返回 HTTP ${response.status}：${text}`)
  }
  const initialState = JSON.parse(text)?.data
  const importedId = String(initialState?.artifact?.id || '').trim()
  if (importedId !== pluginId) {
    throw new Error(`导入响应插件 ID = ${JSON.stringify(importedId)}，期望 ${JSON.stringify(pluginId)}`)
  }
  if (TERMINAL_INSTALL_FAILURE_STATUSES.has(String(initialState?.status || ''))) {
    throw new Error(
      `供应商插件 ${pluginId} 导入被拒绝（status=${initialState.status} phase=${initialState.phase || ''} error=${initialState?.error?.message || ''}）`,
    )
  }

  const finalState = await waitForCondition(
    `真实 eucli-box 供应商插件 ${pluginId} 安装并激活`,
    async () => {
      const state = await boxApiRequest({
        baseUrl,
        apiKey,
        studioRelease,
        method: 'GET',
        apiPath: `/api/provider-plugins/${encodeURIComponent(pluginId)}/install-state`,
      })
      const status = String(state?.status || '')
      if (status === 'active') {
        if (!state.installed || String(state.currentVersion || '') !== expectedVersion) {
          throw new Error(`供应商插件 ${pluginId} 激活终态异常：${JSON.stringify(state)}`)
        }
        return state
      }
      if (TERMINAL_INSTALL_FAILURE_STATUSES.has(status)) {
        throw new Error(
          `供应商插件 ${pluginId} 导入失败（status=${status} phase=${state?.phase || ''} error=${state?.error?.message || ''}）`,
        )
      }
      return null
    },
    { timeoutMs: 30_000, intervalMs: 100 },
  )

  log(`真实 eucli-box 已激活模拟供应商插件：${pluginId}@v${finalState.currentVersion}`)
  return finalState
}

export async function seedRealBoxEntities({ baseUrl, apiKey, studioRelease, mockLlmBaseUrl, plugin = null }) {
  const now = new Date().toISOString()
  const providerId = 'e2e-openai-provider'
  const providerName = 'E2E Local OpenAI'
  const modelId = 'e2e-mock-model'
  const roleId = 'e2e-role-main'
  const roleName = 'E2E 双端助手'
  const sessionTitle = '双端联调会话'

  // 1. Create real API-mode OpenAI provider
  await boxApiRequest({
    baseUrl,
    apiKey,
    studioRelease,
    method: 'POST',
    apiPath: '/api/providers',
    body: {
      id: providerId,
      name: providerName,
      connectionMode: 'api',
      baseUrl: `${mockLlmBaseUrl}/v1`,
      protocol: 'openai',
      apiKeyStrategy: 'sequential',
      apiKeys: [
        {
          id: 'e2e-key-1',
          name: 'E2E Key',
          key: 'e2e-local-mock-token',
          enabled: true,
          weight: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      models: [{ id: modelId, name: modelId, protocol: 'openai' }],
      registeredModels: [
        {
          id: modelId,
          sourceModelId: modelId,
          protocol: 'openai',
          createdAt: now,
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
  })

  // 2. Optionally create real provider_plugin-mode provider + run live model discovery against the real plugin binary
  let pluginProvider = null
  if (plugin) {
    const pluginProviderId = E2E_PLUGIN_PROVIDER_ID
    const pluginProviderName = E2E_PLUGIN_PROVIDER_NAME
    const pluginModelId = E2E_PLUGIN_MODEL_ID

    await boxApiRequest({
      baseUrl,
      apiKey,
      studioRelease,
      method: 'POST',
      apiPath: '/api/providers',
      body: {
        id: pluginProviderId,
        name: pluginProviderName,
        connectionMode: 'provider_plugin',
        pluginId: plugin.pluginId,
        pluginConfig: { region: 'cn' },
        createdAt: now,
        updatedAt: now,
      },
    })

    const discoveredModels = await boxApiRequest({
      baseUrl,
      apiKey,
      studioRelease,
      method: 'POST',
      apiPath: `/api/providers/${encodeURIComponent(pluginProviderId)}/models/refresh`,
    })
    if (!Array.isArray(discoveredModels) || !discoveredModels.some((item) => item?.id === pluginModelId)) {
      throw new Error(
        `真实供应商插件模型发现缺少 ${pluginModelId}：${JSON.stringify(discoveredModels)}`,
      )
    }

    const loadedPluginProvider = await boxApiRequest({
      baseUrl,
      apiKey,
      studioRelease,
      method: 'GET',
      apiPath: `/api/providers/${encodeURIComponent(pluginProviderId)}`,
    })
    await boxApiRequest({
      baseUrl,
      apiKey,
      studioRelease,
      method: 'POST',
      apiPath: '/api/providers',
      body: {
        ...loadedPluginProvider,
        registeredModels: [
          {
            id: pluginModelId,
            sourceModelId: pluginModelId,
            protocol: 'openai',
            supportsReasoning: true,
            defaultReasoningEffort: 'medium',
            createdAt: now,
            updatedAt: now,
          },
        ],
        updatedAt: new Date().toISOString(),
      },
    })

    pluginProvider = {
      pluginId: plugin.pluginId,
      pluginName: plugin.pluginName,
      pluginVersion: plugin.pluginVersion,
      providerId: pluginProviderId,
      providerName: pluginProviderName,
      modelId: pluginModelId,
      discoveredModelCount: discoveredModels.length,
    }
  }

  // 3. Create role and initial session bound to the API-mode OpenAI provider for streaming chat verification
  const candidateId = `provider:${providerId}:${modelId}`
  await boxApiRequest({
    baseUrl,
    apiKey,
    studioRelease,
    method: 'POST',
    apiPath: '/api/roles',
    body: {
      id: roleId,
      name: roleName,
      description: '真实 eucli-box + eucli-studio 双端自动验收角色',
      prompts: [
        {
          id: 'system',
          role: 'system',
          content: '你是真实双端自动验收助手。',
          order: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      modelConfig: {
        candidates: [
          {
            id: candidateId,
            coordinate: {
              kind: 'provider',
              providerId,
              providerName,
              modelId,
            },
          },
        ],
        defaultCandidateId: candidateId,
        temperature: 0.7,
      },
      toolPolicy: {
        tools: [],
        nativeTools: [],
        runModes: {},
      },
      createdAt: now,
      updatedAt: now,
    },
  })

  const createdSession = await boxApiRequest({
    baseUrl,
    apiKey,
    studioRelease,
    method: 'POST',
    apiPath: `/api/roles/${encodeURIComponent(roleId)}/sessions/create`,
    body: { title: sessionTitle },
  })

  return {
    providerId,
    providerName,
    modelId,
    pluginProvider,
    roleId,
    roleName,
    sessionId: String(createdSession?.id || ''),
    sessionTitle,
  }
}

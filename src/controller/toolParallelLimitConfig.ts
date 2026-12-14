import { now } from '../core/utils'
import { refreshScopes } from '../domain/uiRefreshScope'

// 工具并行调用上限的默认值与下限与内核保持一致：默认 14，最小 1，最大不设限。
// 视窗只做输入合法性提示，配置事实与最终裁决都在内核。
export const TOOL_PARALLEL_LIMIT_DEFAULTS = {
  minLimit: 1,
  defaultLimit: 14,
} as const

// 本控制器的变更只影响这一个实体域：发地址通知，不惊动冷壳层与其他面板。
const TOOL_PARALLEL_LIMIT_REFRESH_SCOPE = refreshScopes.entities('toolParallelLimitConfig')

const CONFIG_PATH = '/api/tools/parallel-limit/config'
// 配置读回来一分钟内复用，避免每次切回设置页都重复请求。
const REFRESH_TTL_MS = 60 * 1000

// createToolParallelLimitConfigController 是「会话设置 - 工具并行调用上限」的视窗控制器：
// 配置事实与并发调度全在内核，本控制器只负责读取、编辑草稿与保存。
export function createToolParallelLimitConfigController(deps: {
  getState: () => any
  netRequest: (req: any) => Promise<any>
  emitScope: (scope: string) => void
  showToast?: (msg: string) => void
}) {
  const notify = () => deps.emitScope(TOOL_PARALLEL_LIMIT_REFRESH_SCOPE)

  function currentBox() {
    const state = deps.getState()
    const raw = state.toolParallelLimitConfig
    const box = raw && typeof raw === 'object' ? raw : {}
    return { state, box: { ...defaultToolParallelLimitConfigState(), ...box } }
  }

  function patchBox(patch: Record<string, any>) {
    const { state, box } = currentBox()
    state.toolParallelLimitConfig = { ...box, ...patch }
  }

  async function refreshToolParallelLimitConfig(force = false) {
    const { box } = currentBox()
    const age = now() - Number(box.fetchedAt || 0)
    if (!force && box.fetchedAt > 0 && box.value && age < REFRESH_TTL_MS) return box.value

    patchBox({ loading: true, error: '' })
    notify()

    try {
      const response = await deps.netRequest({ method: 'GET', path: CONFIG_PATH })
      const status = Number(response?.status || 0)
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
      const value = normalizeToolParallelLimitConfig(response?.body)
      patchBox({ loading: false, error: '', value, draft: draftFromConfig(value), fetchedAt: now() })
      return value
    } catch (e: any) {
      const error = String(e?.message || e || '加载工具并行调用上限配置失败')
      patchBox({ loading: false, error })
      deps.showToast?.(error)
      return null
    } finally {
      notify()
    }
  }

  function setToolParallelLimitConfigDraft(fieldRaw: any, value: any) {
    const field = String(fieldRaw || '').trim()
    if (field !== 'maxParallelTools') return
    const { box } = currentBox()
    patchBox({ draft: { ...defaultDraft(), ...(box.draft || {}), [field]: value }, saveError: '' })
    notify()
  }

  function resetToolParallelLimitConfigDraftToDefaults() {
    patchBox({ draft: draftFromConfig(defaultToolParallelLimitConfig()), saveError: '' })
    notify()
  }

  async function saveToolParallelLimitConfig() {
    const { box } = currentBox()
    let config: { maxParallelTools: number }
    try {
      config = configFromDraft(box.draft)
    } catch (e: any) {
      const error = String(e?.message || e || '工具并行调用上限配置无效')
      patchBox({ saveError: error })
      deps.showToast?.(error)
      notify()
      return false
    }

    patchBox({ saving: true, saveError: '' })
    notify()
    try {
      const response = await deps.netRequest({ method: 'PUT', path: CONFIG_PATH, body: config })
      const status = Number(response?.status || 0)
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
      const value = normalizeToolParallelLimitConfig(response?.body)
      patchBox({ saving: false, saveError: '', value, draft: draftFromConfig(value), fetchedAt: now() })
      deps.showToast?.('工具并行调用上限配置已保存')
      return true
    } catch (e: any) {
      const error = String(e?.message || e || '保存工具并行调用上限配置失败')
      patchBox({ saving: false, saveError: error })
      deps.showToast?.(error)
      return false
    } finally {
      notify()
    }
  }

  return {
    refreshToolParallelLimitConfig,
    setToolParallelLimitConfigDraft,
    resetToolParallelLimitConfigDraftToDefaults,
    saveToolParallelLimitConfig,
  }
}

export function defaultToolParallelLimitConfigState() {
  const value = defaultToolParallelLimitConfig()
  return {
    loading: false,
    error: '',
    saving: false,
    saveError: '',
    value,
    draft: draftFromConfig(value),
    fetchedAt: 0,
  }
}

// normalizeToolParallelLimitConfig 把内核回执归一成视窗读数：
// 合法正整数（>= 1）原样保留、绝不封顶；非法或缺失回落为默认 14，界面不显示不可提交的值。
export function normalizeToolParallelLimitConfig(value: any) {
  const source = value && typeof value === 'object' ? value : {}
  const raw = Number(source.maxParallelTools)
  const maxParallelTools =
    Number.isSafeInteger(raw) && raw >= TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit
      ? raw
      : TOOL_PARALLEL_LIMIT_DEFAULTS.defaultLimit
  return {
    maxParallelTools,
    updatedAt: source.updatedAt,
  }
}

function defaultToolParallelLimitConfig() {
  return { maxParallelTools: TOOL_PARALLEL_LIMIT_DEFAULTS.defaultLimit }
}

function draftFromConfig(config: any) {
  const value = normalizeToolParallelLimitConfig(config)
  return { maxParallelTools: String(value.maxParallelTools) }
}

function defaultDraft() {
  return draftFromConfig(defaultToolParallelLimitConfig())
}

function configFromDraft(draftRaw: any) {
  const draft = { ...defaultDraft(), ...(draftRaw && typeof draftRaw === 'object' ? draftRaw : {}) }
  return { maxParallelTools: parseMaxParallelTools(draft.maxParallelTools) }
}

function parseMaxParallelTools(value: any) {
  const text = String(value ?? '').trim()
  if (!/^-?\d+$/.test(text)) {
    throw new Error('同时运行上限必须是整数')
  }
  const limit = Number(text)
  if (!Number.isSafeInteger(limit)) {
    throw new Error('同时运行上限超出可安全表示的整数范围')
  }
  if (limit < TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit) {
    throw new Error(`同时运行上限不能小于 ${TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit}`)
  }
  return limit
}

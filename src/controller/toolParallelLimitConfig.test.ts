import { describe, expect, it } from 'vitest'
import { refreshScopes } from '../domain/uiRefreshScope'
import {
  TOOL_PARALLEL_LIMIT_DEFAULTS,
  createToolParallelLimitConfigController,
  defaultToolParallelLimitConfigState,
  normalizeToolParallelLimitConfig,
} from './toolParallelLimitConfig'

function createHarness(initialBody: any = {}, initialStatus = 200) {
  const state: any = {}
  const requests: any[] = []
  const toasts: string[] = []
  const emittedScopes: string[] = []
  const controller = createToolParallelLimitConfigController({
    getState: () => state,
    netRequest: async (request: any) => {
      requests.push(request)
      if (request.method === 'PUT' && initialStatus >= 200 && initialStatus < 300) {
        return { status: initialStatus, body: { ...request.body, updatedAt: '2026-12-14T14:00:00Z' } }
      }
      return { status: initialStatus, body: initialBody }
    },
    emitScope: (scope: string) => {
      emittedScopes.push(scope)
    },
    showToast: (message: string) => {
      toasts.push(message)
    },
  })
  return { state, requests, toasts, emittedScopes, controller }
}

describe('tool parallel limit config controller', () => {
  it('defaults to 14 with min 1 and no artificial upper cap', () => {
    expect(TOOL_PARALLEL_LIMIT_DEFAULTS.defaultLimit).toBe(14)
    expect(TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit).toBe(1)
    expect('maxLimit' in TOOL_PARALLEL_LIMIT_DEFAULTS).toBe(false)

    const initial = defaultToolParallelLimitConfigState()
    expect(initial.value).toMatchObject({ maxParallelTools: 14 })
    expect(initial.draft).toMatchObject({ maxParallelTools: '14' })

    expect(normalizeToolParallelLimitConfig(undefined)).toMatchObject({ maxParallelTools: 14 })
    expect(normalizeToolParallelLimitConfig({ maxParallelTools: 0 })).toMatchObject({ maxParallelTools: 14 })
    expect(normalizeToolParallelLimitConfig({ maxParallelTools: -5 })).toMatchObject({ maxParallelTools: 14 })
    // 任意大于等于 1 的正整数原样保留，绝不截断。
    expect(normalizeToolParallelLimitConfig({ maxParallelTools: 1 }).maxParallelTools).toBe(1)
    expect(normalizeToolParallelLimitConfig({ maxParallelTools: 64 }).maxParallelTools).toBe(64)
    expect(normalizeToolParallelLimitConfig({ maxParallelTools: 1000000 }).maxParallelTools).toBe(1000000)
  })

  it('loads from kernel endpoint, respects TTL cache, and saves valid limits including large values', async () => {
    const harness = createHarness({ maxParallelTools: 18 })
    await harness.controller.refreshToolParallelLimitConfig(false)
    expect(harness.requests).toHaveLength(1)
    expect(harness.requests[0]).toMatchObject({ method: 'GET', path: '/api/tools/parallel-limit/config' })
    expect(harness.state.toolParallelLimitConfig.value).toMatchObject({ maxParallelTools: 18 })
    expect(harness.state.toolParallelLimitConfig.draft).toMatchObject({ maxParallelTools: '18' })

    // TTL 内非强制刷新应复用缓存，不再发请求。
    await harness.controller.refreshToolParallelLimitConfig(false)
    expect(harness.requests).toHaveLength(1)

    // 强制刷新应重新请求。
    await harness.controller.refreshToolParallelLimitConfig(true)
    expect(harness.requests).toHaveLength(2)

    // 保存普通值与超大值（无最大封顶）。
    harness.controller.setToolParallelLimitConfigDraft('maxParallelTools', '28')
    expect(await harness.controller.saveToolParallelLimitConfig()).toBe(true)
    expect(harness.requests[2]).toMatchObject({
      method: 'PUT',
      path: '/api/tools/parallel-limit/config',
      body: { maxParallelTools: 28 },
    })

    harness.controller.setToolParallelLimitConfigDraft('maxParallelTools', '100000')
    expect(await harness.controller.saveToolParallelLimitConfig()).toBe(true)
    expect(harness.requests[3]).toMatchObject({
      method: 'PUT',
      path: '/api/tools/parallel-limit/config',
      body: { maxParallelTools: 100000 },
    })
    expect(harness.state.toolParallelLimitConfig.value.maxParallelTools).toBe(100000)
  })

  it('rejects invalid draft inputs before making a network request', async () => {
    const harness = createHarness({ maxParallelTools: 14 })
    await harness.controller.refreshToolParallelLimitConfig(true)
    expect(harness.requests).toHaveLength(1)

    for (const invalid of ['0', '-1', '-99', '1.5', '14.2', '', '   ', 'abc', '14px', '9007199254740993']) {
      harness.controller.setToolParallelLimitConfigDraft('maxParallelTools', invalid)
      const saved = await harness.controller.saveToolParallelLimitConfig()
      expect(saved, `输入 "${invalid}" 应被拦截`).toBe(false)
      expect(harness.requests, `输入 "${invalid}" 不应触发网络请求`).toHaveLength(1)
      expect(String(harness.state.toolParallelLimitConfig.saveError || '').length).toBeGreaterThan(0)
    }
  })

  it('resets draft back to default 14 without mutating saved value', async () => {
    const harness = createHarness({ maxParallelTools: 32 })
    await harness.controller.refreshToolParallelLimitConfig(true)
    harness.controller.resetToolParallelLimitConfigDraftToDefaults()
    expect(harness.state.toolParallelLimitConfig.draft).toMatchObject({ maxParallelTools: '14' })
    expect(harness.state.toolParallelLimitConfig.value).toMatchObject({ maxParallelTools: 32 })
  })

  it('emits only its dedicated entity refresh scope', async () => {
    const harness = createHarness({ maxParallelTools: 14 })
    await harness.controller.refreshToolParallelLimitConfig(true)
    harness.controller.setToolParallelLimitConfigDraft('maxParallelTools', '20')
    await harness.controller.saveToolParallelLimitConfig()

    expect(harness.emittedScopes.length).toBeGreaterThan(0)
    for (const scope of harness.emittedScopes) {
      expect(scope).toBe(refreshScopes.entities('toolParallelLimitConfig'))
    }
  })

  it('keeps failure visible when kernel rejects save', async () => {
    const harness = createHarness({}, 400)
    harness.controller.setToolParallelLimitConfigDraft('maxParallelTools', '14')
    const saved = await harness.controller.saveToolParallelLimitConfig()
    expect(saved).toBe(false)
    expect(String(harness.state.toolParallelLimitConfig.saveError)).toContain('HTTP 400')
    expect(harness.toasts.at(-1)).toContain('HTTP 400')
  })
})

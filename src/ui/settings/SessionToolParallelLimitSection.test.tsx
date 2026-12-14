// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOOL_PARALLEL_LIMIT_DEFAULTS } from '../../controller/toolParallelLimitConfig'
import { SessionToolParallelLimitSection } from './SessionToolParallelLimitSection'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function limitInput(host: HTMLElement) {
  const input = host.querySelector('input[type="number"]')
  if (!input) throw new Error('parallel limit input not found')
  return input as HTMLInputElement
}

describe('会话设置·工具并行调用上限分区', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  function renderSection(config: any, actions: Record<string, any>, loading = false) {
    return <SessionToolParallelLimitSection controller={{ actions }} loading={loading} toolParallelLimitConfig={config} />
  }

  it('默认展示 14、最小 1 且最大不设限，不在挂载期调用副作用拉取', async () => {
    const refreshToolParallelLimitConfig = vi.fn()
    await act(async () => {
      root.render(
        renderSection(
          { draft: { maxParallelTools: '14' }, value: { maxParallelTools: 14 } },
          { refreshToolParallelLimitConfig },
        ),
      )
    })
    // 遵守禁止新增 useEffect 治理规则：首次拉取由设置入口/切换事件触发，组件挂载不偷偷触发。
    expect(refreshToolParallelLimitConfig).not.toHaveBeenCalled()
    const input = limitInput(host!)
    expect(input.value).toBe('14')
    expect(input.min).toBe(String(TOOL_PARALLEL_LIMIT_DEFAULTS.minLimit))
    expect(input.getAttribute('max')).toBeNull()
    expect(input.disabled).toBe(false)
    expect(host!.textContent).toContain(`默认 ${TOOL_PARALLEL_LIMIT_DEFAULTS.defaultLimit} 个`)
    expect(host!.textContent).toContain('已保存 14 个')
    expect(host!.textContent).toContain('不设上限')
    // 无线条视觉风格：不使用分割线元素。
    expect(host!.querySelector('hr')).toBeNull()
  })

  it('刷新、默认值、保存三个动作都能回传控制器', async () => {
    const refreshToolParallelLimitConfig = vi.fn()
    const saveToolParallelLimitConfig = vi.fn()
    const resetToolParallelLimitConfigDraftToDefaults = vi.fn()
    await act(async () => {
      root.render(
        renderSection(
          { draft: { maxParallelTools: '20' }, value: { maxParallelTools: 20 } },
          {
            refreshToolParallelLimitConfig,
            saveToolParallelLimitConfig,
            resetToolParallelLimitConfigDraftToDefaults,
          },
        ),
      )
    })
    const buttons = Array.from(host!.querySelectorAll('button'))
    const byText = (text: string) => buttons.find((button) => String(button.textContent || '').includes(text))
    await act(async () => {
      byText('刷新')?.click()
      byText('默认值')?.click()
      byText('保存')?.click()
    })
    expect(refreshToolParallelLimitConfig).toHaveBeenCalledWith(true)
    expect(resetToolParallelLimitConfigDraftToDefaults).toHaveBeenCalled()
    expect(saveToolParallelLimitConfig).toHaveBeenCalled()
  })

  it('加载与保存中禁用输入与按钮，并如实展示错误文案', async () => {
    await act(async () => {
      root.render(
        renderSection(
          {
            saving: true,
            draft: { maxParallelTools: '0' },
            value: { maxParallelTools: 14 },
            error: '读取失败',
            saveError: '同时运行上限必须是大于等于 1 的整数',
          },
          {},
        ),
      )
    })
    expect(limitInput(host!).disabled).toBe(true)
    const buttons = Array.from(host!.querySelectorAll('button'))
    for (const button of buttons) {
      expect(button.disabled).toBe(true)
    }
    expect(host!.textContent).toContain('读取失败')
    expect(host!.textContent).toContain('同时运行上限必须是大于等于 1 的整数')
  })
})

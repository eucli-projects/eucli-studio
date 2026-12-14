// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PerfLogSettingsPanel,
  type PerfLogPanelPreset,
  type PerfLogPanelSettings,
  type PerfLogPanelStatus,
  type PerfLogSettingsPanelProps,
} from './PerfLogSettingsPanel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const PRESETS: readonly PerfLogPanelPreset[] = [
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' },
]

function makeSettings(patch: Partial<PerfLogPanelSettings> = {}): PerfLogPanelSettings {
  return { enabled: false, sensitivity: 'medium', maxTotalMb: 64, maxFiles: 8, maxAgeDays: 7, ...patch }
}

function makeStatus(patch: Partial<NonNullable<PerfLogPanelStatus>> = {}): PerfLogPanelStatus {
  return { records: 3, bytes: 2 * 1024 * 1024, files: 2, dir: '/tmp/fw-perf-log', error: '', ...patch }
}

// 面板是纯 props 展示层，所以测试里给一份全默认 props，再用 Object.assign 覆盖需要的几项：
// 这样新增 prop 时这里必须同步（类型会报错），不会静默漏测。
function makeProps(patch: Partial<PerfLogSettingsPanelProps> = {}): PerfLogSettingsPanelProps {
  const base: PerfLogSettingsPanelProps = {
    loading: false,
    settings: makeSettings(),
    presets: PRESETS,
    status: makeStatus(),
    clearing: false,
    onToggle: vi.fn(),
    onSensitivity: vi.fn(),
    onLimitsCommit: vi.fn(),
    onOpenDir: vi.fn(),
    onClear: vi.fn(),
  }
  return Object.assign({}, base, patch)
}

describe('性能日志设置面板', () => {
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
    // 弹窗走 Portal 挂在 body 上，必须整块清掉，否则会污染后续用例。
    document.body.innerHTML = ''
  })

  async function render(patch: Partial<PerfLogSettingsPanelProps> = {}) {
    await act(async () => {
      root.render(<PerfLogSettingsPanel {...makeProps(patch)} />)
    })
  }

  function findButton(text: string, scope: ParentNode = host!) {
    const button = Array.from(scope.querySelectorAll('button')).find((node) => node.textContent === text)
    if (!button) throw new Error(`按钮未找到: ${text}`)
    return button as HTMLButtonElement
  }

  function findSwitch() {
    const input = host!.querySelector('input[type="checkbox"]') as HTMLInputElement | null
    if (!input) throw new Error('记录开关未找到')
    return input
  }

  function findLimit(label: string) {
    const input = host!.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement | null
    if (!input) throw new Error(`限额输入框未找到: ${label}`)
    return input
  }

  // 直接写 value 不会触发 React 的 onChange，必须走原型 setter 再补一个 input 事件。
  function typeInto(input: HTMLInputElement, next: string) {
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    setValue.call(input, next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  it('打开开关回传开启意图', async () => {
    const onToggle = vi.fn()
    await render({ onToggle })
    expect(findSwitch().checked).toBe(false)

    await act(async () => {
      findSwitch().click()
    })

    expect(onToggle).toHaveBeenCalledWith(true)
  })

  it('点档位回传对应灵敏度值', async () => {
    const onSensitivity = vi.fn()
    await render({ onSensitivity })

    await act(async () => {
      findButton('高').click()
    })

    expect(onSensitivity).toHaveBeenCalledWith('high')
  })

  it('限额回车只提交被改动的那一个字段', async () => {
    const onLimitsCommit = vi.fn()
    await render({ onLimitsCommit })
    const input = findLimit('总量')

    await act(async () => {
      input.focus()
      typeInto(input, '128')
    })
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    expect(onLimitsCommit).toHaveBeenCalledTimes(1)
    expect(onLimitsCommit).toHaveBeenCalledWith({ maxTotalMb: 128 })
  })

  it('非法限额不提交并恢复生效值', async () => {
    const onLimitsCommit = vi.fn()
    await render({ onLimitsCommit })
    const input = findLimit('文件数')

    await act(async () => {
      input.focus()
      typeInto(input, '0')
      input.blur()
    })

    expect(onLimitsCommit).not.toHaveBeenCalled()
    expect(input.value).toBe('8')
  })

  it('清空日志先弹确认，确认后才回调', async () => {
    const onClear = vi.fn()
    await render({ onClear })

    await act(async () => {
      findButton('清空日志').click()
    })

    expect(onClear).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('清空性能日志')
    expect(document.body.textContent).toContain('删除后不可恢复')

    await act(async () => {
      findButton('确认清空', document.body).click()
    })

    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('status.error 原样显示在页面上', async () => {
    await render({ status: makeStatus({ error: '日志目录不可写：EACCES' }) })

    expect(document.body.textContent).toContain('日志目录不可写：EACCES')
  })

  it('loading 时禁用交互，clearing 时清空按钮改为清理中', async () => {
    await render({ loading: true })

    expect(findSwitch().disabled).toBe(true)
    expect(findLimit('总量').disabled).toBe(true)
    expect(findButton('高').disabled).toBe(true)
    expect(findButton('打开文件夹').disabled).toBe(true)
    expect(findButton('清空日志').disabled).toBe(true)

    await render({ clearing: true })

    expect(findSwitch().disabled).toBe(false)
    expect(findButton('清理中…').disabled).toBe(true)
  })

  it('外部限额更新后自动反映到输入框，点击刷新状态触发回调', async () => {
    const onRefreshStatus = vi.fn()
    await render({ settings: makeSettings({ maxTotalMb: 64 }), onRefreshStatus })
    expect(findLimit('总量').value).toBe('64')

    await render({ settings: makeSettings({ maxTotalMb: 512 }), onRefreshStatus })
    expect(findLimit('总量').value).toBe('512')

    await act(async () => {
      findButton('刷新状态').click()
    })
    expect(onRefreshStatus).toHaveBeenCalledTimes(1)
  })
})

// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PerfLogRuntimeStatus } from '../../runtime/perf/perfLogRuntime'
import type { PerfLogService, PerfLogServiceSnapshot } from '../../runtime/perf/perfLogService'
import { PerfLogSettingsSection } from './PerfLogSettingsSection'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function makeStatus(patch: Partial<PerfLogRuntimeStatus> = {}): PerfLogRuntimeStatus {
  return { records: 3, bytes: 2 * 1024 * 1024, files: 2, dir: '/tmp/fw-perf-log', error: '', ...patch }
}

// 假服务：容器通过 useSyncExternalStore 消费快照，动作统一委托给 service。
function makeService(initialStatus: PerfLogRuntimeStatus = makeStatus()) {
  const listeners = new Set<() => void>()
  let snapshot: PerfLogServiceSnapshot = { status: initialStatus, clearing: false, running: true }
  const notify = () => {
    for (const listener of Array.from(listeners)) listener()
  }
  const refreshStatus = vi.fn(async () => {
    notify()
    return snapshot.status!
  })
  const clear = vi.fn(async () => {
    snapshot = { ...snapshot, status: { ...initialStatus, records: 0, files: 0, bytes: 0, error: '' } }
    notify()
  })
  const openDir = vi.fn(async () => undefined)
  const service: PerfLogService = {
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    refreshStatus,
    clear,
    openDir,
    getRuntime: () => null,
    dispose: vi.fn(),
  }
  return {
    service,
    refreshStatus,
    clear,
    openDir,
    setSnapshot(next: Partial<PerfLogServiceSnapshot>) {
      snapshot = { ...snapshot, ...next }
      notify()
    },
  }
}

function makeController(perfLog: Record<string, unknown>) {
  return {
    getState: () => ({ loading: false, data: { settings: { perfLog } } }),
    actions: {
      setPerfLogEnabled: vi.fn(),
      setPerfLogSensitivity: vi.fn(),
      setPerfLogLimits: vi.fn(),
    },
  }
}

const SETTINGS = { enabled: true, sensitivity: 'sensitive', maxTotalMb: 128, maxFiles: 20, maxAgeDays: 7 }

describe('性能日志设置容器', () => {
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
    // 清空确认框走 Portal 挂在 body 上，必须整块清掉，否则会污染后续用例。
    document.body.innerHTML = ''
  })

  async function renderSection(service: PerfLogService | null, controller: ReturnType<typeof makeController>) {
    await act(async () => {
      root.render(<PerfLogSettingsSection controller={controller} service={service} />)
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

  it('把落盘设置与外部服务快照原样喂给面板', async () => {
    const fake = makeService()
    await renderSection(fake.service, makeController(SETTINGS))

    expect(findSwitch().checked).toBe(true)
    expect((host!.querySelector('input[aria-label="总量"]') as HTMLInputElement).value).toBe('128')
    expect((host!.querySelector('input[aria-label="文件数"]') as HTMLInputElement).value).toBe('20')
    expect(findButton('灵敏').getAttribute('aria-pressed')).toBe('true')
    expect(document.body.textContent).toContain('3 条')
  })

  it('缺省设置按领域默认值显示', async () => {
    const controller = makeController({})
    await renderSection(null, controller)

    expect(findSwitch().checked).toBe(false)
    expect((host!.querySelector('input[aria-label="保留天数"]') as HTMLInputElement).value).toBe('30')
  })

  it('点开关走 controller 动作，不直接改服务状态', async () => {
    const fake = makeService()
    const controller = makeController(SETTINGS)
    await renderSection(fake.service, controller)

    await act(async () => {
      findSwitch().click()
    })

    expect(controller.actions.setPerfLogEnabled).toHaveBeenCalledWith(false)
    expect(fake.clear).not.toHaveBeenCalled()
  })

  it('点档位回传领域灵敏度值', async () => {
    const fake = makeService()
    const controller = makeController(SETTINGS)
    await renderSection(fake.service, controller)

    await act(async () => {
      findButton('迟钝').click()
    })

    expect(controller.actions.setPerfLogSensitivity).toHaveBeenCalledWith('relaxed')
  })

  it('点打开文件夹与刷新状态委托给外部服务', async () => {
    const fake = makeService()
    await renderSection(fake.service, makeController(SETTINGS))

    await act(async () => {
      findButton('打开文件夹').click()
      findButton('刷新状态').click()
    })

    expect(fake.openDir).toHaveBeenCalledTimes(1)
    expect(fake.refreshStatus).toHaveBeenCalledTimes(1)
  })

  it('清空日志经确认后调用服务并刷新展示数字', async () => {
    const fake = makeService()
    const controller = makeController(SETTINGS)
    await renderSection(fake.service, controller)

    await act(async () => {
      findButton('清空日志').click()
    })
    await act(async () => {
      findButton('确认清空', document.body).click()
    })

    expect(fake.clear).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('0 条')
  })

  it('服务快照携带错误时原样显示在状态区', async () => {
    const fake = makeService()
    fake.clear.mockImplementationOnce(async () => {
      fake.setSnapshot({ status: makeStatus({ error: '日志目录不可写' }) })
    })
    const controller = makeController(SETTINGS)
    await renderSection(fake.service, controller)

    await act(async () => {
      findButton('清空日志').click()
    })
    await act(async () => {
      findButton('确认清空', document.body).click()
    })

    expect(document.body.textContent).toContain('日志目录不可写')
  })

  it('运行时未接入时：设置可编辑、动作按钮禁用、状态显示零值', async () => {
    const controller = makeController(SETTINGS)
    await renderSection(null, controller)

    expect(findSwitch().disabled).toBe(false)
    expect(findButton('打开文件夹').disabled).toBe(true)
    expect(findButton('清空日志').disabled).toBe(true)
    expect(document.body.textContent).toContain('运行时未接入')
    expect(document.body.textContent).toContain('0 条')
  })
})

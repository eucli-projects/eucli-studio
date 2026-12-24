// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudioBootstrap } from '../domain/release'
import { EucliBoxConnectionOverlay } from './EucliBoxConnectionOverlay'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const noopWindowActions = {
  minimize: () => {},
  toggleMaximize: () => {},
  closeToTray: () => {},
  trueExit: () => {},
}

function migratingBootstrap(percent: number): StudioBootstrap {
  return {
    clientVersion: '0.7.15',
    clientEucliBoxCompatibility: {
      minimumVersion: '0.1.41',
      maximumVersionExclusive: '0.2.0',
    },
    eucliBoxConfigured: true,
    eucliBoxReachable: true,
    eucliBoxUrl: 'http://127.0.0.1:8765',
    eucliBoxVersion: '0.1.42',
    eucliBoxCompatibility: {
      compatible: true,
      reason: '',
      currentEucliBoxVersion: '0.1.42',
      requiredEucliBoxCompatibility: {
        minimumVersion: '0.1.41',
        maximumVersionExclusive: '0.2.0',
      },
    },
    startup: {
      phase: 'migrating',
      ready: false,
      stage: 'backing_up',
      fromVersion: '1.2.0',
      toVersion: '1.4.0',
      stepId: '',
      stepIndex: 0,
      stepTotal: 2,
      filesCompleted: 2,
      filesTotal: 4,
      bytesCompleted: 2048,
      bytesTotal: 4096,
      percent,
      message: '正在备份迁移涉及的数据（2/4 个文件）…',
    },
    businessAvailable: false,
    eucliBoxIssue: '正在备份迁移涉及的数据（2/4 个文件）…',
  }
}

describe('EucliBoxConnectionOverlay migrating phase', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('renders live migration stage, version arrow, percentage, and counters without connection form inputs', () => {
    act(() => {
      root.render(
        <EucliBoxConnectionOverlay
          phase="migrating"
          bootstrap={migratingBootstrap(35)}
          standalone={false}
          windowControlActions={noopWindowActions}
          onStartDragging={() => {}}
        />,
      )
    })

    expect(host.textContent).toContain('eucli-box 正在升级数据')
    expect(host.textContent).toContain('备份涉及数据')
    expect(host.textContent).toContain('数据版本 1.2.0 → 1.4.0')
    expect(host.textContent).toContain('35%')
    expect(host.textContent).toContain('2 / 4 个文件')
    expect(host.textContent).toContain('0 / 2')
    expect(host.textContent).toContain('已暂停写入')
    expect(host.querySelector('form')).toBeNull()
    expect(host.querySelector('#eucliBoxUrl')).toBeNull()
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('35')
  })

  it('renders the 100% completion state during minimum display dwell', () => {
    const completed = migratingBootstrap(100)
    completed.startup = {
      ...completed.startup!,
      stage: 'completed',
      filesCompleted: 4,
      stepIndex: 2,
      percent: 100,
      message: '数据升级已完成，正在进入工作区…',
    }
    act(() => {
      root.render(
        <EucliBoxConnectionOverlay
          phase="migrating"
          bootstrap={completed}
          standalone={false}
          windowControlActions={noopWindowActions}
          onStartDragging={() => {}}
        />,
      )
    })

    expect(host.textContent).toContain('eucli-box 数据升级完成')
    expect(host.textContent).toContain('升级完成')
    expect(host.textContent).toContain('100%')
    expect(host.textContent).toContain('即将恢复服务')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100')
  })
})

// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionConversationImageSection } from './SessionConversationImageSection'
import { SessionRequestTimeoutSection } from './SessionRequestTimeoutSection'
import { SessionToolAutoAsyncSection } from './SessionToolAutoAsyncSection'
import { SessionToolParallelLimitSection } from './SessionToolParallelLimitSection'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function unitLabels(host: HTMLElement) {
  return Array.from(host.querySelectorAll('label'))
    .map((el) => String(el.textContent || '').trim())
    .filter((text) => text === '秒' || text === '张' || text === '个')
}

function adornments(host: HTMLElement) {
  return Array.from(host.querySelectorAll('.MuiInputAdornment-root')).map((el) => String(el.textContent || '').trim())
}

describe('会话设置四分区：单单位展示与保存按钮未保存黄点', () => {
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

  it('请求超时：三个数值框不再出现重复的左上角「秒」标签，仅保留右侧「秒」，未保存时显示黄点', async () => {
    const controller = { actions: {} }
    const saved = { listModelsTimeoutMs: 30_000, completionTimeoutMs: 300_000, streamIdleTimeoutMs: 120_000 }
    await act(async () => {
      root.render(
        <SessionRequestTimeoutSection
          controller={controller}
          loading={false}
          modelRequestConfig={{
            value: saved,
            draft: { listModelsTimeoutSec: '30', completionTimeoutSec: '300', streamIdleTimeoutSec: '120' },
          }}
        />,
      )
    })
    expect(unitLabels(host!)).toEqual([])
    expect(adornments(host!)).toEqual(['秒', '秒', '秒'])
    expect(host!.querySelectorAll('input[type="number"][aria-label]').length).toBe(3)
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <SessionRequestTimeoutSection
          controller={controller}
          loading={false}
          modelRequestConfig={{
            value: saved,
            draft: { listModelsTimeoutSec: '45', completionTimeoutSec: '300', streamIdleTimeoutSec: '120' },
          }}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })

  it('会话图片：两个预算框仅保留右侧「张」，未保存时显示黄点', async () => {
    const controller = { actions: {} }
    const saved = {
      multiVersionEnabled: true,
      originalBudgetEnabled: true,
      originalBudgetCount: 2,
      historyBudgetEnabled: true,
      historyBudgetCount: 6,
    }
    const cleanDraft = {
      multiVersionEnabled: true,
      originalBudgetEnabled: true,
      originalBudgetCount: '2',
      historyBudgetEnabled: true,
      historyBudgetCount: '6',
    }
    await act(async () => {
      root.render(
        <SessionConversationImageSection
          controller={controller}
          loading={false}
          conversationImageConfig={{ value: saved, draft: cleanDraft }}
        />,
      )
    })
    expect(unitLabels(host!)).toEqual([])
    expect(adornments(host!)).toEqual(['张', '张'])
    expect(host!.querySelectorAll('input[type="number"][aria-label]').length).toBe(2)
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <SessionConversationImageSection
          controller={controller}
          loading={false}
          conversationImageConfig={{ value: saved, draft: { ...cleanDraft, historyBudgetCount: '8' } }}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })

  it('同步工具自动转异步：仅保留右侧「秒」，未保存时显示黄点', async () => {
    const controller = { actions: {} }
    const saved = { enabled: true, timeoutMs: 15_000 }
    await act(async () => {
      root.render(
        <SessionToolAutoAsyncSection
          controller={controller}
          loading={false}
          toolAutoAsyncConfig={{ value: saved, draft: { enabled: true, timeoutSeconds: '15' } }}
        />,
      )
    })
    expect(unitLabels(host!)).toEqual([])
    expect(adornments(host!)).toEqual(['秒'])
    expect(host!.querySelectorAll('input[type="number"][aria-label]').length).toBe(1)
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <SessionToolAutoAsyncSection
          controller={controller}
          loading={false}
          toolAutoAsyncConfig={{ value: saved, draft: { enabled: false, timeoutSeconds: '15' } }}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })

  it('工具并行调用上限：仅保留右侧「个」，未保存时显示黄点', async () => {
    const controller = { actions: {} }
    const saved = { maxParallelTools: 14 }
    await act(async () => {
      root.render(
        <SessionToolParallelLimitSection
          controller={controller}
          loading={false}
          toolParallelLimitConfig={{ value: saved, draft: { maxParallelTools: '14' } }}
        />,
      )
    })
    expect(unitLabels(host!)).toEqual([])
    expect(adornments(host!)).toEqual(['个'])
    expect(host!.querySelectorAll('input[type="number"][aria-label]').length).toBe(1)
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    await act(async () => {
      root.render(
        <SessionToolParallelLimitSection
          controller={controller}
          loading={false}
          toolParallelLimitConfig={{ value: saved, draft: { maxParallelTools: '32' } }}
        />,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })
})

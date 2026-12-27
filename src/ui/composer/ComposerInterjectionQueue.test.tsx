// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComposerInterjectionQueue } from './ComposerInterjectionQueue'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('ComposerInterjectionQueue 排队插话条交互', () => {
  let host: HTMLDivElement | null = null
  let root: Root | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) {
      const mounted = root
      act(() => {
        mounted.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  it('空队列时不渲染任何 DOM', () => {
    act(() => {
      root!.render(
        <ComposerInterjectionQueue items={[]} onRemove={() => {}} onClear={() => {}} />,
      )
    })
    expect(host?.textContent).toBe('')
  })

  it('展示排队条目文本与附件摘要，支持单条撤销与一键清空', () => {
    const onRemove = vi.fn()
    const onClear = vi.fn()
    act(() => {
      root!.render(
        <ComposerInterjectionQueue
          items={[
            { id: 'inj-1', message: '先补充这条要求', attachments: [], createdAt: 1 },
            {
              id: 'inj-2',
              message: '',
              attachments: [{ kind: 'image', name: 'design.png', mime: 'image/png' }],
              createdAt: 2,
            },
          ]}
          onRemove={onRemove}
          onClear={onClear}
        />,
      )
    })

    const rows = host!.querySelectorAll('[data-testid="interjection-item"]')
    expect(rows).toHaveLength(2)
    expect(host!.textContent).toContain('先补充这条要求')
    expect(host!.textContent).toContain('design.png')

    const removeButtons = host!.querySelectorAll<HTMLButtonElement>('[data-testid="interjection-remove-btn"]')
    expect(removeButtons).toHaveLength(2)
    act(() => {
      removeButtons[0].click()
    })
    expect(onRemove).toHaveBeenCalledWith('inj-1')

    const clearButton = host!.querySelector<HTMLButtonElement>('[data-testid="interjection-clear-btn"]')
    expect(clearButton).toBeTruthy()
    act(() => {
      clearButton!.click()
    })
    expect(onClear).toHaveBeenCalledTimes(1)
  })
})

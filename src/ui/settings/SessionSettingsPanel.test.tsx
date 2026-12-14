// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./SessionRequestTimeoutSection', () => ({
  SessionRequestTimeoutSection: () => <div data-testid="request-timeout" />,
}))
vi.mock('./SessionConversationImageSection', () => ({
  SessionConversationImageSection: () => <div data-testid="conversation-image" />,
}))
vi.mock('./SessionToolAutoAsyncSection', () => ({
  SessionToolAutoAsyncSection: () => <div data-testid="tool-auto-async" />,
}))
vi.mock('./SessionToolParallelLimitSection', () => ({
  SessionToolParallelLimitSection: (props: any) => (
    <div data-testid="tool-parallel-limit" data-limit={String(props.toolParallelLimitConfig?.draft?.maxParallelTools ?? '')} />
  ),
}))

import { SessionSettingsPanel } from './SessionSettingsPanel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('会话设置面板容器', () => {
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

  it('把四个会话分区全部渲染并透传并行上限配置', async () => {
    await act(async () => {
      root.render(
        <SessionSettingsPanel
          controller={{ actions: {} }}
          loading={false}
          modelRequestConfig={{}}
          conversationImageConfig={{}}
          toolAutoAsyncConfig={{}}
          toolParallelLimitConfig={{ draft: { maxParallelTools: '14' }, value: { maxParallelTools: 14 } }}
        />,
      )
    })

    expect(host!.querySelector('[data-testid="request-timeout"]')).not.toBeNull()
    expect(host!.querySelector('[data-testid="conversation-image"]')).not.toBeNull()
    expect(host!.querySelector('[data-testid="tool-auto-async"]')).not.toBeNull()
    const parallel = host!.querySelector('[data-testid="tool-parallel-limit"]')
    expect(parallel).not.toBeNull()
    expect(parallel?.getAttribute('data-limit')).toBe('14')
  })
})

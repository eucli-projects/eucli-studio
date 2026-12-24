// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToolCapabilityGrantsSection } from './ToolCapabilityGrantsSection'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('ToolCapabilityGrantsSection', () => {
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

  it('renders switches for both inject and request capabilities, defaults to enabled, and toggles explicitly', async () => {
    const setToolCapabilityGrant = vi.fn()
    const tool = {
      id: 'image_reader',
      capabilities: [
        {
          id: 'workspace',
          access: 'read',
          name: '工作区路径',
          description: '获取当前工作区的注册目录。',
          grantRequired: true,
          domain: 'workspace',
          delivery: 'both',
        },
        {
          id: 'session-attachments',
          access: 'write',
          name: '写入会话图片',
          description: '写入读取到的图片。',
          grantRequired: true,
          domain: 'session-attachments',
          delivery: 'request',
        },
      ],
    }

    await act(async () => {
      root.render(
        <ToolCapabilityGrantsSection
          controller={{ actions: { setToolCapabilityGrant } }}
          tool={tool}
          tools={{ capabilityGrantsDraft: { 'workspace:read': true, 'session-attachments:write': false } }}
        />,
      )
    })

    const text = host!.textContent || ''
    expect(text).toContain('工作区路径')
    expect(text).toContain('注入与请求')
    expect(text).toContain('写入会话图片')
    expect(text).toContain('运行请求')

    const checkboxes = Array.from(host!.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[]
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0].checked).toBe(true)
    expect(checkboxes[1].checked).toBe(false)

    await act(async () => {
      checkboxes[0].click()
    })
    expect(setToolCapabilityGrant).toHaveBeenCalledWith('workspace:read', false)

    await act(async () => {
      checkboxes[1].click()
    })
    expect(setToolCapabilityGrant).toHaveBeenCalledWith('session-attachments:write', true)
  })
})

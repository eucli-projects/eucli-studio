// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, IconButton } from '@mui/material'
import SaveIcon from '@mui/icons-material/Save'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsSaveBadge } from './SettingsSurfaces'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('SettingsSaveBadge 统一未保存右上角黄点', () => {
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

  it('dirty=false 时不渲染黄点，dirty=true 时在按钮右上角渲染黄点且不污染按钮文本', async () => {
    await act(async () => {
      root.render(
        <SettingsSaveBadge dirty={false}>
          <Button startIcon={<SaveIcon />}>保存</Button>
        </SettingsSaveBadge>,
      )
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    expect(host!.querySelector('button')?.textContent?.trim()).toBe('保存')

    await act(async () => {
      root.render(
        <SettingsSaveBadge dirty={true}>
          <Button startIcon={<SaveIcon />}>保存</Button>
        </SettingsSaveBadge>,
      )
    })
    const dot = host!.querySelector('[data-testid="unsaved-dot"]')
    expect(dot).not.toBeNull()
    expect(dot?.getAttribute('aria-label')).toBe('有未保存的修改')
    expect(host!.querySelector('button')?.textContent?.trim()).toBe('保存')
  })

  it('兼容 IconButton 形态与 fullWidth 布局', async () => {
    await act(async () => {
      root.render(
        <SettingsSaveBadge dirty={true} fullWidth>
          <IconButton aria-label="保存任务">
            <SaveIcon fontSize="small" />
          </IconButton>
        </SettingsSaveBadge>,
      )
    })
    expect(host!.querySelector('button[aria-label="保存任务"]')).not.toBeNull()
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()
  })
})

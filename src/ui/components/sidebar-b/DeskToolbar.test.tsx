// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { getColorThemeColors, resolveColorThemePreview } from '../../../domain/colorTheme'
import { createDeskSpace, defaultSessionDesks, DEFAULT_DESK_ID } from '../../../domain/deskSpaces'
import { createStudioMuiTheme } from '../../colorThemeStyles'
import { DeskToolbar } from './DeskToolbar'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const noop = () => {}

describe('工作桌面工具行', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) {
      void act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  function renderToolbar(props: Partial<React.ComponentProps<typeof DeskToolbar>> = {}) {
    const theme = createStudioMuiTheme('light', getColorThemeColors(resolveColorThemePreview(undefined, null)))
    const desks = props.desks ?? defaultSessionDesks().desks
    const activeDeskId = props.activeDeskId ?? desks[0].id
    act(() => {
      root.render(
        <ThemeProvider theme={theme}>
          <DeskToolbar
            desks={desks}
            activeDeskId={activeDeskId}
            itemCountByDeskId={{}}
            backgroundTopDot=""
            dotByDeskId={{}}
            onSelectDesk={noop}
            onCreateDesk={noop}
            onRenameDesk={noop}
            onSetDeskColor={noop}
            onReorderDesks={noop}
            onRequestDeleteDesk={noop}
            hasExpandedGroups
            onCollapseAll={noop}
            onCreateGroup={noop}
            {...props}
          />
        </ThemeProvider>,
      )
    })
  }

  function labels(): string[] {
    return Array.from(host!.querySelectorAll('button[aria-label]')).map(
      (node) => node.getAttribute('aria-label') || '',
    )
  }

  it('左侧是桌面切换按钮，右侧依次是收起全部和新建分组', () => {
    renderToolbar()

    expect(labels()).toEqual(['切换工作桌面', '收起全部', '新建分组'])
    expect(host!.textContent).toContain('默认桌面')
  })

  it('有展开着的分组时可点，点击交给回调；没有时置灰', () => {
    let calls = 0
    renderToolbar({ onCollapseAll: () => (calls += 1) })

    const button = host!.querySelector('button[aria-label="收起全部"]') as HTMLButtonElement
    expect(button.disabled).toBe(false)
    act(() => button.click())
    expect(calls).toBe(1)

    renderToolbar({ hasExpandedGroups: false })
    expect((host!.querySelector('button[aria-label="收起全部"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('点击左侧桌面切换按钮展开浮层，支持切换桌面和新建桌面', () => {
    const step = createDeskSpace(defaultSessionDesks(), { name: '调研桌面', color: '#2563eb' })
    const selected: string[] = []
    let created = 0
    renderToolbar({
      desks: step.desks.desks,
      activeDeskId: DEFAULT_DESK_ID,
      onSelectDesk: (id) => selected.push(id),
      onCreateDesk: () => {
        created += 1
      },
    })

    const trigger = host!.querySelector('button[aria-label="切换工作桌面"]') as HTMLButtonElement
    act(() => trigger.click())

    const secondItem = document.body.querySelector('[data-desk-option-id="' + step.created.id + '"]') as HTMLElement
    expect(secondItem).toBeTruthy()
    expect(secondItem.textContent).toContain('调研桌面')

    act(() => secondItem.click())
    expect(selected).toEqual([step.created.id])

    // 重新打开浮层点「新建桌面」
    act(() => trigger.click())
    const createBtn = document.body.querySelector('[data-desk-create="1"]') as HTMLElement
    expect(createBtn).toBeTruthy()
    act(() => createBtn.click())
    expect(created).toBe(1)
  })

  it('其他桌面有未读提醒时在切换按钮上亮起最高优先级状态点', () => {
    renderToolbar({ backgroundTopDot: 'waiting_confirmation' })

    expect(host!.querySelector('[data-desk-bg-dot="waiting_confirmation"]')).toBeTruthy()
  })
})

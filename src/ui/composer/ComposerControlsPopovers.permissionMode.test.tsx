// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComposerControlsPopovers } from './ComposerControlsPopovers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const OPTIONS = [
  { value: 'strict', label: '严格', description: '本会话内所有白名单工具调用一律先确认' },
  { value: 'standard', label: '标准', description: '默认档位，按工作区路径围栏与角色策略判断' },
  { value: 'auto', label: '全自动', description: '本会话内跳过路径围栏与角色询问直接放行（仅守角色白名单）' },
]

describe('当前会话权限档位弹层', () => {
  let host: HTMLDivElement | null = null
  let anchor: HTMLButtonElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    anchor = document.createElement('button')
    document.body.appendChild(anchor)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) {
      act(() => root.unmount())
      root = null
    }
    host?.remove()
    host = null
    anchor?.remove()
    anchor = null
  })

  it('展示业务端声明的三档并触发选档回调', () => {
    const pickPermissionMode = vi.fn()
    act(() => {
      root.render(
        <ComposerControlsPopovers
          controller={{}}
          loading={false}
          providers={[]}
          modelGroups={[]}
          roleSessionControlsEnabled={true}
          tempModelPickerEl={null}
          closeTempModelPicker={() => {}}
          tempModelSource="provider"
          onTempModelSourceChanged={() => {}}
          tempModelProviderId=""
          onTempProviderChanged={() => {}}
          tempModelGroupId=""
          onTempModelGroupChanged={() => {}}
          tempModelPick=""
          setTempModelPick={() => {}}
          tempModelReady={false}
          roleModelCandidates={[]}
          tempModelHighlightKey=""
          onPickRoleModelCandidate={() => {}}
          clearTempModelOverride={() => {}}
          hasChatOverride={false}
          saveTempModelOverride={() => {}}
          reasoningPickerEl={null}
          closeReasoningPicker={() => {}}
          activeEffectiveReasoningEffort=""
          activeChatReasoningEffort=""
          pickReasoningEffort={() => {}}
          clearReasoningEffort={() => {}}
          hasChatReasoningOverride={false}
          permissionPickerEl={anchor}
          closePermissionPicker={() => {}}
          permissionModeOptions={OPTIONS}
          activeEffectivePermissionMode="standard"
          pickPermissionMode={pickPermissionMode}
          asyncToolTasksEl={null}
          closeAsyncToolTasks={() => {}}
          refreshAsyncToolTasks={() => {}}
          asyncToolTasksLoading={false}
          asyncToolTasks={[]}
        />,
      )
    })

    const area = document.querySelector('[data-area="permission-mode"]')
    expect(area).not.toBeNull()
    expect(area!.textContent).toContain('严格')
    expect(area!.textContent).toContain('标准')
    expect(area!.textContent).toContain('全自动')
    expect(area!.textContent).toContain('当前生效')

    const autoButton = Array.from(area!.querySelectorAll('button')).find((btn) => btn.textContent?.includes('全自动'))
    expect(autoButton).toBeTruthy()
    act(() => {
      autoButton!.click()
    })
    expect(pickPermissionMode).toHaveBeenCalledWith('auto')
  })
})

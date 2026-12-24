// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtifactStoreDialog } from './ArtifactStoreDialog'
import type { ArtifactReleaseCandidate, ReleaseCandidatesView } from '../../domain/release'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function makeCandidate(overrides: Partial<ArtifactReleaseCandidate> = {}): ArtifactReleaseCandidate {
  return {
    artifact: { kind: 'tool', id: 'image_reader' },
    source: { kind: 'github', repository: 'https://github.com/eucli-projects/eucli-box-series-release', owner: 'eucli-projects', name: 'official' },
    installed: false,
    currentVersion: '',
    latestVersion: '0.2.0',
    status: 'completed',
    publishedAt: '2026-12-24T08:00:00Z',
    updateAvailable: true,
    releaseUrl: '',
    releaseNotes: '',
    downloadSize: 2048,
    compatibility: {
      compatible: true,
      reason: '',
      currentEucliBoxVersion: '0.1.37',
      requiredEucliBoxCompatibility: { minimumVersion: '0.1.0', maximumVersionExclusive: '0.2.0' },
    },
    capabilities: [
      {
        id: 'workspace',
        access: 'read',
        name: '工作区路径',
        description: '读取工作区目录表',
        grantRequired: true,
        domain: 'workspace',
        delivery: 'both',
      },
      {
        id: 'session-attachments',
        access: 'write',
        name: '写入会话图片',
        description: '将图片写入当前会话',
        grantRequired: true,
        domain: 'session-attachments',
        delivery: 'request',
      },
    ],
    capabilitiesDeclared: true,
    affectedArtifacts: [],
    failureReason: '',
    ...overrides,
  }
}

function makeView(candidates: ArtifactReleaseCandidate[]): ReleaseCandidatesView {
  return {
    status: 'completed',
    source: 'official',
    checkedAt: '2026-12-24T08:00:00Z',
    failing: [],
    candidates,
    installations: [],
    sourceCandidates: { official: candidates },
    sourceCheckedAt: { official: '2026-12-24T08:00:00Z' },
  }
}

function findButtonByText(text: string): HTMLButtonElement | null {
  const buttons = Array.from(document.body.querySelectorAll('button')) as HTMLButtonElement[]
  return buttons.find((button) => (button.textContent || '').trim() === text) || null
}

describe('ArtifactStoreDialog tool pre-install capability confirmation', () => {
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

  it('shows tool capability confirmation dialog before installing and only calls onAction after user confirms', async () => {
    const onAction = vi.fn()
    const view = makeView([makeCandidate()])

    await act(async () => {
      root.render(
        <ArtifactStoreDialog
          open
          onClose={() => {}}
          kind="tool"
          title="AI 工具商店"
          releaseView={view}
          installStates={{}}
          onAction={onAction}
          onCancel={() => {}}
          onSync={() => {}}
          onRefresh={() => {}}
          getInstallSource={async () => ({ source: 'official', problem: '' })}
          getSources={async () => ({ sources: [], problem: '' })}
        />,
      )
    })

    const installBtn = findButtonByText('安装')
    expect(installBtn).not.toBeNull()

    // 点击安装先弹二次确认框，不直接向 Box 发起安装请求。
    await act(async () => {
      installBtn!.click()
    })
    expect(onAction).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('确认安装 AI 工具')
    expect(document.body.textContent).toContain('工作区路径')
    expect(document.body.textContent).toContain('写入会话图片')

    // 点取消关闭确认框，依然不发安装请求。
    const cancelBtn = findButtonByText('取消')
    expect(cancelBtn).not.toBeNull()
    await act(async () => {
      cancelBtn!.click()
    })
    expect(onAction).not.toHaveBeenCalled()

    // 重新点击安装并确认，才触发 onAction。
    await act(async () => {
      findButtonByText('安装')!.click()
    })
    const confirmBtn = findButtonByText('确认并安装')
    expect(confirmBtn).not.toBeNull()
    await act(async () => {
      confirmBtn!.click()
    })
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledWith({ kind: 'tool', id: 'image_reader' }, 'install')
  })

  it('distinguishes explicit zero-capability tools from legacy indexes lacking capability metadata', async () => {
    const onAction = vi.fn()
    const view = makeView([
      makeCandidate({
        artifact: { kind: 'tool', id: 'context7' },
        capabilitiesDeclared: true,
        capabilities: [],
      }),
      makeCandidate({
        artifact: { kind: 'tool', id: 'legacy-tool' },
        capabilitiesDeclared: false,
        capabilities: [],
      }),
    ])

    await act(async () => {
      root.render(
        <ArtifactStoreDialog
          open
          onClose={() => {}}
          kind="tool"
          title="AI 工具商店"
          releaseView={view}
          installStates={{}}
          onAction={onAction}
          onCancel={() => {}}
          onSync={() => {}}
          onRefresh={() => {}}
          getInstallSource={async () => ({ source: 'official', problem: '' })}
          getSources={async () => ({ sources: [], problem: '' })}
        />,
      )
    })

    const installButtons = (Array.from(document.body.querySelectorAll('button')) as HTMLButtonElement[]).filter(
      (btn) => (btn.textContent || '').trim() === '安装',
    )
    expect(installButtons).toHaveLength(2)

    await act(async () => {
      installButtons[0].click()
    })
    expect(document.body.textContent).toContain('未声明任何宿主能力')

    await act(async () => {
      findButtonByText('取消')!.click()
    })

    await act(async () => {
      installButtons[1].click()
    })
    expect(document.body.textContent).toContain('未附带能力清单')
  })

  it('keeps system plugin installation direct without tool capability confirmation dialog', async () => {
    const onAction = vi.fn()
    const view = makeView([
      makeCandidate({
        artifact: { kind: 'plugin', id: 'time-plugin' },
        capabilitiesDeclared: false,
        capabilities: [],
      }),
    ])

    await act(async () => {
      root.render(
        <ArtifactStoreDialog
          open
          onClose={() => {}}
          kind="plugin"
          title="系统插件商店"
          releaseView={view}
          installStates={{}}
          onAction={onAction}
          onCancel={() => {}}
          onSync={() => {}}
          onRefresh={() => {}}
          getInstallSource={async () => ({ source: 'official', problem: '' })}
          getSources={async () => ({ sources: [], problem: '' })}
        />,
      )
    })

    await act(async () => {
      findButtonByText('安装')!.click()
    })
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledWith({ kind: 'plugin', id: 'time-plugin' }, 'install')
  })
})

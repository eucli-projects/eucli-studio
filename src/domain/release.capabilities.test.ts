import { describe, expect, it } from 'vitest'
import { normalizeArtifactCandidateList } from './release'

describe('normalizeArtifactCandidateList capabilities', () => {
  it('preserves declared tool capabilities with host-derived domain and delivery', () => {
    const list = normalizeArtifactCandidateList({
      source: 'official',
      candidates: [
        {
          artifact: { kind: 'tool', id: 'ai-image' },
          source: { kind: 'github', name: 'official', repository: 'https://github.com/eucli-projects/eucli-box-series-release' },
          installed: false,
          latestVersion: '0.2.0',
          status: 'completed',
          updateAvailable: true,
          capabilitiesDeclared: true,
          capabilities: [
            {
              id: 'session-attachments',
              access: 'write',
              name: '写入会话图片',
              description: '写入生成的图片',
              grantRequired: true,
              domain: 'session-attachments',
              delivery: 'request',
            },
          ],
        },
        {
          artifact: { kind: 'tool', id: 'context7' },
          source: { kind: 'github', name: 'official', repository: 'https://github.com/eucli-projects/eucli-box-series-release' },
          installed: false,
          latestVersion: '0.2.0',
          status: 'completed',
          updateAvailable: true,
          capabilitiesDeclared: true,
          capabilities: [],
        },
        {
          artifact: { kind: 'tool', id: 'legacy-tool' },
          source: { kind: 'github', name: 'official', repository: 'https://github.com/eucli-projects/eucli-box-series-release' },
          installed: false,
          latestVersion: '0.1.0',
          status: 'completed',
          updateAvailable: true,
        },
      ],
    })

    expect(list.candidates[0].capabilitiesDeclared).toBe(true)
    expect(list.candidates[0].capabilities).toEqual([
      {
        id: 'session-attachments',
        access: 'write',
        name: '写入会话图片',
        description: '写入生成的图片',
        grantRequired: true,
        domain: 'session-attachments',
        delivery: 'request',
      },
    ])

    expect(list.candidates[1].capabilitiesDeclared).toBe(true)
    expect(list.candidates[1].capabilities).toEqual([])

    expect(list.candidates[2].capabilitiesDeclared).toBe(false)
    expect(list.candidates[2].capabilities).toEqual([])
  })
})

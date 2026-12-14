import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SETTINGS_DIR = path.resolve(__dirname)

function listSettingsSourceFiles() {
  return fs
    .readdirSync(SETTINGS_DIR)
    .filter((name) => name.endsWith('.tsx') && !name.endsWith('.test.tsx'))
    .sort()
    .map((name) => ({ name, fullPath: path.join(SETTINGS_DIR, name), source: fs.readFileSync(path.join(SETTINGS_DIR, name), 'utf8') }))
}

// 解析每个 <TextField ... /> 块，检查是否存在 label 与 InputAdornment 文本完全重复的情况。
function extractTextFieldBlocks(source: string) {
  const blocks: string[] = []
  const marker = '<TextField'
  let index = 0
  while (index < source.length) {
    const start = source.indexOf(marker, index)
    if (start < 0) break
    let cursor = start + marker.length
    let braceDepth = 0
    let inSingle = false
    let inDouble = false
    let inTemplate = false
    while (cursor < source.length) {
      const ch = source[cursor]
      const prev = source[cursor - 1]
      if (inSingle) {
        if (ch === "'" && prev !== '\\') inSingle = false
      } else if (inDouble) {
        if (ch === '"' && prev !== '\\') inDouble = false
      } else if (inTemplate) {
        if (ch === '`' && prev !== '\\') inTemplate = false
      } else if (ch === "'") {
        inSingle = true
      } else if (ch === '"') {
        inDouble = true
      } else if (ch === '`') {
        inTemplate = true
      } else if (ch === '{') {
        braceDepth += 1
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1)
      } else if (ch === '>' && braceDepth === 0) {
        blocks.push(source.slice(start, cursor + 1))
        cursor += 1
        break
      }
      cursor += 1
    }
    index = cursor
  }
  return blocks
}

describe('设置页 UI 一致性契约（防重复单位与统一保存黄点）', () => {
  it('所有设置页 TextField 不得出现与 InputAdornment 完全相同的重复 label', () => {
    const offenders: string[] = []
    for (const file of listSettingsSourceFiles()) {
      for (const block of extractTextFieldBlocks(file.source)) {
        const labelMatch = block.match(/\blabel=(?:"([^"]+)"|'([^']+)')/)
        const adornmentMatch = block.match(/<InputAdornment[^>]*>([^<{]+)<\/InputAdornment>/)
        if (!labelMatch || !adornmentMatch) continue
        const label = (labelMatch[1] || labelMatch[2] || '').trim()
        const adornment = adornmentMatch[1].trim()
        if (label && adornment && label === adornment) {
          offenders.push(`${file.name}: label="${label}" 与 InputAdornment="${adornment}" 重复`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('所有带 SaveIcon 的设置页保存按钮必须接入统一的 SettingsSaveBadge', () => {
    const missingBadge: string[] = []
    for (const file of listSettingsSourceFiles()) {
      if (!file.source.includes('<SaveIcon')) continue
      if (!file.source.includes('<SettingsSaveBadge')) {
        missingBadge.push(`${file.name}: 包含 <SaveIcon 但未使用 <SettingsSaveBadge`)
      }
    }
    expect(missingBadge).toEqual([])
  })

  it('所有设置内编辑弹窗的保存按钮也必须接入 SettingsSaveBadge', () => {
    const dialogFiles = [
      'ApiRelaySettingsPanel.tsx',
      'PlaceholderSettingsPanel.tsx',
      'PromptFolderPicker.tsx',
      'StickersSettingsPanel.tsx',
      'WallpaperViewEditorDialog.tsx',
    ]
    const byName = new Map(listSettingsSourceFiles().map((file) => [file.name, file.source]))
    const missing = dialogFiles.filter((name) => !String(byName.get(name) || '').includes('<SettingsSaveBadge'))
    expect(missing).toEqual([])
  })

  it('禁止在 SettingsSurfaces 之外散落手写保存按钮右上角黄点样式，统一复用 SettingsSaveBadge', () => {
    const duplicates: string[] = []
    for (const file of listSettingsSourceFiles()) {
      if (file.name === 'SettingsSurfaces.tsx') continue
      if (file.source.includes('top: -3') && file.source.includes('right: -3') && file.source.includes("bgcolor: 'warning.main'")) {
        duplicates.push(file.name)
      }
    }
    expect(duplicates).toEqual([])
  })
})

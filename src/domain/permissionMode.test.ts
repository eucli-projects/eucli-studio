import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SESSION_PERMISSION_MODE,
  chatPermissionMode,
  effectivePermissionMode,
  hasCustomPermissionMode,
  normalizeSessionPermissionMode,
  permissionModeLabel,
} from './permissionMode'

describe('会话权限档位', () => {
  const options = [
    { value: 'strict', label: '严格', description: '一律先确认' },
    { value: 'standard', label: '标准', description: '默认档位' },
    { value: 'auto', label: '全自动', description: '跳过围栏与询问' },
  ]

  it('只修剪空白不私造词汇表', () => {
    expect(normalizeSessionPermissionMode('  auto  ')).toBe('auto')
    expect(normalizeSessionPermissionMode('brand_new_mode')).toBe('brand_new_mode')
    expect(normalizeSessionPermissionMode('')).toBe('')
  })

  it('从会话对象与元数据读取已保存档位，缺省回默认标准档', () => {
    expect(chatPermissionMode({ permissionMode: 'strict' })).toBe('strict')
    expect(chatPermissionMode({ metadata: { permissionMode: 'auto' } })).toBe('auto')
    expect(chatPermissionMode({})).toBe('')
    expect(effectivePermissionMode({})).toBe(DEFAULT_SESSION_PERMISSION_MODE)
    expect(effectivePermissionMode({ permissionMode: 'auto' })).toBe('auto')
  })

  it('按业务端清单查展示名，缺失或未知时优雅回显', () => {
    expect(permissionModeLabel('strict', options)).toBe('严格')
    expect(permissionModeLabel('', options)).toBe('标准')
    expect(permissionModeLabel('custom_tier', options)).toBe('custom_tier')
    expect(permissionModeLabel('', [])).toBe('标准')
  })

  it('仅在非默认档位时标记为自定义高亮', () => {
    expect(hasCustomPermissionMode('')).toBe(false)
    expect(hasCustomPermissionMode('standard')).toBe(false)
    expect(hasCustomPermissionMode('strict')).toBe(true)
    expect(hasCustomPermissionMode('auto')).toBe(true)
  })
})

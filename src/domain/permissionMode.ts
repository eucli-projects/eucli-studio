// 会话权限档位在客户端没有硬编码词汇表：
// 取值域与展示文案由业务端通过 GET /api/capabilities 声明，
// 客户端只承载已保存的取值并按业务端清单渲染展示名。

export type SessionPermissionMode = string

export const DEFAULT_SESSION_PERMISSION_MODE: SessionPermissionMode = 'standard'

function trimMode(value: unknown): SessionPermissionMode {
  return String(value ?? '').trim()
}

export function normalizeSessionPermissionMode(value: unknown): SessionPermissionMode {
  return trimMode(value)
}

export function chatPermissionMode(chat: unknown): SessionPermissionMode {
  const c = chat && typeof chat === 'object' ? (chat as Record<string, unknown>) : null
  if (!c) return ''
  const direct = trimMode(c.permissionMode)
  if (direct) return direct
  const meta = c.metadata && typeof c.metadata === 'object' ? (c.metadata as Record<string, unknown>) : null
  return trimMode(meta?.permissionMode)
}

export function effectivePermissionMode(chat: unknown): SessionPermissionMode {
  return chatPermissionMode(chat) || DEFAULT_SESSION_PERMISSION_MODE
}

export function permissionModeLabel(value: unknown, options: Array<{ value: string; label: string }>): string {
  const mode = trimMode(value) || DEFAULT_SESSION_PERMISSION_MODE
  const matched = options.find((option) => String(option?.value ?? '').trim() === mode)
  const label = String(matched?.label ?? '').trim()
  if (label) return label
  return mode === DEFAULT_SESSION_PERMISSION_MODE ? '标准' : mode
}

export function hasCustomPermissionMode(value: unknown): boolean {
  const mode = trimMode(value)
  return !!mode && mode !== DEFAULT_SESSION_PERMISSION_MODE
}

export type ToolCapabilityItem = {
  id: string
  access: 'read' | 'write' | 'reference' | string
  name: string
  description: string
  grantRequired: boolean
  domain: string
  delivery: 'inject' | 'request' | 'both' | string
}

// normalizeToolCapabilities 把工具清单或商店候选里的能力列表归一成统一结构。
export function normalizeToolCapabilities(value: unknown): ToolCapabilityItem[] {
  const list = Array.isArray(value) ? value : []
  const out: ToolCapabilityItem[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = String(record.id ?? '').trim()
    const access = String(record.access ?? '').trim()
    if (!id || !access) continue
    out.push({
      id,
      access,
      name: String(record.name ?? '').trim(),
      description: String(record.description ?? '').trim(),
      grantRequired: record.grantRequired === true,
      domain: String(record.domain ?? '').trim(),
      delivery: String(record.delivery ?? '').trim(),
    })
  }
  return out
}

// normalizeCapabilityGrants 保留显式的布尔开关状态（true 与 false 均具语义：默认全开，false 表示显式关闭）。
export function normalizeCapabilityGrants(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, boolean> = {}
  for (const [key, granted] of Object.entries(value as Record<string, unknown>)) {
    const normalized = String(key || '').trim()
    if (!normalized || typeof granted !== 'boolean') continue
    out[normalized] = granted
  }
  return out
}

// capabilityAccessLabel 把能力访问方式翻译为界面标签。
export function capabilityAccessLabel(access: unknown): string {
  switch (String(access ?? '').trim()) {
    case 'write':
      return '写入'
    case 'reference':
      return '引用'
    default:
      return '读取'
  }
}

// capabilityDeliveryLabel 把能力交付方式翻译为界面标签；仅说明传递时机，不代表特权区分。
export function capabilityDeliveryLabel(delivery: unknown): string {
  switch (String(delivery ?? '').trim()) {
    case 'inject':
      return '启动注入'
    case 'both':
      return '注入与请求'
    case 'request':
      return '运行请求'
    default:
      return ''
  }
}

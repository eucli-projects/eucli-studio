import { normalizeData } from '../domain/dataNormalizers'
import { VERSION } from '../domain/constants'

export type StoredChatKind = 'role' | 'workspace'

export function normalizeStoredChat(chat: any, kind: StoredChatKind) {
  const fallbackTitle = kind === 'workspace' ? '工作区会话' : '新聊天'
  const id = String(chat?.id || '').trim()
  if (!id) return null
  const data: any = {
    version: VERSION,
    settings: { providers: [{ id: '__lazy__', name: '__lazy__', baseUrl: 'http://', apiKey: '' }] },
    favorites: { folders: [], chatRefsByFolderId: {} },
    roles: [{ id: '__lazy_role__', name: '__lazy__', createdAt: 1, updatedAt: 1, modelCandidates: [], defaultModelCandidateId: '' }],
    chatsByRole: {
      __lazy_role__: {
        activeChatId: id,
        chats: [{ ...chat, title: String(chat?.title || '').trim() || fallbackTitle }],
      },
    },
    workspaces: kind === 'workspace' ? [{ id: '__lazy_workspace__', name: '__lazy__', directories: [], prompt: '', createdAt: 1, updatedAt: 1 }] : [],
    chatsByWorkspace: kind === 'workspace'
      ? { __lazy_workspace__: { activeChatId: id, chats: [{ ...chat, title: String(chat?.title || '').trim() || fallbackTitle }] } }
      : {},
    ui: { activeTargetKind: kind, activeRoleId: '__lazy_role__', activeWorkspaceId: kind === 'workspace' ? '__lazy_workspace__' : '' },
  }
  const normalized = normalizeData(data) as any
  if (kind === 'workspace') return normalized.chatsByWorkspace.__lazy_workspace__.chats[0] || null
  return normalized.chatsByRole.__lazy_role__.chats[0] || null
}

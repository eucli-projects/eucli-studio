import * as React from 'react'
import { parseWorkspaceRoleTargetId } from '../../domain/workspaceRoleTarget'
import { useEvent } from './useEvent'


type TargetKind = 'role' | 'workspace'

export function useChatSessionPickers(deps: {
  controller: any
  data: any
  loading: boolean
  page: 'chat' | 'settings'
  setPage: React.Dispatch<React.SetStateAction<'chat' | 'settings'>>
  setSettingsTab: (tab: any) => void
  activeTargetKind: TargetKind
  activeWorkspace: any
  activeRole: any
  activeChatTargetId: any
  setFavoriteChatMenu: React.Dispatch<React.SetStateAction<{ folderId: string; targetKind: TargetKind; targetId: string; roleId: string; chatId: string; title: string; x: number; y: number }>>
  closeFavoriteChatMenu: () => void
  closeFavoriteFolderMenu: () => void
  closeFavoriteDialog: () => void
  closeCreateFavoriteFolder: () => void
  closeRenameFavoriteFolder: () => void
  closeDeleteFavoriteFolderConfirm: () => void
  closeMoveFavoriteFolderContents: () => void
  closeMoveFavoriteFolderDialog: () => void
  closeConfirmClearFavoriteFolder: () => void
  setFavoriteSearchOpen: React.Dispatch<React.SetStateAction<boolean>>
  setFavoriteSearchText: React.Dispatch<React.SetStateAction<string>>
}) {
  const {
    controller,
    loading,
    page,
    setPage,
    setSettingsTab,
    activeTargetKind,
    activeRole,
    setFavoriteChatMenu,
  } = deps

  const [rolePickerEl, setRolePickerEl] = React.useState<HTMLElement | null>(null)
  // 选择器只服务一个目标：角色按钮开角色列表，工作区按钮开工作区列表，
  // 工作区模式下的角色按钮走 workspaceRole（选中写进工作区角色）。
  const [rolePickerView, setRolePickerView] = React.useState<'role' | 'workspace' | 'workspaceRole'>('role')
  const [chatMenu, setChatMenu] = React.useState<{
    targetKind: TargetKind
    targetId: string
    chatId: string
    title: string
    x: number
    y: number
    fromDesk?: boolean
  }>({
    targetKind: 'role',
    targetId: '',
    chatId: '',
    title: '',
    x: 0,
    y: 0,
    fromDesk: false,
  })
  const [confirmDelChat, setConfirmDelChat] = React.useState<{ targetKind: TargetKind; targetId: string; chatId: string }>({
    targetKind: 'role',
    targetId: '',
    chatId: '',
  })
  const [editingChatTitle, setEditingChatTitle] = React.useState<{ targetKind: TargetKind; targetId: string; chatId: string; text: string }>({
    targetKind: 'role',
    targetId: '',
    chatId: '',
    text: '',
  })

  const closeEditingChatTitle = useEvent(() => setEditingChatTitle({ targetKind: 'role', targetId: '', chatId: '', text: '' }))
  const saveEditingChatTitle = useEvent(async () => {
    const { targetKind, targetId, chatId, text } = editingChatTitle
    if (!targetId || !chatId || loading) return
    const nextText = String(text ?? '')
    let ok: any
    if (targetKind === 'workspace') {
      const target = parseWorkspaceRoleTargetId(targetId)
      if (!target.workspaceId || !target.roleId) return
      ok = await Promise.resolve(controller.actions.renameWorkspaceChat?.(target.workspaceId, target.roleId, chatId, nextText))
    } else {
      ok = await Promise.resolve(controller.actions.renameChat?.(targetId, chatId, nextText))
    }
    if (ok === true) closeEditingChatTitle()
  })

  React.useEffect(() => {
    setChatMenu({ targetKind: 'role', targetId: '', chatId: '', title: '', x: 0, y: 0 })
    setFavoriteChatMenu({ folderId: '', targetKind: 'role', targetId: '', roleId: '', chatId: '', title: '', x: 0, y: 0 })
    setConfirmDelChat({ targetKind: 'role', targetId: '', chatId: '' })
    setEditingChatTitle({ targetKind: 'role', targetId: '', chatId: '', text: '' })
  }, [page, activeRole?.id, activeTargetKind, setFavoriteChatMenu, setEditingChatTitle])

  const closeChatMenu = useEvent(() =>
    setChatMenu({ targetKind: 'role', targetId: '', chatId: '', title: '', x: 0, y: 0, fromDesk: false }),
  )
  const onChatContextMenu = useEvent(
    (
      e: React.MouseEvent,
      targetKind: TargetKind,
      targetId: string,
      chatId: string,
      title: string,
      options?: { fromDesk?: boolean },
    ) => {
      const kind: TargetKind = targetKind === 'workspace' ? 'workspace' : 'role'
      const tid = String(targetId || '')
      const cid = String(chatId || '')
      if (!tid || !cid) return
      e.preventDefault()
      e.stopPropagation()
      setChatMenu({
        targetKind: kind,
        targetId: tid,
        chatId: cid,
        title: String(title ?? ''),
        x: e.clientX,
        y: e.clientY,
        fromDesk: options?.fromDesk === true,
      })
    },
  )

  const openRolePicker = useEvent((e: React.MouseEvent<HTMLElement>) => {
    setRolePickerView('role')
    setRolePickerEl(e.currentTarget)
  })
  const openWorkspacePicker = useEvent((e: React.MouseEvent<HTMLElement>) => {
    setRolePickerView('workspace')
    setRolePickerEl(e.currentTarget)
  })
  const openWorkspaceRolePicker = useEvent((e: React.MouseEvent<HTMLElement>) => {
    setRolePickerView('workspaceRole')
    setRolePickerEl(e.currentTarget)
  })
  const closeRolePicker = useEvent(() => {
    setRolePickerEl(null)
    setRolePickerView('role')
  })
  const openPluginSettings = useEvent(
    (tab?: any) => {
      setRolePickerEl(null)
      // 仅当调用方显式指定分类时才改写当前分类；普通打开设置（不传参）要保留上次停留的分类。
      if (tab !== undefined) setSettingsTab(tab)
      setPage('settings')
    })
  const closePluginSettings = useEvent(() => setPage('chat'))

  return {
    rolePickerEl,
    rolePickerView,
    chatMenu,
    closeChatMenu,
    onChatContextMenu,
    confirmDelChat,
    setConfirmDelChat,
    editingChatTitle,
    setEditingChatTitle,
    closeEditingChatTitle,
    saveEditingChatTitle,
    openRolePicker,
    openWorkspacePicker,
    openWorkspaceRolePicker,
    closeRolePicker,
    openPluginSettings,
    closePluginSettings,
  }
}

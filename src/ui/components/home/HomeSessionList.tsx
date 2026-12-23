import * as React from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import type { DeskDraft } from '../../../domain/deskDrafts'
import { colorMixVar } from '../../colorThemeStyles'
import { useLazyListWindow } from '../../hooks/useLazyListWindow'
import { chatHistoryMatchesSearch } from '../../utils/text'
import { ChatSessionRunIndicator, type ChatSessionRunIndicatorKind } from '../ChatSessionRunIndicator'
import { CustomScrollArea } from '../CustomScrollArea'
import { EntityAvatar } from '../avatar/EntityAvatar'

const SESSION_PAGE_SIZE = 30
const SESSION_BOTTOM_THRESHOLD_RATIO = 0.25

export function HomeSessionList(props: {
  sessions: readonly any[]
  drafts: readonly DeskDraft[]
  targetKind: 'role' | 'workspace'
  /** 角色会话传 roleId；工作区会话传 workspaceId::roleId。 */
  targetId: string
  workspaceId: string
  roleId: string
  roleAvatarImage: string
  activeChatId: string
  searchText: string
  fmtTime: (value: number) => string
  chatSessionRunIndicatorKind: (
    targetKind: 'role' | 'workspace',
    targetId: string,
    chat: any,
    selected: boolean,
  ) => ChatSessionRunIndicatorKind | ''
  onOpenSession: (chatId: string) => void
  onAddSessionToDeskOnly: (chatId: string) => void
  onOpenDraft: (draft: DeskDraft) => void
  onCreateSession: () => void
  onChatContextMenu: (
    event: React.MouseEvent,
    targetKind: 'role' | 'workspace',
    targetId: string,
    chatId: string,
    title: string,
  ) => void
}) {
  const {
    sessions,
    drafts,
    targetKind,
    targetId,
    roleAvatarImage,
    activeChatId,
    searchText,
    fmtTime,
    chatSessionRunIndicatorKind,
    onOpenSession,
    onAddSessionToDeskOnly,
    onOpenDraft,
    onCreateSession,
    onChatContextMenu,
  } = props

  const fallbackTitle = targetKind === 'workspace' ? '工作区会话' : '新聊天'
  const query = String(searchText || '').trim()

  const { visibleDrafts, visibleSessions } = React.useMemo(() => {
    const nextDrafts = query
      ? drafts.filter((draft) =>
          chatHistoryMatchesSearch({ title: draft.title, lastMessagePreview: '' }, fallbackTitle, query),
        )
      : drafts
    const nextSessions = query
      ? sessions.filter((chat: any) => chatHistoryMatchesSearch(chat, fallbackTitle, query))
      : sessions
    return { visibleDrafts: nextDrafts, visibleSessions: nextSessions }
  }, [drafts, sessions, fallbackTitle, query])

  const { scrollRef, onScrollPositionChange, visibleCount } = useLazyListWindow({
    resetKey: [targetKind, targetId, query].join(':'),
    total: visibleSessions.length,
    pageSize: SESSION_PAGE_SIZE,
    bottomThresholdRatio: SESSION_BOTTOM_THRESHOLD_RATIO,
  })

  const pageSessions = visibleSessions.slice(0, visibleCount)

  if (!visibleDrafts.length && !visibleSessions.length) {
    return (
      <Box sx={{ py: 5, px: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {query ? '没有匹配的聊天记录。' : '还没有聊天记录。'}
        </Typography>
        {!query ? (
          <Button
            size="small"
            variant="contained"
            disableElevation
            startIcon={<AddRoundedIcon fontSize="small" />}
            sx={{ mt: 1.5, borderRadius: 2 }}
            onClick={onCreateSession}
          >
            新建会话
          </Button>
        ) : null}
      </Box>
    )
  }

  return (
    <CustomScrollArea
      ref={scrollRef}
      axis="y"
      onScrollPositionChange={onScrollPositionChange}
      hostSx={{ flex: 1, minHeight: 0 }}
      scrollSx={{ height: '100%', pr: 0.5, pb: 3 }}
    >
      <Stack spacing={0.75}>
        {visibleDrafts.map((draft) => {
          const selected = !!activeChatId && activeChatId === draft.pendingChatId
          return (
            <Box
              key={draft.pendingChatId}
              role="button"
              tabIndex={0}
              data-home-draft-row={draft.pendingChatId}
              aria-label={`${draft.title}（未发送）`}
              onClick={() => onOpenDraft(draft)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onOpenDraft(draft)
              }}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                px: 1.5,
                py: 1.1,
                borderRadius: 2,
                cursor: 'pointer',
                userSelect: 'none',
                outline: 'none',
                opacity: selected ? 0.92 : 0.7,
                bgcolor: selected ? colorMixVar('--studio-primary', 14) : colorMixVar('--studio-paper', 72),
                transition: 'background-color 120ms ease',
                '&:hover': { bgcolor: colorMixVar('--studio-primary', selected ? 18 : 10) },
              }}
            >
              <EntityAvatar kind="role" image={roleAvatarImage} size={34} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 800, color: 'text.primary' }}>
                  {draft.title}（未发送）
                </Typography>
                <Typography noWrap variant="caption" color="text.secondary">
                  临时草稿 · 点击继续编辑
                </Typography>
              </Box>
              <Typography variant="caption" color="text.disabled" sx={{ flexShrink: 0 }}>
                {fmtTime(Number(draft.addedAt || 0))}
              </Typography>
            </Box>
          )
        })}

        {pageSessions.map((chat: any) => {
          const chatId = String(chat?.id || '')
          const title = String(chat?.title || '').trim() || fallbackTitle
          const selected = !!activeChatId && chatId === activeChatId
          const rawPreview = String(chat?.lastMessagePreview || '').replace(/\s+/g, ' ').trim()
          const snippet = rawPreview.length > 80 ? `${rawPreview.slice(0, 80)}…` : rawPreview
          const time = fmtTime(Number(chat?.updatedAt || chat?.createdAt || 0))
          const indicatorKind = chatSessionRunIndicatorKind(targetKind, targetId, chat, selected)

          return (
            <Box
              key={chatId}
              role="button"
              tabIndex={0}
              data-home-session-row={chatId}
              aria-label={title}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey) {
                  event.preventDefault()
                  onAddSessionToDeskOnly(chatId)
                  return
                }
                onOpenSession(chatId)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onOpenSession(chatId)
              }}
              onContextMenu={(event) => onChatContextMenu(event, targetKind, targetId, chatId, title)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                px: 1.5,
                py: 1.1,
                borderRadius: 2,
                cursor: 'pointer',
                userSelect: 'none',
                outline: 'none',
                bgcolor: selected ? colorMixVar('--studio-primary', 14) : colorMixVar('--studio-paper', 72),
                transition: 'background-color 120ms ease',
                '&:hover': { bgcolor: colorMixVar('--studio-primary', selected ? 18 : 10) },
                '&:focus-visible': { boxShadow: '0 10px 24px rgba(15,23,42,.14)' },
              }}
            >
              <EntityAvatar kind="role" image={roleAvatarImage} size={34} />
              <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 800, color: 'text.primary', flex: 1, minWidth: 0 }}>
                    {title}
                  </Typography>
                  {indicatorKind ? <ChatSessionRunIndicator kind={indicatorKind} /> : null}
                </Stack>
                <Typography noWrap variant="caption" color="text.secondary">
                  {snippet || '（空）'}
                </Typography>
              </Box>
              <Typography variant="caption" color="text.disabled" sx={{ flexShrink: 0, ml: 1 }}>
                {time}
              </Typography>
            </Box>
          )
        })}
      </Stack>
    </CustomScrollArea>
  )
}

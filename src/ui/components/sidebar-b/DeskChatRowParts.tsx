import * as React from 'react'
import { Box, IconButton, Typography } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import { colorMixVar } from '../../colorThemeStyles'
import {
  DESK_GROUP_DEFAULT_COLOR,
  type DeskEntry,
  type DeskGroup,
  type DeskTargetKind,
} from '../../../domain/desks'
import type { DeskDraftEntry } from '../../../domain/deskDrafts'
import type { UnifiedDeskLeafView } from '../../../domain/deskUnified'
import { formatContextTokens } from '../../../domain/messageMetaLine'
import { sessionSourceLabel } from '../../../domain/sessionSourceLabel'
import type { DeskNoticeDotKind } from '../../deskNotice'

export const ROW_HEIGHT = 48
export const ICON_SIZE = 27
export const ROW_RADIUS = 1
export const ICON_RADIUS = 1

const NOTICE_DOT: Record<DeskNoticeDotKind, { color: string; palette: 'success' | 'warning' | 'error'; label: string }> = {
  waiting_confirmation: { color: 'warning.main', palette: 'warning', label: '有工具请求等待确认，点一下去处理' },
  error: { color: 'error.main', palette: 'error', label: '会话异常中断，点一下标记已读' },
  completed: { color: 'success.main', palette: 'success', label: '会话已完成，点一下标记已读' },
}

const TARGET_ICON: Record<DeskTargetKind, React.ElementType> = {
  role: PersonOutlinedIcon,
  workspace: FolderOutlinedIcon,
}

/** 组色与纸面混合：深浅主题各自成立，不写死亮度。 */
export function deskGroupTint(color: string, percent = 22): string {
  const base = String(color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return `color-mix(in srgb, ${base} ${percent}%, var(--studio-paper))`
}

function DeskEntryIcon(props: { kind: DeskTargetKind; image: string; active: boolean }) {
  const hasImage = !!String(props.image || '')
  const Icon = TARGET_ICON[props.kind]
  return (
    <Box
      sx={{
        width: ICON_SIZE,
        height: ICON_SIZE,
        flex: '0 0 auto',
        borderRadius: ICON_RADIUS,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: hasImage ? 'transparent' : colorMixVar('--studio-primary', props.active ? 18 : 12),
        color: 'primary.main',
      }}
    >
      {hasImage ? (
        <Box
          component="img"
          src={props.image}
          alt=""
          sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <Icon sx={{ fontSize: Math.round(ICON_SIZE * 0.62) }} />
      )}
    </Box>
  )
}

/** 行的图标：工作区来源在开关打开时悬停换成角色图标。正式条目与临时条目共用这一份判断。 */
function deskRowIcon(
  source: { targetKind: DeskTargetKind; avatarImage: string; roleAvatarImage: string },
  hoverShowsRoleIcon: boolean,
  hovered: boolean,
): { iconKind: DeskTargetKind; iconImage: string } {
  const swapToRole = hoverShowsRoleIcon && source.targetKind === 'workspace' && hovered
  return {
    iconKind: swapToRole ? 'role' : source.targetKind,
    iconImage: swapToRole ? source.roleAvatarImage : source.avatarImage,
  }
}

// 通知点本身可点：绿 / 红是未读，点了标记已读；黄是有人要你确认，点了直接进会话。
function DeskNoticeDot(props: { kind: DeskNoticeDotKind; onActivate: () => void }) {
  const meta = NOTICE_DOT[props.kind]
  return (
    <IconButton
      size="small"
      title={meta.label}
      aria-label={meta.label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        props.onActivate()
      }}
      sx={{ p: 0.5, minWidth: 0, color: 'inherit', '&:hover': { bgcolor: 'transparent' } }}
    >
      <Box
        component="span"
        sx={{
          display: 'block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: meta.color,
          boxShadow: (theme) => `0 0 0 3px ${theme.palette[meta.palette].main}1f`,
        }}
      />
    </IconButton>
  )
}

/** 行的文字块：名称 / 来源 / 第三行附加信息。正式条目与临时条目共用这份排版。 */
function DeskChatText(props: {
  title: string
  sourceLabel: string
  active: boolean
  children?: React.ReactNode
}) {
  const { title, sourceLabel, active } = props
  return (
    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '1px' }}>
      <Typography
        noWrap
        sx={{
          fontSize: 12,
          lineHeight: '14px',
          fontWeight: active ? 900 : 600,
          color: active ? 'text.primary' : 'text.secondary',
        }}
      >
        {title}
      </Typography>
      {sourceLabel ? (
        <Typography
          noWrap
          sx={{
            fontSize: 10,
            lineHeight: '12px',
            fontWeight: 600,
            color: active ? 'text.secondary' : 'text.disabled',
          }}
        >
          {sourceLabel}
        </Typography>
      ) : null}
      {props.children}
    </Box>
  )
}

/** 正式会话行的内容。可拖行和浮层里的那一份共用它，保证两边长得一模一样。 */
export function DeskChatBody(props: {
  entry: DeskEntry
  active: boolean
  running: boolean
  noticeDot: DeskNoticeDotKind | ''
  hoverShowsRoleIcon: boolean
  hovered?: boolean
  onDismissNotice: () => void
  onOpen: () => void
  onRemove: () => void
  compact?: boolean
}) {
  const { entry, active, running, noticeDot, hoverShowsRoleIcon, hovered = false } = props

  const sourceLabel = sessionSourceLabel(entry)
  const contextUsageText = formatContextTokens(entry.contextTokens)
  const { iconKind, iconImage } = deskRowIcon(entry, hoverShowsRoleIcon, hovered)

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
      <DeskEntryIcon kind={iconKind} image={iconImage} active={active} />

      <DeskChatText title={entry.title} sourceLabel={sourceLabel} active={active}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, overflow: 'hidden' }}>
          <Typography
            noWrap
            sx={{
              flex: '0 1 auto',
              minWidth: 0,
              fontSize: 10,
              lineHeight: '12px',
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              color: active ? 'text.secondary' : 'text.disabled',
            }}
          >
            {contextUsageText}
          </Typography>
          {running ? (
            <Box
              sx={{
                flex: '0 0 auto',
                height: 11,
                px: '4px',
                borderRadius: '3px',
                bgcolor: colorMixVar('--studio-primary', 14),
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Typography
                noWrap
                sx={{ fontSize: 9, lineHeight: '11px', fontWeight: 800, letterSpacing: '.2px', color: 'primary.main' }}
              >
                running...
              </Typography>
            </Box>
          ) : null}
        </Box>
      </DeskChatText>

      {noticeDot ? (
        <DeskNoticeDot
          kind={noticeDot}
          onActivate={() => {
            if (noticeDot === 'waiting_confirmation') props.onOpen()
            else props.onDismissNotice()
          }}
        />
      ) : null}

      {props.compact ? null : (
        <IconButton
          size="small"
          aria-label={`从工作桌面移除 ${entry.title}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            props.onRemove()
          }}
          sx={{ color: 'text.disabled', '&:hover': { bgcolor: 'transparent', color: 'text.primary' } }}
        >
          <CloseRoundedIcon sx={{ fontSize: 16 }} />
        </IconButton>
      )}
    </Box>
  )
}

/** 未发送临时会话行的内容（可拖行和浮层共用）。 */
export function DeskDraftBody(props: {
  draft: DeskDraftEntry
  active: boolean
  hoverShowsRoleIcon: boolean
  hovered?: boolean
  onRemove: () => void
  compact?: boolean
}) {
  const { draft, active, hoverShowsRoleIcon, hovered = false } = props
  const { iconKind, iconImage } = deskRowIcon(draft, hoverShowsRoleIcon, hovered)
  const sourceLabel = sessionSourceLabel(draft)
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
      <DeskEntryIcon kind={iconKind} image={iconImage} active={active} />
      <DeskChatText title={draft.title} sourceLabel={sourceLabel} active={active} />
      {props.compact ? null : (
        <IconButton
          size="small"
          aria-label={`从工作桌面移除 ${draft.title}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            props.onRemove()
          }}
          sx={{ color: 'text.disabled', '&:hover': { bgcolor: 'transparent', color: 'text.primary' } }}
        >
          <CloseRoundedIcon sx={{ fontSize: 16 }} />
        </IconButton>
      )}
    </Box>
  )
}

export function DeskGroupChildren(props: {
  group: DeskGroup
  empty?: boolean
  setBodyRef?: (node: HTMLElement | null) => void
  children?: React.ReactNode
}) {
  const color = String(props.group.color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return (
    <Box
      ref={props.setBodyRef}
      sx={{
        position: 'relative',
        pl: '4px',
        pt: props.empty ? 0 : '2px',
        pb: props.empty ? 0 : '2px',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.25,
        minHeight: props.empty ? ROW_HEIGHT : undefined,
        '&::before': {
          content: '""',
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: props.empty ? 'auto' : '9px',
          height: props.empty ? '100%' : undefined,
          width: '2px',
          borderRadius: '2px',
          bgcolor: color,
          opacity: 0.55,
          zIndex: 2,
          pointerEvents: 'none',
        },
      }}
    >
      {props.empty ? (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            px: 0.75,
            fontSize: 11,
            color: 'text.disabled',
            userSelect: 'none',
          }}
        >
          拖会话到这里
        </Box>
      ) : (
        props.children
      )}
    </Box>
  )
}

export function ChatOverlay(props: { entry: DeskEntry; running: boolean }) {
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'var(--studio-paper)',
        borderRadius: ROW_RADIUS,
        boxShadow: '0 18px 34px -14px rgba(15,23,42,.34), 0 4px 10px rgba(15,23,42,.1)',
        px: 0.75,
        py: 0.5,
        minHeight: ROW_HEIGHT,
        display: 'flex',
        alignItems: 'center',
      }}
    >
      <DeskChatBody
        entry={props.entry}
        active={false}
        running={props.running}
        noticeDot={''}
        hoverShowsRoleIcon={false}
        onDismissNotice={() => {}}
        onOpen={() => {}}
        onRemove={() => {}}
        compact
      />
    </Box>
  )
}

export function DraftOverlay(props: { draft: DeskDraftEntry }) {
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'var(--studio-paper)',
        borderRadius: ROW_RADIUS,
        boxShadow: '0 18px 34px -14px rgba(15,23,42,.34), 0 4px 10px rgba(15,23,42,.1)',
        px: 0.75,
        py: 0.5,
        minHeight: ROW_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        opacity: 0.75,
      }}
    >
      <DeskDraftBody draft={props.draft} active={false} hoverShowsRoleIcon={false} onRemove={() => {}} compact />
    </Box>
  )
}

export function GroupOverlay(props: { group: DeskGroup; items: UnifiedDeskLeafView[]; color: string }) {
  const color = String(props.color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'var(--studio-paper)',
        borderRadius: ROW_RADIUS,
        boxShadow: '0 18px 34px -14px rgba(15,23,42,.34), 0 4px 10px rgba(15,23,42,.1)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: 29,
          borderRadius: ROW_RADIUS,
          bgcolor: deskGroupTint(color),
        }}
      >
        <ChevronRightRoundedIcon
          sx={{
            fontSize: 16,
            flex: '0 0 auto',
            color: 'text.secondary',
            transform: props.group.collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
          }}
        />
        <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '16px', fontWeight: 900 }}>
          {props.group.name}
        </Typography>
        {props.items.length ? (
          <Box
            component="span"
            sx={{
              fontSize: 10,
              lineHeight: '14px',
              fontWeight: 800,
              bgcolor: `color-mix(in srgb, var(--studio-paper) 78%, ${color} 22%)`,
              px: '5px',
              borderRadius: '5px',
            }}
          >
            {props.items.length}
          </Box>
        ) : null}
      </Box>

      {props.group.collapsed ? null : (
        <DeskGroupChildren group={props.group}>
          {props.items.map((item) => (
            <Box
              key={item.rowId}
              sx={{
                display: 'flex',
                alignItems: 'center',
                px: 0.75,
                py: 0.5,
                minHeight: ROW_HEIGHT,
                opacity: item.kind === 'draft' ? 0.65 : 1,
              }}
            >
              {item.kind === 'draft' ? (
                <DeskDraftBody
                  draft={item.draft}
                  active={false}
                  hoverShowsRoleIcon={false}
                  onRemove={() => {}}
                  compact
                />
              ) : (
                <DeskChatBody
                  entry={item.entry}
                  active={false}
                  running={false}
                  noticeDot={''}
                  hoverShowsRoleIcon={false}
                  onDismissNotice={() => {}}
                  onOpen={() => {}}
                  onRemove={() => {}}
                  compact
                />
              )}
            </Box>
          ))}
        </DeskGroupChildren>
      )}
    </Box>
  )
}

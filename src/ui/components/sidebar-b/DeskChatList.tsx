import * as React from 'react'
import { createPortal } from 'react-dom'
import { Box, IconButton, Tooltip, Typography } from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { colorMixVar } from '../../colorThemeStyles'
import {
  DESK_GROUP_DEFAULT_COLOR,
  deskChatRowId,
  type DeskEntry,
  type DeskGroup,
  type DeskTargetKind,
  type SessionDesks,
} from '../../../domain/desks'
import type { DeskDraft, DeskDraftEntry } from '../../../domain/deskDrafts'
import {
  parseUnifiedDeskRowId,
  type UnifiedDeskLeafView,
  type UnifiedDeskRowView,
} from '../../../domain/deskUnified'
import { formatContextTokens } from '../../../domain/messageMetaLine'
import { sessionSourceLabel } from '../../../domain/sessionSourceLabel'
import type { DeskNoticeDotKind } from '../../deskNotice'
import { useSortableClickGuard } from '../useSortableClickGuard'

// 工作桌面的会话列表（统一视图：正式会话、未发送临时会话、分组同处一棵拖拽树）。
//
// 行高、圆角、图标槽、间距与悬停底色沿用侧边栏同一套节奏。
// 拖拽走 dnd-kit 原生能力，规则只有一条：
//   手上的东西在浮层里，永远跟指针；数据只在松手时改一次。
//   —— 拖动中改数据会让 React 把那一行卸载重建，dnd-kit 的锚点一没就 cancel 整场拖拽。
const ROW_HEIGHT = 48
const ICON_SIZE = 27
const ROW_RADIUS = 1
const ICON_RADIUS = 1

const NOTICE_DOT: Record<DeskNoticeDotKind, { color: string; palette: 'success' | 'warning' | 'error'; label: string }> = {
  waiting_confirmation: { color: 'warning.main', palette: 'warning', label: '有工具请求等待确认，点一下去处理' },
  error: { color: 'error.main', palette: 'error', label: '会话异常中断，点一下标记已读' },
  completed: { color: 'success.main', palette: 'success', label: '会话已完成，点一下标记已读' },
}

const LIST_SX = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  '&::-webkit-scrollbar': { width: 0, height: 0 },
  px: 0.5,
  py: 0.75,
  display: 'flex',
  flexDirection: 'column',
  gap: 0.25,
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
function DeskChatBody(props: {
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
function DeskDraftBody(props: {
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

type ChatRowProps = {
  rowId: string
  entry: DeskEntry
  containerId: string
  active: boolean
  running: boolean
  noticeDot: DeskNoticeDotKind | ''
  hoverShowsRoleIcon: boolean
  shouldIgnoreClick: () => boolean
  onOpen: () => void
  onRemove: () => void
  onDismissNotice: () => void
  onContextMenu: (event: React.MouseEvent) => void
}

/** 一条可拖的正式会话行。 */
function SortableChatRow(props: ChatRowProps) {
  const { rowId, entry, containerId, active } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
    data: { container: containerId },
  })
  const style = { transform: CSS.Translate.toString(transform), transition }
  const [hovered, setHovered] = React.useState(false)

  return (
    <Tooltip title={sessionSourceLabel(entry)} placement="left">
      <Box
        ref={setNodeRef}
        data-desk-row={rowId}
        style={style}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-label={entry.title}
        aria-current={active ? 'true' : undefined}
        onContextMenu={props.onContextMenu}
        onClick={() => {
          if (props.shouldIgnoreClick()) return
          props.onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          props.onOpen()
        }}
        {...attributes}
        {...listeners}
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: ROW_HEIGHT,
          boxSizing: 'border-box',
          borderRadius: ROW_RADIUS,
          userSelect: 'none',
          outline: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          opacity: isDragging ? 0 : 1,
          bgcolor: active ? colorMixVar('--studio-primary', 10) : 'transparent',
          '&:hover': { bgcolor: colorMixVar('--studio-primary', active ? 14 : 6) },
          '&:focus-visible': { boxShadow: '0 10px 24px rgba(15,23,42,.14)' },
        }}
      >
        <DeskChatBody
          entry={entry}
          active={active}
          running={props.running}
          noticeDot={props.noticeDot}
          hoverShowsRoleIcon={props.hoverShowsRoleIcon}
          hovered={hovered}
          onDismissNotice={props.onDismissNotice}
          onOpen={props.onOpen}
          onRemove={props.onRemove}
        />
      </Box>
    </Tooltip>
  )
}

/** 一条可点击、可自由拖拽的未发送临时会话行（保持淡色视觉区分，可随时点回也可拖到任意位置或分组）。 */
function SortableDraftRow(props: {
  rowId: string
  draft: DeskDraftEntry
  containerId: string
  active: boolean
  hoverShowsRoleIcon: boolean
  shouldIgnoreClick: () => boolean
  onOpen: () => void
  onRemove: () => void
}) {
  const { rowId, draft, containerId, active } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
    data: { container: containerId },
  })
  const style = { transform: CSS.Translate.toString(transform), transition }
  const [hovered, setHovered] = React.useState(false)
  const sourceLabel = sessionSourceLabel(draft)

  return (
    <Tooltip title={sourceLabel ? `${sourceLabel} · 尚未发送` : '尚未发送，发送后转为正式条目'} placement="left">
      <Box
        ref={setNodeRef}
        data-desk-row={rowId}
        data-desk-draft="1"
        style={style}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-label={draft.title}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          if (props.shouldIgnoreClick()) return
          props.onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          props.onOpen()
        }}
        {...attributes}
        {...listeners}
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: ROW_HEIGHT,
          boxSizing: 'border-box',
          borderRadius: ROW_RADIUS,
          userSelect: 'none',
          outline: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          opacity: isDragging ? 0 : active ? 0.85 : 0.6,
          bgcolor: active ? colorMixVar('--studio-primary', 10) : 'transparent',
          '&:hover': { bgcolor: colorMixVar('--studio-primary', active ? 14 : 6) },
          '&:focus-visible': { boxShadow: '0 10px 24px rgba(15,23,42,.14)' },
        }}
      >
        <DeskDraftBody
          draft={draft}
          active={active}
          hoverShowsRoleIcon={props.hoverShowsRoleIcon}
          hovered={hovered}
          onRemove={props.onRemove}
        />
      </Box>
    </Tooltip>
  )
}

function DeskGroupChildren(props: {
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

type GroupRowProps = {
  rowId: string
  group: DeskGroup
  items: UnifiedDeskLeafView[]
  activeChatId: string
  runningChatIds: ReadonlySet<string>
  noticeDotByKey: Readonly<Record<string, DeskNoticeDotKind>>
  hoverShowsRoleIcon: boolean
  shouldIgnoreClick: () => boolean
  onToggleCollapsed: (groupId: string) => void
  onGroupContextMenu: (event: React.MouseEvent, group: DeskGroup) => void
  onOpen: (entry: DeskEntry) => void
  onRemove: (entry: DeskEntry) => void
  onDismissNotice: (entry: DeskEntry) => void
  onEntryContextMenu: (event: React.MouseEvent, entry: DeskEntry) => void
  onOpenDraft: (draft: DeskDraft) => void
  onRemoveDraft: (draft: DeskDraft) => void
}

/** 一个可拖的分组：展开时整块一起走，组内可混排正式条目与未发送临时条目。 */
function SortableGroupRow(props: GroupRowProps) {
  const { rowId, group, items } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
    data: { container: 'root' },
  })
  const { setNodeRef: setHeaderRef } = useDroppable({
    id: `desk-group-header:${group.id}`,
    disabled: group.collapsed,
    data: { role: 'desk-group-header', groupId: group.id },
  })
  const { setNodeRef: setBodyRef } = useDroppable({
    id: `desk-group-body:${group.id}`,
    disabled: group.collapsed,
    data: { role: 'desk-group-body', groupId: group.id },
  })

  const style = { transform: CSS.Translate.toString(transform), transition }
  const color = String(group.color || '').trim() || DESK_GROUP_DEFAULT_COLOR

  return (
    <Box
      ref={setNodeRef}
      data-desk-group={rowId}
      style={style}
      sx={{ display: 'flex', flexDirection: 'column', opacity: isDragging ? 0 : 1 }}
    >
      <Box
        ref={setHeaderRef}
        data-desk-group-header={rowId}
        aria-label={group.name}
        aria-expanded={!group.collapsed}
        onClick={() => {
          if (isDragging) return
          props.onToggleCollapsed(group.id)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          props.onGroupContextMenu(event, group)
        }}
        {...attributes}
        {...listeners}
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: 29,
          boxSizing: 'border-box',
          borderRadius: ROW_RADIUS,
          userSelect: 'none',
          outline: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          bgcolor: deskGroupTint(color),
          '&:hover': { filter: 'brightness(0.985)' },
          '&:focus-visible': { boxShadow: '0 10px 24px rgba(15,23,42,.14)' },
        }}
      >
        <ChevronRightRoundedIcon
          sx={{
            fontSize: 16,
            flex: '0 0 auto',
            color: 'text.secondary',
            transform: group.collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
            transition: 'transform 120ms ease',
          }}
        />
        <Typography
          noWrap
          sx={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '16px', fontWeight: 900, color: 'text.primary' }}
        >
          {group.name}
        </Typography>
        {items.length ? (
          <Box
            component="span"
            sx={{
              flex: '0 0 auto',
              fontSize: 10,
              lineHeight: '14px',
              fontWeight: 800,
              color: colorMixVar('--studio-primary', 0),
              bgcolor: `color-mix(in srgb, var(--studio-paper) 78%, ${color} 22%)`,
              px: '5px',
              borderRadius: '5px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {items.length}
          </Box>
        ) : null}
      </Box>

      {group.collapsed ? null : (
        <SortableContext items={items.map((item) => item.rowId)} strategy={verticalListSortingStrategy}>
          <DeskGroupChildren group={group} empty={!items.length} setBodyRef={setBodyRef}>
            {items.map((item) =>
              item.kind === 'draft' ? (
                <SortableDraftRow
                  key={item.rowId}
                  rowId={item.rowId}
                  draft={item.draft}
                  containerId={`grp:${group.id}`}
                  active={!!props.activeChatId && item.draft.pendingChatId === props.activeChatId}
                  hoverShowsRoleIcon={props.hoverShowsRoleIcon}
                  shouldIgnoreClick={props.shouldIgnoreClick}
                  onOpen={() => props.onOpenDraft(item.draft)}
                  onRemove={() => props.onRemoveDraft(item.draft)}
                />
              ) : (
                <SortableChatRow
                  key={item.rowId}
                  rowId={item.rowId}
                  entry={item.entry}
                  containerId={`grp:${group.id}`}
                  active={!!props.activeChatId && item.entry.chatId === props.activeChatId}
                  running={props.runningChatIds.has(item.entry.chatId)}
                  noticeDot={props.noticeDotByKey[item.entry.key] || ''}
                  hoverShowsRoleIcon={props.hoverShowsRoleIcon}
                  shouldIgnoreClick={props.shouldIgnoreClick}
                  onOpen={() => props.onOpen(item.entry)}
                  onRemove={() => props.onRemove(item.entry)}
                  onDismissNotice={() => props.onDismissNotice(item.entry)}
                  onContextMenu={(event) => props.onEntryContextMenu(event, item.entry)}
                />
              ),
            )}
          </DeskGroupChildren>
        </SortableContext>
      )}
    </Box>
  )
}

export function DeskChatList(props: {
  /** 统一顶层单元序列，含正式会话、未发送临时会话、以及分组及其成员。 */
  rows: UnifiedDeskRowView[]
  desks?: SessionDesks | undefined
  activeChatId: string
  runningChatIds: ReadonlySet<string>
  noticeDotByKey: Readonly<Record<string, DeskNoticeDotKind>>
  hoverShowsRoleIcon: boolean
  onOpen: (entry: DeskEntry) => void
  onRemove: (entry: DeskEntry) => void
  onDismissNotice: (entry: DeskEntry) => void
  onContextMenu: (event: React.MouseEvent, entry: DeskEntry) => void
  onOpenDraft: (draft: DeskDraft) => void
  onRemoveDraft: (draft: DeskDraft) => void
  onMove: (activeUnitId: string, overUnitId: string) => void
  onMoveToGroupEnd: (activeUnitId: string, groupId: string) => void
  onToggleCollapsed: (groupId: string) => void
  onGroupContextMenu: (event: React.MouseEvent, group: DeskGroup) => void
}) {
  const {
    rows,
    activeChatId,
    runningChatIds,
    noticeDotByKey,
    hoverShowsRoleIcon,
    onOpen,
    onRemove,
    onDismissNotice,
    onContextMenu,
    onOpenDraft,
    onRemoveDraft,
    onMove,
    onMoveToGroupEnd,
    onToggleCollapsed,
    onGroupContextMenu,
  } = props

  const clickGuard = useSortableClickGuard()
  const [activeUnitId, setActiveUnitId] = React.useState<string | null>(null)
  const lastOverRef = React.useRef<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const rootUnitIds = React.useMemo(() => rows.map((row) => row.rowId), [rows])

  const layout = React.useMemo(() => {
    const expandedShells = new Set<string>()
    const memberIds = new Set<string>()
    for (const row of rows) {
      if (row.kind !== 'group') continue
      if (!row.group.collapsed) expandedShells.add(row.rowId)
      for (const item of row.items) memberIds.add(item.rowId)
    }
    return { expandedShells, memberIds }
  }, [rows])

  const collisionDetection = React.useCallback<CollisionDetection>(
    (args) => {
      const { active, droppableContainers, droppableRects, pointerCoordinates } = args
      const activeId = String(active.id)
      const activeKind = parseUnifiedDeskRowId(activeId)?.kind

      const candidates = droppableContainers.filter((container) => {
        const id = String(container.id)
        if (id === activeId) return false
        if (activeKind === 'group') return !layout.memberIds.has(id)
        if (layout.expandedShells.has(id)) return false
        return true
      })

      const hitOf = (container: (typeof candidates)[number]) => [
        { id: container.id, data: { droppableContainer: container, value: 1 } },
      ]
      if (!pointerCoordinates) return closestCenter({ ...args, droppableContainers: candidates })

      let inside: (typeof candidates)[number] | null = null
      let insideArea = Infinity
      for (const container of candidates) {
        const rect = droppableRects.get(container.id)
        if (!rect) continue
        if (pointerCoordinates.x < rect.left || pointerCoordinates.x > rect.right) continue
        if (pointerCoordinates.y < rect.top || pointerCoordinates.y > rect.bottom) continue
        const area = rect.width * rect.height
        if (area < insideArea) {
          insideArea = area
          inside = container
        }
      }
      if (inside) return hitOf(inside)

      let nearest: (typeof candidates)[number] | null = null
      let nearestDistance = Infinity
      for (const container of candidates) {
        const rect = droppableRects.get(container.id)
        if (!rect) continue
        const dx =
          pointerCoordinates.x < rect.left
            ? rect.left - pointerCoordinates.x
            : pointerCoordinates.x > rect.right
              ? pointerCoordinates.x - rect.right
              : 0
        const dy =
          pointerCoordinates.y < rect.top
            ? rect.top - pointerCoordinates.y
            : pointerCoordinates.y > rect.bottom
              ? pointerCoordinates.y - rect.bottom
              : 0
        const distance = dx * dx + dy * dy
        if (distance < nearestDistance) {
          nearestDistance = distance
          nearest = container
        }
      }
      if (nearest) return hitOf(nearest)

      return closestCenter({ ...args, droppableContainers: candidates })
    },
    [layout],
  )

  const handleDragStart = React.useCallback((event: DragStartEvent) => {
    clickGuard.onDragStart()
    lastOverRef.current = null
    setActiveUnitId(String(event.active.id))
  }, [clickGuard])

  const handleDragOver = React.useCallback((event: DragOverEvent) => {
    const { active, over } = event
    if (!over) return
    const overId = String(over.id)
    if (!overId || overId === String(active.id)) return
    lastOverRef.current = overId
  }, [])

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      clickGuard.onDragStop()
      const { active, over } = event
      const activeId = String(active.id)
      const overId = over ? String(over.id) : lastOverRef.current
      lastOverRef.current = null
      setActiveUnitId(null)
      if (!overId || overId === activeId) return

      const bodyGroupId = parseDeskGroupBodyId(overId)
      if (bodyGroupId) {
        onMoveToGroupEnd(activeId, bodyGroupId)
        return
      }

      const header = parseDeskGroupHeaderId(overId)
      const target = header ? `desk-group:${header}` : overId
      if (target === activeId) return
      onMove(activeId, target)
    },
    [clickGuard, onMove, onMoveToGroupEnd],
  )

  const overlay = React.useMemo(() => {
    if (!activeUnitId) return null
    for (const row of rows) {
      if (row.kind === 'group') {
        if (row.rowId === activeUnitId) {
          return <GroupOverlay group={row.group} items={row.items} color={row.group.color} />
        }
        const child = row.items.find((item) => item.rowId === activeUnitId)
        if (child) {
          return child.kind === 'draft' ? (
            <DraftOverlay draft={child.draft} />
          ) : (
            <ChatOverlay entry={child.entry} running={runningChatIds.has(child.entry.chatId)} />
          )
        }
        continue
      }
      if (row.rowId === activeUnitId) {
        return row.kind === 'draft' ? (
          <DraftOverlay draft={row.draft} />
        ) : (
          <ChatOverlay entry={row.entry} running={runningChatIds.has(row.entry.chatId)} />
        )
      }
    }
    return null
  }, [activeUnitId, rows, runningChatIds])

  if (!rows.length) {
    return (
      <Box sx={LIST_SX}>
        <Typography sx={{ px: 0.75, py: 0.5, fontSize: 12, color: 'text.disabled' }}>桌面上还没有会话</Typography>
      </Box>
    )
  }

  return (
    <Box sx={LIST_SX}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          clickGuard.onDragStop()
          lastOverRef.current = null
          setActiveUnitId(null)
        }}
      >
        <SortableContext items={rootUnitIds} strategy={verticalListSortingStrategy}>
          {rows.map((row) =>
            row.kind === 'group' ? (
              <SortableGroupRow
                key={row.rowId}
                rowId={row.rowId}
                group={row.group}
                items={row.items}
                activeChatId={activeChatId}
                runningChatIds={runningChatIds}
                noticeDotByKey={noticeDotByKey}
                hoverShowsRoleIcon={hoverShowsRoleIcon}
                shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                onToggleCollapsed={onToggleCollapsed}
                onGroupContextMenu={onGroupContextMenu}
                onOpen={onOpen}
                onRemove={onRemove}
                onDismissNotice={onDismissNotice}
                onEntryContextMenu={onContextMenu}
                onOpenDraft={onOpenDraft}
                onRemoveDraft={onRemoveDraft}
              />
            ) : row.kind === 'draft' ? (
              <SortableDraftRow
                key={row.rowId}
                rowId={row.rowId}
                draft={row.draft}
                containerId="root"
                active={!!activeChatId && row.draft.pendingChatId === activeChatId}
                hoverShowsRoleIcon={hoverShowsRoleIcon}
                shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                onOpen={() => onOpenDraft(row.draft)}
                onRemove={() => onRemoveDraft(row.draft)}
              />
            ) : (
              <SortableChatRow
                key={row.rowId}
                rowId={row.rowId}
                entry={row.entry}
                containerId="root"
                active={!!activeChatId && row.entry.chatId === activeChatId}
                running={runningChatIds.has(row.entry.chatId)}
                noticeDot={noticeDotByKey[row.entry.key] || ''}
                hoverShowsRoleIcon={hoverShowsRoleIcon}
                shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                onOpen={() => onOpen(row.entry)}
                onRemove={() => onRemove(row.entry)}
                onDismissNotice={() => onDismissNotice(row.entry)}
                onContextMenu={(event) => onContextMenu(event, row.entry)}
              />
            ),
          )}
        </SortableContext>

        {createPortal(<DragOverlay>{overlay}</DragOverlay>, document.body)}
      </DndContext>
    </Box>
  )
}

function ChatOverlay(props: { entry: DeskEntry; running: boolean }) {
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

function DraftOverlay(props: { draft: DeskDraftEntry }) {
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

function GroupOverlay(props: { group: DeskGroup; items: UnifiedDeskLeafView[]; color: string }) {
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

function parseDeskGroupHeaderId(value: string): string {
  const prefix = 'desk-group-header:'
  return String(value || '').startsWith(prefix) ? String(value).slice(prefix.length) : ''
}

function parseDeskGroupBodyId(value: string): string {
  const prefix = 'desk-group-body:'
  return String(value || '').startsWith(prefix) ? String(value).slice(prefix.length) : ''
}

export { deskChatRowId }

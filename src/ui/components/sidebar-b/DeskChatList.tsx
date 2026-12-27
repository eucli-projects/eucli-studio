import * as React from 'react'
import { createPortal } from 'react-dom'
import { Box, Tooltip, Typography } from '@mui/material'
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
  type DeskBoard,
} from '../../../domain/desks'
import type { DeskDraft, DeskDraftEntry } from '../../../domain/deskDrafts'
import {
  parseUnifiedDeskRowId,
  type UnifiedDeskLeafView,
  type UnifiedDeskRowView,
} from '../../../domain/deskUnified'
import { sessionSourceLabel } from '../../../domain/sessionSourceLabel'
import type { DeskNoticeDotKind } from '../../deskNotice'
import { useSortableClickGuard } from '../useSortableClickGuard'
import {
  ChatOverlay,
  DeskChatBody,
  DeskDraftBody,
  DeskGroupChildren,
  DraftOverlay,
  GroupOverlay,
  ROW_HEIGHT,
  ROW_RADIUS,
  deskGroupTint,
} from './DeskChatRowParts'

// 工作桌面的会话列表（统一视图：正式会话、未发送临时会话、分组同处一棵拖拽树）。
//
// 行高、圆角、图标槽、间距与悬停底色沿用侧边栏同一套节奏。
// 拖拽走 dnd-kit 原生能力，规则只有一条：
//   手上的东西在浮层里，永远跟指针；数据只在松手时改一次。
//   —— 拖动中改数据会让 React 把那一行卸载重建，dnd-kit 的锚点一没就 cancel 整场拖拽。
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
  desks?: DeskBoard | undefined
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

function parseDeskGroupHeaderId(value: string): string {
  const prefix = 'desk-group-header:'
  return String(value || '').startsWith(prefix) ? String(value).slice(prefix.length) : ''
}

function parseDeskGroupBodyId(value: string): string {
  const prefix = 'desk-group-body:'
  return String(value || '').startsWith(prefix) ? String(value).slice(prefix.length) : ''
}

export { deskChatRowId, deskGroupTint }

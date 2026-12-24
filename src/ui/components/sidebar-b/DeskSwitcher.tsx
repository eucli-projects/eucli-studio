import * as React from 'react'
import { Box, Divider, IconButton, Tooltip, Typography } from '@mui/material'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded'
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { DeskSpace } from '../../../domain/deskSpaces'
import { colorMixVar } from '../../colorThemeStyles'
import type { DeskNoticeDotKind } from '../../deskNotice'
import { DependablePopover } from '../DependableOverlay'
import { useSortableClickGuard } from '../useSortableClickGuard'
import {
  DeskSpaceMenu,
  DeskSpaceRenameDialog,
  type DeskSpaceMenuState,
} from './DeskSwitcherMenus'

// 工作桌面顶栏左侧的「桌面切换器」：
//   - 触发按钮：紧凑胶囊（色点 + 当前桌面名 + 下拉箭头 + 可选的后台提醒汇总点）；
//   - 切换浮层：一站式完成切换、拖拽排序、新建、改名、换色与删除；
//   - 全组件零 useEffect / 零定时器，严格符合治理门禁与确定性弹层关闭语义。

const NOTICE_DOT_COLOR: Record<DeskNoticeDotKind, string> = {
  waiting_confirmation: 'warning.main',
  error: 'error.main',
  completed: 'success.main',
}

const NOTICE_DOT_TITLE: Record<DeskNoticeDotKind, string> = {
  waiting_confirmation: '其他桌面有等待确认的工具请求',
  error: '其他桌面有异常中断的会话',
  completed: '其他桌面有已完成的会话',
}

export type DeskSwitcherProps = {
  desks: readonly DeskSpace[]
  activeDeskId: string
  itemCountByDeskId: Readonly<Record<string, number>>
  backgroundTopDot: DeskNoticeDotKind | ''
  dotByDeskId: Readonly<Record<string, DeskNoticeDotKind>>
  onSelectDesk: (deskId: string) => void
  onCreateDesk: () => void
  onRenameDesk: (deskId: string, name: string) => void
  onSetDeskColor: (deskId: string, color: string) => void
  onReorderDesks: (activeDeskId: string, overDeskId: string) => void
  onRequestDeleteDesk: (desk: DeskSpace) => void
}

function DeskColorDot(props: { color: string; size?: number }) {
  const { color, size = 8 } = props
  return (
    <Box
      aria-hidden="true"
      sx={{
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: color || 'primary.main',
      }}
    />
  )
}

function SortableDeskOptionRow(props: {
  desk: DeskSpace
  active: boolean
  itemCount: number
  noticeDot: DeskNoticeDotKind | ''
  shouldIgnoreClick: () => boolean
  onSelect: () => void
  onOpenMenu: (event: React.MouseEvent, desk: DeskSpace) => void
}) {
  const { desk, active, itemCount, noticeDot, shouldIgnoreClick, onSelect, onOpenMenu } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: desk.id })

  return (
    <Box
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-desk-option-id={desk.id}
      role="button"
      tabIndex={0}
      aria-current={active ? 'true' : undefined}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      onClick={() => {
        if (shouldIgnoreClick()) return
        onSelect()
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onOpenMenu(event, desk)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onSelect()
      }}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        px: 0.75,
        height: 34,
        borderRadius: 1,
        cursor: isDragging ? 'grabbing' : 'pointer',
        userSelect: 'none',
        touchAction: 'none',
        opacity: isDragging ? 0.65 : 1,
        bgcolor: active ? colorMixVar('--studio-primary', 11) : 'transparent',
        '&:hover': {
          bgcolor: colorMixVar('--studio-primary', active ? 14 : 6),
          '& .desk-row-more': { opacity: 1 },
        },
      }}
    >
      <DeskColorDot color={desk.color} />

      <Typography
        noWrap
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: 12.5,
          fontWeight: active ? 700 : 500,
          color: active ? 'text.primary' : 'text.secondary',
        }}
      >
        {desk.name}
      </Typography>

      {noticeDot ? (
        <Box
          aria-label={NOTICE_DOT_TITLE[noticeDot]}
          sx={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            flexShrink: 0,
            bgcolor: NOTICE_DOT_COLOR[noticeDot],
          }}
        />
      ) : null}

      <Typography
        sx={{
          fontSize: 11,
          color: 'text.disabled',
          fontVariantNumeric: 'tabular-nums',
          flexShrink: 0,
          minWidth: 12,
          textAlign: 'right',
        }}
      >
        {itemCount}
      </Typography>

      {active ? <CheckRoundedIcon sx={{ fontSize: 14, color: 'primary.main', flexShrink: 0 }} /> : null}

      <IconButton
        className="desk-row-more"
        size="small"
        aria-label={`更多操作 ${desk.name}`}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          onOpenMenu(event, desk)
        }}
        sx={{
          p: 0.25,
          opacity: 0,
          transition: 'opacity 120ms ease',
          '&:focus-visible': { opacity: 1 },
        }}
      >
        <MoreHorizRoundedIcon sx={{ fontSize: 15 }} />
      </IconButton>
    </Box>
  )
}

export function DeskSwitcher(props: DeskSwitcherProps) {
  const {
    desks,
    activeDeskId,
    itemCountByDeskId,
    backgroundTopDot,
    dotByDeskId,
    onSelectDesk,
    onCreateDesk,
    onRenameDesk,
    onSetDeskColor,
    onReorderDesks,
    onRequestDeleteDesk,
  } = props

  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null)
  const [menuState, setMenuState] = React.useState<DeskSpaceMenuState>(null)
  const [renameTarget, setRenameTarget] = React.useState<DeskSpace | null>(null)

  const activeDesk = React.useMemo(
    () => desks.find((desk) => desk.id === activeDeskId) || desks[0] || null,
    [desks, activeDeskId],
  )
  const deskIds = React.useMemo(() => desks.map((desk) => desk.id), [desks])

  const clickGuard = useSortableClickGuard()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      clickGuard.onDragStop()
      const fromId = String(event.active?.id || '')
      const toId = String(event.over?.id || '')
      if (!fromId || !toId || fromId === toId) return
      onReorderDesks(fromId, toId)
    },
    [clickGuard, onReorderDesks],
  )

  const openRowMenu = React.useCallback(
    (event: React.MouseEvent, desk: DeskSpace) => {
      const rect = (event.currentTarget as HTMLElement)?.getBoundingClientRect?.()
      const mouseX = event.type === 'contextmenu' ? event.clientX : rect ? rect.right : event.clientX
      const mouseY = event.type === 'contextmenu' ? event.clientY : rect ? rect.bottom : event.clientY
      setMenuState({ mouseX, mouseY, desk, canDelete: desks.length > 1 })
    },
    [desks.length],
  )

  const popoverOpen = !!anchorEl
  const tooltipText = backgroundTopDot ? NOTICE_DOT_TITLE[backgroundTopDot] : '切换工作桌面'

  return (
    <>
      <Tooltip title={tooltipText}>
        <Box
          component="button"
          type="button"
          aria-label="切换工作桌面"
          aria-haspopup="listbox"
          aria-expanded={popoverOpen}
          onClick={(event) => setAnchorEl(event.currentTarget)}
          sx={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.65,
            minWidth: 0,
            maxWidth: '100%',
            height: 28,
            px: 0.85,
            border: 0,
            borderRadius: 1,
            cursor: 'pointer',
            color: 'text.primary',
            bgcolor: popoverOpen ? colorMixVar('--studio-primary', 12) : 'transparent',
            transition: 'background-color 120ms ease',
            '&:hover': { bgcolor: colorMixVar('--studio-primary', popoverOpen ? 14 : 8) },
            '&:focus-visible': {
              outline: '2px solid',
              outlineColor: 'primary.main',
              outlineOffset: -1,
            },
          }}
        >
          <DeskColorDot color={activeDesk?.color || ''} />
          <Typography
            component="span"
            noWrap
            sx={{
              minWidth: 0,
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.2,
              color: 'text.primary',
            }}
          >
            {activeDesk?.name || '默认桌面'}
          </Typography>
          {backgroundTopDot ? (
            <Box
              data-desk-bg-dot={backgroundTopDot}
              aria-label={NOTICE_DOT_TITLE[backgroundTopDot]}
              sx={{
                width: 6.5,
                height: 6.5,
                borderRadius: '50%',
                flexShrink: 0,
                bgcolor: NOTICE_DOT_COLOR[backgroundTopDot],
              }}
            />
          ) : null}
          <KeyboardArrowDownRoundedIcon
            sx={{
              fontSize: 15,
              color: 'text.secondary',
              flexShrink: 0,
              transform: popoverOpen ? 'rotate(180deg)' : 'none',
              transition: 'transform 140ms ease',
            }}
          />
        </Box>
      </Tooltip>

      <DependablePopover
        open={popoverOpen}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 232, p: 0.5, mt: 0.5 } } }}
      >
        <Box sx={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={clickGuard.onDragStart}
            onDragCancel={clickGuard.onDragStop}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={deskIds} strategy={verticalListSortingStrategy}>
              {desks.map((desk) => (
                <SortableDeskOptionRow
                  key={desk.id}
                  desk={desk}
                  active={desk.id === activeDesk?.id}
                  itemCount={itemCountByDeskId[desk.id] ?? 0}
                  noticeDot={dotByDeskId[desk.id] || ''}
                  shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                  onSelect={() => {
                    onSelectDesk(desk.id)
                    setAnchorEl(null)
                  }}
                  onOpenMenu={openRowMenu}
                />
              ))}
            </SortableContext>
          </DndContext>
        </Box>

        <Divider sx={{ my: 0.5 }} />

        <Box
          component="button"
          type="button"
          data-desk-create="1"
          onClick={() => {
            setAnchorEl(null)
            onCreateDesk()
          }}
          sx={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            height: 32,
            px: 0.75,
            border: 0,
            borderRadius: 1,
            cursor: 'pointer',
            bgcolor: 'transparent',
            color: 'primary.main',
            fontSize: 12.5,
            fontWeight: 600,
            textAlign: 'left',
            '&:hover': { bgcolor: colorMixVar('--studio-primary', 8) },
          }}
        >
          <AddRoundedIcon sx={{ fontSize: 16 }} />
          <span>新建桌面</span>
        </Box>
      </DependablePopover>

      <DeskSpaceMenu
        state={menuState}
        onClose={() => setMenuState(null)}
        onRename={(desk) => {
          setAnchorEl(null)
          setRenameTarget(desk)
        }}
        onSetColor={(deskId, color) => onSetDeskColor(deskId, color)}
        onDelete={(desk) => {
          setAnchorEl(null)
          onRequestDeleteDesk(desk)
        }}
      />

      <DeskSpaceRenameDialog
        desk={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSubmit={onRenameDesk}
      />
    </>
  )
}

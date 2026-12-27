import { normalizeTimeMs, uid } from '../core/utils'
import { MAX_DRAFT_IMAGES } from './constants'
import type { DraftImageItem } from './draftImageUtils'
import {
  composerDraftAddressFor,
  composerDraftKey,
  readComposerDraftByKey,
  setComposerDraftByKey,
  type SessionComposerDraft,
} from './sessionComposerDrafts'
import { looksLikeImageDataUrl } from './textProcessing'
import { workspaceRoleTargetId } from './workspaceRoleTarget'

export type RunInterjectionAction = 'enqueued' | 'removed' | 'cleared' | 'consumed' | 'returned'

export type RunInterjectionAttachmentSummary = {
  kind: string
  name: string
  mime: string
}

export type RunInterjectionItem = {
  id: string
  message: string
  attachments: RunInterjectionAttachmentSummary[]
  createdAt: number
}

export type ReturnedRunInterjectionAttachment = {
  kind: string
  name: string
  mime: string
  dataUrl: string
}

export type ReturnedRunInterjection = {
  id: string
  message: string
  attachments: ReturnedRunInterjectionAttachment[]
  createdAt: number
}

export type RunInterjectionQueueProjection = {
  runId: string
  roleId: string
  workspaceId: string
  sessionId: string
  revision: number
  items: RunInterjectionItem[]
  updatedAt: number
}

export type RunInterjectionQueueUpdatePayload = {
  runId: string
  roleId: string
  workspaceId: string
  sessionId: string
  action: RunInterjectionAction | ''
  revision: number
  items: RunInterjectionItem[]
  returnedItems: ReturnedRunInterjection[]
  reason: string
  updatedAt: number
}

const EMPTY_INTERJECTION_ITEMS: RunInterjectionItem[] = []
const RESTORED_BATCH_LIMIT = 128

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function isObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normalizeRevision(value: unknown): number {
  const num = Number(value || 0)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.floor(num)
}

export function normalizeRunInterjectionAttachmentSummary(raw: unknown): RunInterjectionAttachmentSummary | null {
  if (!isObject(raw)) return null
  const kind = text(raw.kind) || 'image'
  const name = text(raw.name) || '图片'
  const mime = text(raw.mime)
  return { kind, name, mime }
}

export function normalizeRunInterjectionItem(raw: unknown): RunInterjectionItem | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  if (!id) return null
  const attachments = (Array.isArray(raw.attachments) ? raw.attachments : [])
    .map(normalizeRunInterjectionAttachmentSummary)
    .filter((item): item is RunInterjectionAttachmentSummary => item !== null)
  return {
    id,
    message: String(raw.message ?? '').trim(),
    attachments,
    createdAt: normalizeTimeMs(raw.createdAt, 0),
  }
}

export function normalizeReturnedRunInterjection(raw: unknown): ReturnedRunInterjection | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  if (!id) return null
  const attachments: ReturnedRunInterjectionAttachment[] = []
  for (const item of Array.isArray(raw.attachments) ? raw.attachments : []) {
    if (!isObject(item)) continue
    const dataUrl = text(item.dataUrl)
    if (!dataUrl) continue
    attachments.push({
      kind: text(item.kind) || 'image',
      name: text(item.name) || '图片',
      mime: text(item.mime),
      dataUrl,
    })
  }
  return {
    id,
    message: String(raw.message ?? '').trim(),
    attachments,
    createdAt: normalizeTimeMs(raw.createdAt, 0),
  }
}

export function normalizeRunInterjectionQueueUpdate(raw: unknown, fallbackRunId?: unknown): RunInterjectionQueueUpdatePayload | null {
  if (!isObject(raw)) return null
  const runId = text(raw.runId || fallbackRunId)
  if (!runId) return null
  const actionRaw = text(raw.action)
  const action: RunInterjectionAction | '' =
    actionRaw === 'enqueued' ||
    actionRaw === 'removed' ||
    actionRaw === 'cleared' ||
    actionRaw === 'consumed' ||
    actionRaw === 'returned'
      ? actionRaw
      : ''
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map(normalizeRunInterjectionItem)
    .filter((item): item is RunInterjectionItem => item !== null)
  const returnedItems = (Array.isArray(raw.returnedItems) ? raw.returnedItems : [])
    .map(normalizeReturnedRunInterjection)
    .filter((item): item is ReturnedRunInterjection => item !== null)
  return {
    runId,
    roleId: text(raw.roleId),
    workspaceId: text(raw.workspaceId),
    sessionId: text(raw.sessionId),
    action,
    revision: normalizeRevision(raw.revision),
    items,
    returnedItems,
    reason: text(raw.reason),
    updatedAt: normalizeTimeMs(raw.updatedAt, Date.now()),
  }
}

function ensureInterjectionMap(state: any): Record<string, RunInterjectionQueueProjection> {
  if (!state || typeof state !== 'object') return {}
  if (!state.runInterjectionsByRunId || typeof state.runInterjectionsByRunId !== 'object' || Array.isArray(state.runInterjectionsByRunId)) {
    state.runInterjectionsByRunId = {}
  }
  return state.runInterjectionsByRunId as Record<string, RunInterjectionQueueProjection>
}

function itemsShapeKey(items: readonly RunInterjectionItem[]): string {
  if (!items.length) return ''
  return items
    .map((item) => {
      const attKey = item.attachments.map((att) => `${att.kind}:${att.name}:${att.mime}`).join('\u0003')
      return `${item.id}\u0002${item.message}\u0002${attKey}`
    })
    .join('\u0001')
}

export function readRunInterjectionQueue(state: any, runIdRaw: unknown): RunInterjectionItem[] {
  const runId = text(runIdRaw)
  if (!runId || !state || typeof state !== 'object') return EMPTY_INTERJECTION_ITEMS
  const map = state.runInterjectionsByRunId
  if (!map || typeof map !== 'object') return EMPTY_INTERJECTION_ITEMS
  const entry = map[runId] as RunInterjectionQueueProjection | undefined
  if (!entry || !Array.isArray(entry.items) || !entry.items.length) return EMPTY_INTERJECTION_ITEMS
  return entry.items
}

export function applyRunInterjectionQueueProjection(
  state: any,
  incomingRaw: {
    runId: string
    roleId?: string
    workspaceId?: string
    sessionId?: string
    revision?: number
    items?: unknown[]
    updatedAt?: unknown
  },
): boolean {
  const runId = text(incomingRaw?.runId)
  if (!runId || !state || typeof state !== 'object') return false
  const map = ensureInterjectionMap(state)
  const current = map[runId]
  const revision = normalizeRevision(incomingRaw.revision)
  // 单调 revision 守卫：拒绝过期的 HTTP/WS 快照，防止已消费或已清空的插话幽灵复活。
  if (current && revision < current.revision) return false

  const items = (Array.isArray(incomingRaw.items) ? incomingRaw.items : [])
    .map(normalizeRunInterjectionItem)
    .filter((item): item is RunInterjectionItem => item !== null)
  const nextItems = items.length ? items : EMPTY_INTERJECTION_ITEMS

  if (current && revision === current.revision && itemsShapeKey(current.items) === itemsShapeKey(nextItems)) {
    return false
  }
  const previousShape = current ? itemsShapeKey(current.items) : ''
  const nextShape = itemsShapeKey(nextItems)
  map[runId] = {
    runId,
    roleId: text(incomingRaw.roleId) || current?.roleId || '',
    workspaceId: text(incomingRaw.workspaceId) || current?.workspaceId || '',
    sessionId: text(incomingRaw.sessionId) || current?.sessionId || '',
    revision,
    items: nextItems,
    updatedAt: normalizeTimeMs(incomingRaw.updatedAt, Date.now()),
  }
  return !current || previousShape !== nextShape || revision !== current.revision
}

export function clearRunInterjectionQueueProjection(state: any, runIdRaw: unknown): boolean {
  const runId = text(runIdRaw)
  if (!runId || !state || typeof state !== 'object') return false
  const map = ensureInterjectionMap(state)
  const current = map[runId]
  if (!current || !current.items.length) return false
  map[runId] = {
    ...current,
    items: EMPTY_INTERJECTION_ITEMS,
    updatedAt: Date.now(),
  }
  return true
}

export function mergeReturnedInterjectionsIntoDraft(
  currentDraftRaw: Partial<SessionComposerDraft> | null | undefined,
  returnedItems: readonly ReturnedRunInterjection[],
): SessionComposerDraft {
  const currentInput = String(currentDraftRaw?.input || '')
  const currentImages: DraftImageItem[] = Array.isArray(currentDraftRaw?.images) ? currentDraftRaw.images.slice() : []
  if (!returnedItems.length) {
    return { input: currentInput, images: currentImages }
  }

  const textParts: string[] = []
  for (const item of returnedItems) {
    const body = String(item?.message || '').trim()
    if (body) textParts.push(body)
  }
  const returnedText = textParts.join('\n\n')
  const trimmedCurrent = currentInput.trim()
  let nextInput = currentInput
  if (returnedText) {
    nextInput = trimmedCurrent ? `${returnedText}\n\n${currentInput}` : returnedText
  }

  const nextImages = currentImages.slice()
  for (const item of returnedItems) {
    for (const att of Array.isArray(item?.attachments) ? item.attachments : []) {
      if (nextImages.length >= MAX_DRAFT_IMAGES) break
      const dataUrl = text(att?.dataUrl)
      if (!looksLikeImageDataUrl(dataUrl)) continue
      nextImages.push({
        id: uid('img'),
        name: text(att?.name) || '图片',
        dataUrl,
      })
    }
  }

  return { input: nextInput, images: nextImages }
}

function ensureRestoredBatchLedger(state: any): string[] {
  if (!state || typeof state !== 'object') return []
  if (!Array.isArray(state.restoredInterjectionBatches)) {
    state.restoredInterjectionBatches = []
  }
  return state.restoredInterjectionBatches as string[]
}

function resolveSessionDraftKeyForPayload(payload: { roleId?: string; workspaceId?: string; sessionId?: string }): string {
  const sessionId = text(payload.sessionId)
  const roleId = text(payload.roleId)
  const workspaceId = text(payload.workspaceId)
  if (!sessionId) return ''
  if (workspaceId) {
    const targetId = workspaceRoleTargetId(workspaceId, roleId)
    if (!targetId) return ''
    return composerDraftKey(composerDraftAddressFor('workspace', targetId, 'session', sessionId))
  }
  if (!roleId) return ''
  return composerDraftKey(composerDraftAddressFor('role', roleId, 'session', sessionId))
}

export function restoreReturnedInterjectionsToSessionDraft(
  state: any,
  payload: Pick<RunInterjectionQueueUpdatePayload, 'runId' | 'roleId' | 'workspaceId' | 'sessionId' | 'revision' | 'returnedItems'>,
): boolean {
  if (!state || typeof state !== 'object') return false
  const returnedItems = Array.isArray(payload?.returnedItems) ? payload.returnedItems : []
  if (!returnedItems.length) return false

  const batchKey = `${text(payload.runId)}:${normalizeRevision(payload.revision)}:${returnedItems.map((item) => item.id).join(',')}`
  const ledger = ensureRestoredBatchLedger(state)
  if (ledger.includes(batchKey)) return false

  const targetDraftKey = resolveSessionDraftKeyForPayload(payload) || text(state.activeSessionComposerDraftKey)
  if (!targetDraftKey) return false

  const currentDraft = readComposerDraftByKey(state, targetDraftKey)
  const merged = mergeReturnedInterjectionsIntoDraft(currentDraft, returnedItems)
  setComposerDraftByKey(state, targetDraftKey, merged)

  ledger.push(batchKey)
  if (ledger.length > RESTORED_BATCH_LIMIT) {
    ledger.splice(0, ledger.length - RESTORED_BATCH_LIMIT)
  }
  return true
}

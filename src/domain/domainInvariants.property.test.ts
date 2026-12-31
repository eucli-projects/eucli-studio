import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Arbitrary } from 'fast-check'
import { normalizeTimeMs } from '../core/utils'
import { chatListAnchorAt } from './chatListAnchor'
import { sortChatListItemsForDisplay } from './chatListOrdering'
import { normalizeBranchId, normalizeBranchName, normalizeChatBranching, resolveComposerParentMessageId } from './branching'
import {
  BRANCH_TREE_DIR_OPTIONS,
  BRANCH_TREE_MODAL_HOTKEY_MAX_LENGTH,
  BRANCH_TREE_VIEW_OPTIONS,
  normalizeBranchTreeSettings,
} from './branchTree'
import { formatCacheRate, normalizeCacheRate } from './cacheRate'
import { chatNavigationFromOrderedChats } from './chatNavigation'
import { EMPTY_SESSION_VIEW_STATE, reconcileSessionView, selectSessionViewNode } from './sessionViewSelection'
import { findToolProcessRanges } from './toolProcessDivider'
import { handOffViewFollow, NO_VIEW_FOLLOW, planViewFollow, shouldShowOwnedRunCard, type RunFollowIntent } from './viewFollow'
import { placeSelection, placeSelectionAfterRemoving, resolveSelection } from './viewSelection'

// 属性测试的唯一事实源：默认固定种子 + 固定 100 次运行，任何失败都能原样复现。
// 需要新种子时通过 PROPERTY_SEED 覆盖，非法值立即失败，不做静默回落。
const DEFAULT_SEED = 20261210
const NUM_RUNS = 100
const MAX_TIME_MS = 2147483647

function readPropertySeed(): number {
  const raw = String(process.env.PROPERTY_SEED ?? '').trim()
  if (!raw) return DEFAULT_SEED
  const seed = Number(raw)
  if (!Number.isSafeInteger(seed)) {
    throw new Error(`PROPERTY_SEED 必须是安全整数，收到：${raw}`)
  }
  return seed
}

const PROPERTY_SEED = readPropertySeed()
const PROPERTY_OPTIONS = { seed: PROPERTY_SEED, numRuns: NUM_RUNS } as const

// ---------------------------------------------------------------------------
// 通用工具：确定性洗牌（只由生成器给出的种子驱动，不读时钟）
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function shuffledWithSeed<T>(values: readonly T[], seed: number): T[] {
  const random = mulberry32(seed)
  const result = values.slice()
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    const current = result[index]
    result[index] = result[swapIndex]
    result[swapIndex] = current
  }
  return result
}

// ---------------------------------------------------------------------------
// 1. chatListOrdering.sortChatListItemsForDisplay
// ---------------------------------------------------------------------------

type ChatListItem = {
  id: string
  createdAt: number
  updatedAt: number
  listAnchorAt: number
  lastMessageAt: number
}

// 排序最终以 id.localeCompare 兜底，因此 id 限定为 ASCII 字母数字：
// 保证不同 id 的排序键不会在区域设置层面相等，置换不变性才有确定含义。
const chatIdArb = fc.stringMatching(/^[a-z0-9]{1,12}$/)

const chatItemArb: Arbitrary<ChatListItem> = fc.record({
  id: chatIdArb,
  createdAt: fc.nat({ max: MAX_TIME_MS }),
  updatedAt: fc.nat({ max: MAX_TIME_MS }),
  listAnchorAt: fc.nat({ max: MAX_TIME_MS }),
  lastMessageAt: fc.nat({ max: MAX_TIME_MS }),
})

const chatItemsArb = fc.uniqueArray(chatItemArb, { selector: (item) => item.id, maxLength: 20 })

function chatIdsOf(items: readonly ChatListItem[]): string[] {
  return items.map((item) => item.id)
}

function assertAdjacentTotalOrder(items: readonly ChatListItem[]): void {
  const sorted = sortChatListItemsForDisplay([...items])
  for (let index = 0; index + 1 < sorted.length; index += 1) {
    const left = sorted[index]
    const right = sorted[index + 1]
    const leftAnchor = chatListAnchorAt(left)
    const rightAnchor = chatListAnchorAt(right)
    if (leftAnchor !== rightAnchor) {
      expect(leftAnchor).toBeGreaterThan(rightAnchor)
      continue
    }
    const leftCreatedAt = normalizeTimeMs(left.createdAt, 0)
    const rightCreatedAt = normalizeTimeMs(right.createdAt, 0)
    if (leftCreatedAt !== rightCreatedAt) {
      expect(leftCreatedAt).toBeGreaterThan(rightCreatedAt)
      continue
    }
    expect(left.id.localeCompare(right.id)).toBeLessThanOrEqual(0)
  }
}

describe('chatListOrdering 属性不变量', () => {
  it('置换不变、排序幂等、相邻全序且事件锚点主导位置', () => {
    fc.assert(
      fc.property(
        chatItemsArb,
        fc.integer({ min: 0, max: MAX_TIME_MS }),
        fc.array(fc.tuple(fc.nat({ max: MAX_TIME_MS }), fc.nat({ max: MAX_TIME_MS })), {
          minLength: 1,
          maxLength: 20,
        }),
        (items, shuffleSeed, metaRewrites) => {
          const once = sortChatListItemsForDisplay(items)
          const twice = sortChatListItemsForDisplay(once)
          expect(chatIdsOf(twice)).toEqual(chatIdsOf(once))

          const shuffled = shuffledWithSeed(items, shuffleSeed)
          expect(chatIdsOf(sortChatListItemsForDisplay(shuffled))).toEqual(chatIdsOf(once))

          assertAdjacentTotalOrder(items)

          // 事件锚点存在时，meta 上的 updatedAt / lastMessageAt 只是过时快照，
          // 任意改写都不得移动会话位置。
          const eventAnchors = new Map(items.map((item, index) => [item.id, (index * 101 + 7) % 997]))
          const anchoredOnce = sortChatListItemsForDisplay(items, eventAnchors)
          const rewritten = items.map((item, index) => {
            const [updatedAt, lastMessageAt] = metaRewrites[index % metaRewrites.length]
            return { ...item, updatedAt, lastMessageAt }
          })
          expect(chatIdsOf(sortChatListItemsForDisplay(rewritten, eventAnchors))).toEqual(chatIdsOf(anchoredOnce))
        },
      ),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 2. branching.normalizeBranchId / normalizeBranchName / normalizeChatBranching
// ---------------------------------------------------------------------------

const branchScalarArb = fc.oneof(
  fc.string({ maxLength: 80 }),
  fc.string({ unit: 'binary', maxLength: 80 }),
  fc.integer(),
  fc.constant(null),
  fc.constant(undefined),
)

// 时间戳允许一切真实脏值：归一化必须把它们收敛为有限数字，
// 既不能把 NaN / ±Infinity / 对象之类的非数字泄露到输出，也不能破坏二次归一化幂等。
const branchTimeArb = fc.oneof(
  fc.integer({ min: -1000, max: MAX_TIME_MS }),
  fc.constant(0),
  fc.constant(undefined),
  fc.constant('abc'),
  fc.constant(''),
  fc.constant('  '),
  fc.constant(Number.NaN),
  fc.constant(Number.POSITIVE_INFINITY),
  fc.constant(Number.NEGATIVE_INFINITY),
  fc.constant(true),
  fc.constant(false),
  fc.constant(null),
  fc.constant({}),
  fc.constant([]),
  fc.stringMatching(/^-?\d{1,10}$/),
)

const branchRecordArb = fc.record({
  id: branchScalarArb,
  name: branchScalarArb,
  headMid: branchScalarArb,
  forkFromMid: branchScalarArb,
  createdAt: branchTimeArb,
  updatedAt: branchTimeArb,
})

const rawBranchingArb = fc.oneof(
  fc.record({
    schemaVersion: fc.oneof(fc.constant(1), fc.constant(0), fc.constant(2), fc.string({ maxLength: 4 })),
    activeBranchId: branchScalarArb,
    branches: fc.array(branchRecordArb, { maxLength: 220 }),
  }),
  fc.anything(),
)

// 满载 / 超载分支：ID 由下标确定性生成以保证唯一，时间戳取脏值；
// 活动分支位置显式覆盖「不在列表中」与「位于上限之后」两种截断场景。
const denseBranchCountArb = fc.oneof(fc.constant(200), fc.integer({ min: 201, max: 220 }))

const denseBranchTraitArb = fc.record({
  name: fc.oneof(fc.string({ maxLength: 40 }), fc.constant('')),
  headMid: fc.oneof(fc.string({ maxLength: 40 }), fc.constant('')),
  createdAt: branchTimeArb,
  updatedAt: branchTimeArb,
})

const denseRawBranchingArb = denseBranchCountArb.chain((count) =>
  fc
    .tuple(
      fc.array(denseBranchTraitArb, { minLength: count, maxLength: count }),
      fc.oneof(
        fc.constant('absent' as const),
        fc.constant('last' as const),
        fc.nat({ max: count - 1 }).map((pick) => ({ pick })),
      ),
    )
    .map(([traits, placement]) => {
      const branches = traits.map((trait, index) => ({
        id: `dense-${index}`,
        name: trait.name,
        headMid: trait.headMid,
        forkFromMid: '',
        createdAt: trait.createdAt,
        updatedAt: trait.updatedAt,
      }))
      const activeBranchId =
        placement === 'absent'
          ? 'active-absent'
          : placement === 'last'
            ? branches[count - 1].id
            : branches[placement.pick].id
      return { schemaVersion: 1, activeBranchId, branches }
    }),
)

const branchStringArb = fc.oneof(
  fc.string({ maxLength: 120 }),
  fc.string({ unit: 'binary', minLength: 61, maxLength: 120 }),
)

function assertNormalizeBranchScalarInvariants(input: string): void {
  const branchId = normalizeBranchId(input)
  expect(branchId.length).toBeGreaterThan(0)
  expect(branchId.length).toBeLessThanOrEqual(60)
  expect(branchId).toMatch(/^[a-zA-Z0-9._-]+$/)
  expect(normalizeBranchId(branchId)).toBe(branchId)

  const branchName = normalizeBranchName(input)
  expect(branchName.length).toBeGreaterThan(0)
  expect(branchName.length).toBeLessThanOrEqual(60)
  expect(branchName).not.toMatch(/\s{2,}/)
  expect(normalizeBranchName(branchName)).toBe(branchName)
}

function assertBranchingNormalizeInvariants(raw: unknown): void {
  const branching = normalizeChatBranching(raw as any, 'fallback-head', 1000, 2000)
  const branchIds = branching.branches.map((branch: any) => String(branch?.id || ''))

  expect(branching.branches.length).toBeGreaterThanOrEqual(1)
  expect(branching.branches.length).toBeLessThanOrEqual(200)
  expect(new Set(branchIds).size).toBe(branchIds.length)
  expect(branchIds).toContain(branching.activeBranchId)
  for (const branch of branching.branches) {
    expect(typeof branch.createdAt).toBe('number')
    expect(Number.isFinite(branch.createdAt)).toBe(true)
    expect(typeof branch.updatedAt).toBe('number')
    expect(Number.isFinite(branch.updatedAt)).toBe(true)
  }
  expect(normalizeChatBranching(branching, 'fallback-head', 1000, 2000)).toEqual(branching)
}

describe('branching 属性不变量', () => {
  it('规范化幂等、字符封闭且分支结构自洽', () => {
    fc.assert(
      fc.property(rawBranchingArb, branchStringArb, branchStringArb, (raw, idInput, nameInput) => {
        assertNormalizeBranchScalarInvariants(idInput)
        assertNormalizeBranchScalarInvariants(nameInput)
        assertBranchingNormalizeInvariants(raw)
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('满载与超载分支截断保留活动分支且时间戳恒有限', () => {
    fc.assert(
      fc.property(denseRawBranchingArb, (raw) => {
        assertBranchingNormalizeInvariants(raw)
      }),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 3. branchTree.normalizeBranchTreeSettings
// ---------------------------------------------------------------------------

const branchTreeFieldArb = fc.oneof(
  fc.anything(),
  fc.string({ maxLength: 200 }),
  fc.string({ unit: 'binary', maxLength: 200 }),
  fc.integer(),
  fc.constant(null),
)

const branchTreeRawArb = fc.oneof(
  fc.anything(),
  fc.record({
    dir: branchTreeFieldArb,
    view: branchTreeFieldArb,
    followSelected: fc.oneof(
      fc.boolean(),
      fc.integer(),
      fc.string({ maxLength: 4 }),
      fc.constant(null),
      fc.constant(undefined),
    ),
    modalHotkey: fc.oneof(
      fc.string({ maxLength: 200 }),
      fc.string({ unit: 'binary', maxLength: 200 }),
      fc.integer(),
      fc.constant(null),
      fc.constant(undefined),
    ),
  }),
)

describe('branchTree 属性不变量', () => {
  it('外观设置封闭在合法值域内且二次归一化深等', () => {
    fc.assert(
      fc.property(branchTreeRawArb, (raw) => {
        const settings = normalizeBranchTreeSettings(raw)
        expect(BRANCH_TREE_DIR_OPTIONS).toContain(settings.dir)
        expect(BRANCH_TREE_VIEW_OPTIONS).toContain(settings.view)
        expect(typeof settings.followSelected).toBe('boolean')
        expect(settings.modalHotkey.length).toBeLessThanOrEqual(BRANCH_TREE_MODAL_HOTKEY_MAX_LENGTH)
        expect(normalizeBranchTreeSettings(settings)).toEqual(settings)
      }),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 4. cacheRate.normalizeCacheRate / formatCacheRate
// ---------------------------------------------------------------------------

const legalCacheRateArb = fc.oneof(
  fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(0, 1),
)

const illegalCacheRateArb = fc.oneof(
  fc.double({ min: -1000, max: -Number.MIN_VALUE, noNaN: true, noDefaultInfinity: true }),
  fc.double({ min: 1 + Number.EPSILON, max: 1000, noNaN: true, noDefaultInfinity: true }),
  fc.constant(Number.NaN),
  fc.constant(Number.POSITIVE_INFINITY),
  fc.constant(Number.NEGATIVE_INFINITY),
  fc.string(),
  fc.boolean(),
  fc.constant(null),
  fc.constant(undefined),
  fc.array(fc.integer()),
  fc.object(),
)

const formatCacheRateAny = formatCacheRate as (value: unknown) => string

describe('cacheRate 属性不变量', () => {
  it('合法区间恒等且格式封闭，越域与非数安全归为未知', () => {
    fc.assert(
      fc.property(legalCacheRateArb, illegalCacheRateArb, (legal, illegal) => {
        expect(normalizeCacheRate(legal)).toBe(legal)
        expect(formatCacheRate(legal)).toMatch(/^(100|\d{1,2}(\.\d)?)%$/)

        expect(normalizeCacheRate(illegal)).toBeNull()
        expect(formatCacheRateAny(illegal)).toBe('?')
      }),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 5. chatNavigation.chatNavigationFromOrderedChats
// ---------------------------------------------------------------------------

const navigationChatIdArb = fc.stringMatching(/^[a-z0-9]{1,10}$/)
const navigationChatsArb = fc.uniqueArray(
  fc.record({ id: navigationChatIdArb }),
  { selector: (chat) => chat.id, maxLength: 20 },
)

describe('chatNavigation 属性不变量', () => {
  it('相邻导航对称、无自环且首末端点稳定', () => {
    fc.assert(
      fc.property(navigationChatsArb, (orderedChats) => {
        const ids = orderedChats.map((chat) => chat.id)
        if (!ids.length) {
          const empty = chatNavigationFromOrderedChats({ orderedChats, activeChatId: '' })
          expect(empty.olderId).toBe('')
          expect(empty.newerId).toBe('')
          expect(empty.lockedReason).not.toBe('')
          return
        }

        for (const activeChatId of ids) {
          const navigation = chatNavigationFromOrderedChats({ orderedChats, activeChatId })
          expect(navigation.olderId).not.toBe(activeChatId)
          expect(navigation.newerId).not.toBe(activeChatId)

          if (navigation.olderId) {
            const back = chatNavigationFromOrderedChats({ orderedChats, activeChatId: navigation.olderId })
            expect(back.newerId).toBe(activeChatId)
          }
          if (navigation.newerId) {
            const forward = chatNavigationFromOrderedChats({ orderedChats, activeChatId: navigation.newerId })
            expect(forward.olderId).toBe(activeChatId)
          }
        }

        const first = chatNavigationFromOrderedChats({ orderedChats, activeChatId: ids[0] })
        expect(first.newerId).toBe('')
        const last = chatNavigationFromOrderedChats({ orderedChats, activeChatId: ids[ids.length - 1] })
        expect(last.olderId).toBe('')
      }),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 6. 会话分支视图状态机与拓扑不变量（sessionViewSelection / viewSelection / viewFollow / branching）
// ---------------------------------------------------------------------------

type PropMsg = {
  id: string
  role: 'user' | 'assistant'
  parentMid: string
  branchId: string
  createdAt: number
}

const randomChatTreeArb: Arbitrary<PropMsg[]> = fc
  .array(
    fc.record({
      parentPick: fc.nat({ max: 20 }),
      isRoot: fc.boolean(),
      role: fc.constantFrom<'user' | 'assistant'>('user', 'assistant'),
      branchId: fc.constantFrom('main', 'branch-1', 'branch-2'),
      createdAt: fc.integer({ min: 1, max: 10000 }),
    }),
    { minLength: 0, maxLength: 14 },
  )
  .map((specs) => {
    const out: PropMsg[] = []
    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i]
      const parentMid = i === 0 || (spec.isRoot && i % 5 === 0) ? '' : out[spec.parentPick % i].id
      out.push({
        id: `m${i + 1}`,
        role: spec.role,
        parentMid,
        branchId: spec.branchId,
        createdAt: spec.createdAt,
      })
    }
    return out
  })

function simulateDeleteMessages(messages: readonly PropMsg[], removingMid: string, scope: 'single' | 'subtree'): PropMsg[] {
  const target = messages.find((m) => m.id === removingMid)
  if (!target) return messages.slice()
  if (scope === 'single') {
    const parentMid = target.parentMid
    return messages
      .filter((m) => m.id !== removingMid)
      .map((m) => (m.parentMid === removingMid ? { ...m, parentMid } : m))
  }
  const removed = new Set<string>([removingMid])
  let grew = true
  while (grew) {
    grew = false
    for (const m of messages) {
      if (!removed.has(m.id) && removed.has(m.parentMid)) {
        removed.add(m.id)
        grew = true
      }
    }
  }
  return messages.filter((m) => !removed.has(m.id))
}

describe('会话分支视图状态机与拓扑属性不变量', () => {
  it('reconcileSessionView 严格一步幂等且不分配冗余状态', () => {
    fc.assert(
      fc.property(
        randomChatTreeArb,
        fc.constantFrom('', 'c1', 'c2'),
        fc.constantFrom('', 'c1', 'c2'),
        fc.constantFrom('', 'draft-a', 'draft-b'),
        fc.nat({ max: 14 }),
        fc.boolean(),
        fc.constantFrom('', 'run-1', 'run-2'),
        (messages, prevChatId, nextChatId, draftKey, pickIdx, withIntent, runId) => {
          const chat = { id: nextChatId || 'c1', messages }
          const pickedMid = messages.length ? messages[pickIdx % messages.length].id : ''
          const initial = selectSessionViewNode(
            { ...EMPTY_SESSION_VIEW_STATE, chatId: prevChatId },
            chat,
            pickedMid,
            '',
          )
          const intent: RunFollowIntent | null =
            withIntent && runId
              ? {
                  runId,
                  targetKind: 'role',
                  targetId: 'r1',
                  sessionId: nextChatId || 'c1',
                  previousMessageIds: new Set(messages.slice(0, Math.floor(messages.length / 2)).map((m) => m.id)),
                  anchorMid: pickedMid,
                  inputMessageId: pickedMid,
                  lastMessageId: messages.length ? messages[messages.length - 1].id : '',
                }
              : null
          const input = {
            chatId: nextChatId,
            chat,
            branchDraftKey: draftKey,
            branchDraftForkMid: pickedMid,
            followIntent: intent,
            activeSessionRunCards: intent ? [{ runId: intent.runId, inputMessageId: intent.inputMessageId, lastMessageId: '' }] : [],
          }

          const once = reconcileSessionView(initial, input)
          const twice = reconcileSessionView(once.state, input)
          expect(twice.state).toBe(once.state)
          expect(twice.effectiveSelection).toEqual(once.effectiveSelection)
          expect(twice.pendingOwnedRunId).toBe(once.pendingOwnedRunId)
        },
      ),
      PROPERTY_OPTIONS,
    )
  })

  it('resolveSelection 中间节点绝不漂移，handOffViewFollow 一经交还永久生效', () => {
    fc.assert(
      fc.property(
        randomChatTreeArb,
        fc.nat({ max: 14 }),
        fc.stringMatching(/^run-[a-z0-9]{1,8}$/),
        (messages, pickIdx, runId) => {
          if (messages.length) {
            const target = messages[pickIdx % messages.length]
            const chat = { id: 'c1', messages }
            const placed = placeSelection(chat, target.id)
            const grown = {
              id: 'c1',
              messages: [
                ...messages,
                { id: 'm-extra', role: 'assistant' as const, parentMid: target.id, branchId: 'branch-new', createdAt: 99999 },
              ],
            }
            if (!placed.atEnd) {
              expect(resolveSelection(grown, placed).mid).toBe(target.id)
            } else {
              const resolved = resolveSelection(grown, placed)
              expect(resolved.atEnd).toBe(true)
              expect(resolved.mid).toBe('m-extra')
            }
          }

          const handedOff = handOffViewFollow(NO_VIEW_FOLLOW, runId)
          expect(planViewFollow(handedOff, { runId, focusMid: 'm1' }).place).toBe('')
          const intent: RunFollowIntent = {
            runId,
            targetKind: 'role',
            targetId: 'r1',
            sessionId: 'c1',
            previousMessageIds: new Set(),
            anchorMid: '',
            inputMessageId: '',
            lastMessageId: '',
          }
          expect(shouldShowOwnedRunCard(handedOff, intent, 'c1')).toBe(false)
        },
      ),
      PROPERTY_OPTIONS,
    )
  })

  it('resolveComposerParentMessageId 对多分支/多根/非叶子/非main叶子绝不省略 parentMessageId', () => {
    fc.assert(
      fc.property(randomChatTreeArb, fc.nat({ max: 14 }), (messages, pickIdx) => {
        if (!messages.length) return
        const target = messages[pickIdx % messages.length]
        const chat = {
          id: 'c1',
          messages,
          branching: { schemaVersion: 1, activeBranchId: 'main', branches: [{ id: 'main', headMid: target.id }] },
        }
        const byId = new Map(messages.map((m) => [m.id, m]))
        const childCount = new Map<string, number>()
        let roots = 0
        for (const m of messages) {
          if (!m.parentMid || !byId.has(m.parentMid)) roots += 1
          else childCount.set(m.parentMid, (childCount.get(m.parentMid) || 0) + 1)
        }
        const leaves = messages.filter((m) => (childCount.get(m.id) || 0) === 0)
        const isPureSingleMainLeaf =
          roots === 1 &&
          leaves.length === 1 &&
          leaves[0].id === target.id &&
          target.branchId === 'main' &&
          Array.from(childCount.values()).every((c) => c <= 1)

        const resolved = resolveComposerParentMessageId(chat, { displayedMid: target.id })
        if (isPureSingleMainLeaf) expect(resolved).toBe('')
        else expect(resolved).toBe(target.id)
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('placeSelectionAfterRemoving 算出的 atEnd 与真实删除后的剩余拓扑严格一致', () => {
    fc.assert(
      fc.property(
        randomChatTreeArb,
        fc.nat({ max: 14 }),
        fc.nat({ max: 14 }),
        fc.constantFrom<'single' | 'subtree'>('single', 'subtree'),
        (messages, removeIdx, focusIdx, scope) => {
          if (!messages.length) return
          const removingMid = messages[removeIdx % messages.length].id
          const focusedMid = messages[focusIdx % messages.length].id
          const res = placeSelectionAfterRemoving({ messages }, removingMid, scope, focusedMid)
          const postMessages = simulateDeleteMessages(messages, removingMid, scope)
          const postById = new Map(postMessages.map((m) => [m.id, m]))

          expect(res.affected).toBe(!postById.has(focusedMid))
          if (res.affected && res.selection.mid) {
            expect(postById.has(res.selection.mid)).toBe(true)
            const remainingChildren = postMessages.filter((m) => m.parentMid === res.selection.mid)
            expect(res.selection.atEnd).toBe(remainingChildren.length === 0)
          }
        },
      ),
      PROPERTY_OPTIONS,
    )
  })
})

// ---------------------------------------------------------------------------
// 7. toolProcessDivider.findToolProcessRanges 工作过程折叠边界不变量
// ---------------------------------------------------------------------------

type ToolProcessPropMessage = {
  id: string
  role: 'user' | 'assistant' | 'system'
  type: 'user' | 'assistant' | 'async_tool_result' | 'system_control'
  content: string
  parts: Array<{ id: string; type: 'tool' }>
  assistantRun?: { generationId: string; status: 'running' | 'completed' }
}

const toolProcessMessageArb: Arbitrary<ToolProcessPropMessage> = fc
  .record({
    idSeed: fc.nat({ max: 99999 }),
    kind: fc.constantFrom(
      'user',
      'system',
      'async_tool_result',
      'legacy_tool_response',
      'assistant_tool_done',
      'assistant_tool_live',
      'assistant_final_done',
      'assistant_text_live',
    ),
    gen: fc.constantFrom('', 'g1', 'g2'),
    toolCount: fc.integer({ min: 1, max: 3 }),
  })
  .map((spec): ToolProcessPropMessage => {
    const id = `msg-${spec.idSeed}-${spec.kind}`
    if (spec.kind === 'user') return { id, role: 'user', type: 'user', content: 'hi', parts: [] }
    if (spec.kind === 'system') return { id, role: 'system', type: 'system_control', content: 'sys', parts: [] }
    if (spec.kind === 'async_tool_result') {
      return { id, role: 'assistant', type: 'async_tool_result', content: 'async', parts: [] }
    }
    if (spec.kind === 'legacy_tool_response') {
      return { id, role: 'user', type: 'user', content: '<<<[TOOL_RESPONSE]>>> ok', parts: [] }
    }
    const isTool = spec.kind === 'assistant_tool_done' || spec.kind === 'assistant_tool_live'
    const isLive = spec.kind === 'assistant_tool_live' || spec.kind === 'assistant_text_live'
    const parts = isTool
      ? Array.from({ length: spec.toolCount }, (_, i) => ({ id: `${id}-t-${i}`, type: 'tool' as const }))
      : []
    return {
      id,
      role: 'assistant',
      type: 'assistant',
      content: isTool ? '' : 'reply',
      parts,
      ...(spec.gen ? { assistantRun: { generationId: spec.gen, status: isLive ? 'running' : 'completed' } } : isLive ? { assistantRun: { generationId: 'g-live', status: 'running' } } : {}),
    }
  })

describe('toolProcessDivider 工作过程折叠边界属性不变量', () => {
  const isLive = (m: any) => m?.assistantRun?.status === 'running'

  it('已收尾的无工具助手最终回复绝不落入任何工作过程区间，且后插工具绝不改写前置区间', () => {
    fc.assert(
      fc.property(
        fc.array(toolProcessMessageArb, { maxLength: 18 }),
        fc.array(toolProcessMessageArb, { minLength: 1, maxLength: 8 }),
        (prefix, suffix) => {
          const ranges = findToolProcessRanges(prefix, { isLive })
          let prevEnd = -1
          for (const r of ranges) {
            expect(r.start).toBeGreaterThan(prevEnd)
            expect(r.end).toBeGreaterThanOrEqual(r.start)
            expect(r.end).toBeLessThan(prefix.length)
            expect(r.rounds).toBeGreaterThanOrEqual(1)
            expect(r.toolCalls).toBeGreaterThanOrEqual(1)
            prevEnd = r.end

            // 不变量 1：任何区间内绝不得出现「已收尾的无工具助手最终回复」
            for (let i = r.start; i <= r.end; i += 1) {
              const m = prefix[i]
              const isSettledFinalReply = m.type === 'assistant' && m.parts.length === 0 && !isLive(m)
              expect(isSettledFinalReply).toBe(false)
            }
          }

          // 不变量 2：每一条带工具的助手消息恰好被覆盖一次
          for (let i = 0; i < prefix.length; i += 1) {
            const m = prefix[i]
            if (m.type === 'assistant' && m.parts.length > 0) {
              const hits = ranges.filter((r) => i >= r.start && i <= r.end)
              expect(hits.length).toBe(1)
            }
          }

          // 不变量 3：在任意已收尾最终回复之后追加任意工具/异步结果，既不改写该回复前的全部区间，也不吞并该回复
          const settledFinalReply: ToolProcessPropMessage = {
            id: 'final-anchor',
            role: 'assistant',
            type: 'assistant',
            content: '已交付的最终回复',
            parts: [],
            assistantRun: { generationId: 'g1', status: 'completed' },
          }
          const withFinal = [...prefix, settledFinalReply]
          const rangesBeforeInsert = findToolProcessRanges(withFinal, { isLive })
          const withLateSuffix = [...withFinal, ...suffix]
          const rangesAfterInsert = findToolProcessRanges(withLateSuffix, { isLive })
          const finalIndex = prefix.length

          expect(rangesAfterInsert.some((r) => finalIndex >= r.start && finalIndex <= r.end)).toBe(false)
          expect(rangesAfterInsert.filter((r) => r.end < finalIndex)).toEqual(rangesBeforeInsert)
        },
      ),
      PROPERTY_OPTIONS,
    )
  })
})

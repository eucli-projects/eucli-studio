// Real eucli-box + real eucli-studio headless browser E2E check for session-branch view selection:
// verifies the 4 fundamental branch-view rules end-to-end on real wire payloads (no branching field,
// real async run_started, real persistence):
//   1. Regenerate Turn 1 -> immediately switches to new reply sibling;
//   2. Turn 1 sibling switch buttons (上一个分支 / 下一个分支) switch cleanly back and forth;
//   3. Click middle node in branch tree -> stays put (Rule 1), fork-send follows new branch (Rule 3);
//   4. Follow-up on Branch 2 passes explicit parentMessageId (stays on Branch 2, never grafted to Branch 1);
//   5. Delete leaf on Branch 2 retreats to its parent (Rule 4).
import { evaluate, waitForCondition } from '../../common/node-cdp/index.mjs'
import { sendChatMessageAndWaitReply } from '../../common/studio-cdp.mjs'
import { defaultMockOpenAiReply } from './mock-openai.mjs'

const TURN2_MAIN_PROMPT = 'BRANCH-E2E-TURN2-MAIN'
const TURN2_FORK_PROMPT = 'BRANCH-E2E-TURN2-FORK'
const TURN3_FORK_FOLLOWUP = 'BRANCH-E2E-TURN3-FOLLOWUP'

async function readVisibleChatText(connection) {
  return evaluate(
    connection,
    `(() => {
      const root = document.querySelector('#eucli-studio-chat-root')
      const rows = Array.from(document.querySelectorAll('#eucli-studio-chat-root [data-mid]'))
      const seen = new Set()
      const mids = []
      for (const el of rows) {
        const mid = String(el.getAttribute('data-mid') || '').trim()
        if (!mid || seen.has(mid)) continue
        seen.add(mid)
        mids.push(mid)
      }
      const actions = document.querySelector('[data-area="composer-actions"]')
      const hasStop = actions
        ? Array.from(actions.querySelectorAll('button')).some((b) => (b.textContent || '').trim() === '停止')
        : false
      return {
        text: root ? String(root.innerText || '') : '',
        mids,
        hasStop,
      }
    })()`,
  )
}

async function revealRowAndClickAriaButton(connection, matchSubstring, ariaLabel) {
  const ok = await evaluate(
    connection,
    `(() => {
      const rows = Array.from(document.querySelectorAll('#eucli-studio-chat-root [data-mid]'))
      const row = rows.find((el) => String(el.innerText || el.textContent || '').includes(${JSON.stringify(matchSubstring)}))
      if (!row) return 'no-row'
      row.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
      row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      row.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
      return 'revealed'
    })()`,
  )
  if (ok !== 'revealed') throw new Error(`未找到包含「${matchSubstring}」的消息行（${ok}）`)

  await waitForCondition(
    `消息行按钮「${ariaLabel}」可用`,
    async () => {
      const clicked = await evaluate(
        connection,
        `(() => {
          const rows = Array.from(document.querySelectorAll('#eucli-studio-chat-root [data-mid]'))
          const row = rows.find((el) => String(el.innerText || el.textContent || '').includes(${JSON.stringify(matchSubstring)}))
          if (!row) return false
          const btn = row.querySelector('button[aria-label=' + ${JSON.stringify(ariaLabel)} + ']')
          if (!btn || btn.disabled) return false
          btn.click()
          return true
        })()`,
      )
      return clicked === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 100 },
  )
}

async function clickDialogButton(connection, labelText) {
  await waitForCondition(
    `弹窗按钮「${labelText}」可用`,
    async () => {
      const clicked = await evaluate(
        connection,
        `(() => {
          const btns = Array.from(document.querySelectorAll('[role="dialog"] button'))
          const target = btns.find((b) => String(b.textContent || '').trim() === ${JSON.stringify(labelText)} && !b.disabled)
          if (!target) return false
          target.click()
          return true
        })()`,
      )
      return clicked === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 100 },
  )
}

export function createBranchAwareReplyBuilder() {
  const seenCountByPrompt = new Map()
  return ({ lastUserMessage }) => {
    const prompt = String(lastUserMessage || '')
    const nextCount = (seenCountByPrompt.get(prompt) || 0) + 1
    seenCountByPrompt.set(prompt, nextCount)
    const base = defaultMockOpenAiReply({ lastUserMessage: prompt })
    return nextCount === 1 ? base : `[重生版本#${nextCount}] ${base}`
  }
}

export async function runRealBoxBranchViewCheck(connection, { initialReplyText, log = () => {} }) {
  const regenReplyText = `[重生版本#2] ${initialReplyText}`
  const turn2MainReply = defaultMockOpenAiReply({ lastUserMessage: TURN2_MAIN_PROMPT })
  const turn2ForkReply = defaultMockOpenAiReply({ lastUserMessage: TURN2_FORK_PROMPT })
  const turn3FollowupReply = defaultMockOpenAiReply({ lastUserMessage: TURN3_FORK_FOLLOWUP })

  // 1. 首轮重新回复：视图必须切到新回复，旧回复退出当前可见路径
  await revealRowAndClickAriaButton(connection, initialReplyText, '重新回复')
  await clickDialogButton(connection, '重新回复')
  await waitForCondition(
    '首轮重新回复切换到新分支',
    async () => {
      const state = await readVisibleChatText(connection)
      return state?.text.includes(regenReplyText) && !state.hasStop ? state : null
    },
    { timeoutMs: 45_000, intervalMs: 150 },
  )
  log('真实双端分支验收 1/5：首轮重新回复切换通过')

  // 2. 首轮同级分支切换按钮（上一个分支 / 下一个分支）
  await revealRowAndClickAriaButton(connection, regenReplyText, '上一个分支')
  await waitForCondition(
    '点击上一个分支切回首轮旧回复',
    async () => {
      const state = await readVisibleChatText(connection)
      return state?.text.includes(initialReplyText) && !state.text.includes('[重生版本#2]') ? state : null
    },
    { timeoutMs: 15_000, intervalMs: 100 },
  )
  await revealRowAndClickAriaButton(connection, initialReplyText, '下一个分支')
  await waitForCondition(
    '点击下一个分支切回首轮新回复',
    async () => {
      const state = await readVisibleChatText(connection)
      return state?.text.includes(regenReplyText) ? state : null
    },
    { timeoutMs: 15_000, intervalMs: 100 },
  )
  log('真实双端分支验收 2/5：首轮同级分支按钮切换通过')

  // 3. 在新回复后发第二轮，随后展开分支树点选中间节点（第一轮新回复），再分叉发新分支
  await sendChatMessageAndWaitReply(connection, {
    promptText: TURN2_MAIN_PROMPT,
    expectedReplySubstring: turn2MainReply,
    timeoutMs: 45_000,
  })

  await waitForCondition(
    '展开分支树',
    async () => {
      const opened = await evaluate(
        connection,
        `(() => {
          if (document.querySelector('[data-tree-node="1"]')) return true
          const btn = document.querySelector('button[aria-label="展开分支树"]')
          if (!btn) return false
          btn.click()
          return Boolean(document.querySelector('[data-tree-node="1"]'))
        })()`,
      )
      return opened === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )

  await waitForCondition(
    '在分支树点击中间节点（重生版本#2）',
    async () => {
      const clicked = await evaluate(
        connection,
        `(() => {
          const nodes = Array.from(document.querySelectorAll('[data-tree-node="1"]'))
          const target = nodes.find((n) => String(n.textContent || '').includes('[重生版本#2]'))
          if (!target) return false
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
          return true
        })()`,
      )
      return clicked === true ? true : null
    },
    { timeoutMs: 15_000, intervalMs: 120 },
  )

  await waitForCondition(
    '点选中间节点后视图停在第一轮（不再展示第二轮旧枝）',
    async () => {
      const state = await readVisibleChatText(connection)
      return state?.text.includes(regenReplyText) && !state.text.includes(TURN2_MAIN_PROMPT) ? state : null
    },
    { timeoutMs: 15_000, intervalMs: 100 },
  )

  await sendChatMessageAndWaitReply(connection, {
    promptText: TURN2_FORK_PROMPT,
    expectedReplySubstring: turn2ForkReply,
    timeoutMs: 45_000,
  })
  const afterFork = await readVisibleChatText(connection)
  if (afterFork.text.includes(TURN2_MAIN_PROMPT)) {
    throw new Error('分叉发送后视图错误弹回旧分支 TURN2_MAIN_PROMPT')
  }
  log('真实双端分支验收 3/5：分支树回退中间节点与分叉发送跟随通过')

  // 4. 在多分支会话的分支 2 末尾续发（验证显式透传 parentMessageId，绝不串挂回旧分支）
  await sendChatMessageAndWaitReply(connection, {
    promptText: TURN3_FORK_FOLLOWUP,
    expectedReplySubstring: turn3FollowupReply,
    timeoutMs: 45_000,
  })
  const afterFollowup = await readVisibleChatText(connection)
  if (!afterFollowup.text.includes(TURN2_FORK_PROMPT) || !afterFollowup.text.includes(turn3FollowupReply) || afterFollowup.text.includes(TURN2_MAIN_PROMPT)) {
    throw new Error('分支 2 续发未保留在分支 2（疑似串挂回旧分支）')
  }
  log('真实双端分支验收 4/5：多分支末尾续发不串枝通过')

  // 5. 删除分支 2 末尾助手消息，退回到父节点 TURN3_FORK_FOLLOWUP
  await revealRowAndClickAriaButton(connection, turn3FollowupReply, '删除消息')
  await clickDialogButton(connection, '删除')
  await waitForCondition(
    '删除分支 2 末尾回复后退回其父用户消息',
    async () => {
      const state = await readVisibleChatText(connection)
      return state?.text.includes(TURN3_FORK_FOLLOWUP) && !state.text.includes(turn3FollowupReply) ? state : null
    },
    { timeoutMs: 20_000, intervalMs: 120 },
  )
  log('真实双端分支验收 5/5：删除末尾节点退回父节点通过')

  return {
    regenerated: true,
    turn1SiblingSwitched: true,
    forkFollowed: true,
    multiBranchFollowupStayedOnBranch2: true,
    deleteLeafRetreated: true,
  }
}

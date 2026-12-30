import { createHash } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { modeDefaults, type WorkChange, type WorkReview } from '../../shared/orcaripple-modes'
import { dataTask } from '../full-backup/data-worker'
import {
  correctionPlan,
  isCorrection,
  loadWork,
  refreshWork,
  saveWork,
  visibleRule,
  type WorkState
} from './work-mode'

// Only catalogued decisions leave this function. Never persist an input excerpt.
const topics: [string, RegExp, string][] = [
  ['中文回复', /中文(?:回答|回复|沟通|输出)|用中文|reply in chinese/i, '使用中文回复。'],
  [
    '简洁回复',
    /简短|简洁|别啰嗦|精简|只说结论|concise|keep it short/i,
    '先说结论，简短列出必要依据。'
  ],
  [
    '浏览器验收',
    /浏览器.{0,8}(?:实测|验收|验证|回归|测试)|(?:用|打开)浏览器|browser test/i,
    '从浏览器真实入口验证交互并记录实际结果。'
  ],
  [
    '界面证据',
    /附上?截图|提供截图|截图(?:验收|对比|证明|给我)|给我截图|include screenshots/i,
    '界面改动附带可复核的脱敏截图。'
  ],
  [
    '后台操作',
    /后台(?:操作|运行|验证)|不要抢焦点|别抢焦点|不抢焦点|background only/i,
    '采用后台操作，避免抢占用户焦点。'
  ],
  [
    '工作区交付',
    /子工作区|子区.{0,10}主区|合回主区|独立工作树|独立 worktree/i,
    '在隔离工作区完成验证，再按授权同步到实际主区。'
  ],
  [
    '代码提交',
    /不要(?:自动)?(?:推送|提交)|禁止(?:推送|提交)|不允许推送|do not push|no push/i,
    '提交或推送前确认用户已明确授权。'
  ],
  [
    '复现与回归',
    /先复现|根因|回归测试|先定位|reproduce first/i,
    '修复前复现并定位根因，修复后回归。'
  ],
  [
    '原始资料',
    /官方文档|一手资料|原始依据|原始来源|primary sources/i,
    '优先核查官方文档和原始依据，区分事实与推断。'
  ],
  ['组件复用', /复用.{0,8}组件|沿用.{0,8}组件|不要重复造轮子/i, '先检查并复用项目已有组件。'],
  ['框架选型', /(?:首选|默认使用|统一用|优先使用)\s*Vue\s*3/i, '新前端项目兼容时优先使用 Vue 3。'],
  [
    '样式管理',
    /(?:使用|复用|沿用).{0,5}(?:主题变量|设计令牌|设计 token)/i,
    '优先复用已有主题变量与设计令牌。'
  ],
  [
    '先确认范围',
    /(?:先|提前).{0,5}确认.{0,6}(?:范围|影响面)|(?:共享组件|全局样式).{0,12}先确认/i,
    '改动共享组件或跨页面行为时先确认影响范围。'
  ],
  ['包管理器', /(?:使用|改用|用|选择|统一|use)\s*pnpm/i, '遵循项目锁文件，兼容时使用 pnpm。'],
  [
    '交付安装包',
    /打包.{0,8}dmg|交付.{0,8}dmg|生成.{0,8}dmg/i,
    'macOS 交付时构建 DMG 并验证挂载和签名。'
  ],
  [
    '真实接口',
    /真实接口|实际接口|接口回读|不能只看.{0,6}mock/i,
    '使用授权的真实接口核对契约和回读结果，标明模拟范围。'
  ],
  [
    '输入交互',
    /回车|快捷键|误发送|按键冲突/i,
    '分别验证确认、发送、排队及输入法组合态的按键路径。'
  ],
  [
    '视觉还原',
    /视觉还原|还原设计稿|按设计稿|间距又|对齐又/i,
    '对照设计稿检查布局、间距和多尺寸视觉效果。'
  ]
]
for (const tool of [
  'Playwright',
  'Vitest',
  'Jest',
  'pytest',
  'Docker',
  'TypeScript',
  'SwiftUI',
  'React',
  'Tailwind',
  'Ego Lite',
  'Figma',
  'GitHub',
  'Obsidian'
]) {
  topics.push([
    `${tool} 选用`,
    new RegExp(
      `(?:优先|默认|统一|倾向|习惯|首选|prefer|always use)(?:使用|用|选择)?\\s*${tool}\\b`,
      'i'
    ),
    `在任务适用且与项目约束兼容时优先使用 ${tool}。`
  ])
}
const sensitive =
  /密钥|密码|凭证|私钥|身份证|手机号|银行卡|住址|保密|token|secret|password|api[-_ ]?key|authorization|bearer|cookie|sk-|https?:|@|[\d -]{8,}|[A-Za-z0-9+/=_-]{24,}/i
const quoted =
  /[“”‘’「」『』`"'<>]|转述|对方说|引用|原文如下|日志[:：]|(?:assistant|user|system|tool|error|output)\s*[:：]|=== TASK ===|\[Agent mail/i
const once = /仅此|只这次|本次|这一次|这次|临时|仅限今天|just this|this time|only once/i
const digest = (input: string) => createHash('sha256').update(input).digest('hex').slice(0, 20)

export function observe(
  state: WorkState,
  workspace: string,
  session: string,
  id: string,
  time: number,
  body: AgentJournalMessageItem
): void {
  const typed = body.typedBy
  if (
    !workspace ||
    body.kind !== 'message' ||
    body.role !== 'user' ||
    body.origin ||
    body.from ||
    body.command ||
    body.sentAs ||
    body.quoted?.length ||
    body.memorySource ||
    body.connectorDelivery ||
    body.asker ||
    body.carriedAskers ||
    body.carriedCards ||
    !(typed?.by === 'host' || (typed?.by === 'device' && typed.own === true))
  ) {
    return
  }
  const [block] = body.blocks
  if (
    body.blocks.length !== 1 ||
    block?.type !== 'text' ||
    block.providerFrame ||
    block.failure ||
    typeof block.text !== 'string'
  ) {
    return
  }
  const input = block.text.trim()
  if (
    !input ||
    input.length > 500 ||
    input.startsWith('/') ||
    quoted.test(input) ||
    sensitive.test(input) ||
    once.test(input)
  ) {
    return
  }
  const key = digest(JSON.stringify([session, id]))
  const clauses = input.split(/[。！？!?；;\n]/)
  for (const [topic, pattern, decision] of topics) {
    const clause = clauses.find((line) => pattern.test(line))
    if (!clause) {
      continue
    }
    const kind = isCorrection(clause) ? 'correct' : 'learn'
    if (!state.modes[kind]) {
      continue
    }
    if (
      kind === 'learn' &&
      !/请|需要|必须|默认|以后|习惯|要求|记得|倾向|首选|优先|坚持|每次|统一|始终|都要|使用|务必|禁止|不要|always|prefer|please|use /i.test(
        clause
      )
    ) {
      continue
    }
    if (
      /(?:不要|不用|不需要|无需|禁止|别用|别再|不用再|do not|never).{0,5}(?:用中文|中文|简洁|截图|浏览器|pnpm|后台|复现|真实接口|子工作区|回归|复用|打包)/i.test(
        clause
      )
    ) {
      continue
    }
    const ruleId = digest(JSON.stringify([workspace, kind, topic]))
    let rule = state.rules.find((item) => item.id === ruleId)
    if (!rule) {
      rule = {
        id: ruleId,
        topic,
        workspace,
        kind,
        state: 'pending',
        global: false,
        text: kind === 'correct' ? `${decision}${correctionPlan}` : decision,
        sources: []
      }
      state.rules.push(rule)
    }
    if (rule.sources.length < 12 && !rule.sources.some((item) => item.key === key)) {
      rule.sources.push({ key, chat: digest(session).slice(0, 8), time })
    }
  }
}

function journalFile() {
  return join(getAppEnvironment().getPath('userData'), 'agent-session-domain.db')
}
async function readPage(state: WorkState) {
  const { rows, retries } = await dataTask('readSubmissions', [
    journalFile(),
    { cursor: state.cursor, pending: state.pending }
  ])
  const pending = new Set<number>()
  for (const row of [...retries, ...rows]) {
    if (row.dispatch_state === 'pending' && pending.size < 256) {
      pending.add(Number(row.position))
    }
    if (typeof row.payload === 'string' && typeof row.workspace_id === 'string') {
      try {
        observe(
          state,
          row.workspace_id,
          String(row.session_id),
          String(row.message_id),
          Number(row.submitted_at),
          JSON.parse(row.payload).body
        )
      } catch {
        continue
      }
    }
  }
  state.pending = [...pending]
  if (rows.length) {
    state.cursor = Number(rows.at(-1)!.position)
  }
  return rows.length === 128
}

let more: ReturnType<typeof setTimeout> | undefined
async function scan(state: WorkState): Promise<boolean> {
  if (!state.modes.learn && !state.modes.correct) {
    return true
  }
  try {
    const cursor = state.cursor
    const previous = state.pending?.length ?? 0
    const full = await readPage(state)
    if (cursor !== state.cursor || previous !== state.pending?.length) {
      await saveWork(state)
    }
    if (full && !more) {
      more = setTimeout(() => {
        more = undefined
        scanHistory()
      }, 100)
    }
    return true
  } catch {
    return false
  }
}
let queue = Promise.resolve()
export function reviewWork(change?: WorkChange): Promise<WorkReview> {
  const result = queue.then(() => applyReview(change))
  queue = result.then(
    () => {},
    () => {}
  )
  return result
}
function scanHistory() {
  void reviewWork().catch(() => {})
}
async function applyReview(change?: WorkChange): Promise<WorkReview> {
  await refreshWork()
  const state = loadWork()
  if (change && 'mode' in change) {
    if (!Object.hasOwn(modeDefaults, change.mode) || typeof change.enabled !== 'boolean') {
      throw new Error('Invalid mode')
    }
    if (
      change.enabled &&
      !state.modes.learn &&
      !state.modes.correct &&
      (change.mode === 'correct' || change.mode === 'learn')
    ) {
      state.cursor = await dataTask('lastSubmission', [journalFile()])
      state.pending = []
    }
    state.modes[change.mode] = change.enabled
    await saveWork(state)
  } else if (change && 'id' in change) {
    const rule = state.rules.find((item) => item.id === change.id && visibleRule(item))
    const text = change.text.trim()
    if (
      !rule ||
      !['pending', 'active', 'disabled', 'rejected'].includes(change.state) ||
      !text ||
      text.length > 1000 ||
      sensitive.test(text) ||
      typeof change.global !== 'boolean'
    ) {
      throw new Error('Invalid rule')
    }
    Object.assign(rule, { text, state: change.state, global: change.global })
    await saveWork(state)
  } else if (change && 'scan' in change) {
    state.cursor = 0
  }
  const available = await scan(state)
  return {
    modes: state.modes,
    rules: state.rules.filter(visibleRule),
    historyUnavailable: !available
  }
}

export function startLearning(): () => void {
  const initial = setTimeout(scanHistory, 3000)
  let fallback: NodeJS.Timeout | undefined
  function retry(delay = 60000) {
    fallback = setTimeout(() => {
      scanHistory()
      retry(Math.min(delay * 2, 900000))
    }, delay).unref()
  }
  let pending: ReturnType<typeof setTimeout> | undefined
  let watcher: FSWatcher | undefined
  try {
    watcher = watch(getAppEnvironment().getPath('userData'), { persistent: false }, (_, name) => {
      if (
        !pending &&
        (name === 'agent-session-domain.db' ||
          name === 'agent-session-domain.db-wal' ||
          name === 'agent-session-domain.db-journal')
      ) {
        pending = setTimeout(() => {
          pending = undefined
          scanHistory()
        }, 1500)
      }
    })
    watcher.once('error', () => {
      watcher?.close()
      retry()
    })
  } catch {
    retry()
  }
  return () => {
    watcher?.close()
    clearTimeout(pending)
    clearTimeout(initial)
    clearTimeout(fallback)
    clearTimeout(more)
  }
}

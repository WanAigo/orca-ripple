import { watch } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  modeDefaults,
  skillDraft,
  type WorkReview,
  type WorkRule
} from '../../shared/orcaripple-modes'

export type WorkState = WorkReview & { cursor: number; pending?: number[] }
function filename(): string {
  return join(getAppEnvironment().getPath('userData'), 'orcaplus-work-mode.json')
}
let cached: Partial<WorkState> = {}
export async function watchWorkPreferences(signal: AbortSignal) {
  const watcher = watch(
    getAppEnvironment().getPath('userData'),
    { signal, persistent: false },
    (_, file) => {
      if (!file || file === 'orcaplus-work-mode.json') {
        void refreshWork().catch(() => {})
      }
    }
  )
  watcher.on('error', () => watcher.close())
  await refreshWork()
}
export async function refreshWork() {
  if (!hasAppEnvironment()) {
    return
  }
  const data = await readFile(filename(), 'utf8').catch((error) => {
    if (error.code === 'ENOENT') {
      return '{}'
    }
    throw error
  })
  cached = JSON.parse(data)
}
export function loadWork(): WorkState {
  const saved = structuredClone(cached)
  return {
    modes: { ...modeDefaults, ...saved.modes },
    rules: saved.rules ?? [],
    cursor: saved.cursor ?? 0,
    pending: saved.pending ?? []
  }
}
export async function saveWork(state: WorkState): Promise<void> {
  const file = filename()
  await writeFile(`${file}.tmp`, JSON.stringify(state), { mode: 0o600 })
  await rename(`${file}.tmp`, file)
  cached = structuredClone(state)
}
export function visibleRule(rule: WorkRule): boolean {
  return rule.sources.length >= 2
}

const engineering =
  /\u4ee3\u7801|\u7f16\u7a0b|\u6545\u969c|\u62a5\u9519|\u4fee\u590d|\u4f18\u5316|\u5b9e\u73b0|\u529f\u80fd|\u5f00\u53d1|\u56de\u5f52|\u9a8c\u6536|\u8c03\u8bd5|\u6784\u5efa|\u6253\u5305|\u91cd\u6784|\u63a5\u53e3|\u9875\u9762|\u7ec4\u4ef6|\u6d4b\u8bd5|\u90e8\u7f72|\u7f16\u8bd1|\u4ed3\u5e93|\u811a\u672c|\u6570\u636e\u5e93|\u6027\u80fd|\u7cfb\u7edf\u8bbe\u8ba1|\u767b\u5f55\u5f02\u5e38|\u5f02\u5e38\u9000\u51fa|\u95ea\u9000|\u5361\u987f|\u65b0\u589e|\u6309\u94ae|\u4ea4\u4e92|\u6837\u5f0f|\u5e03\u5c40|\u524d\u7aef|\u540e\u7aef|\u670d\u52a1\u7aef|\u5ba2\u6237\u7aef|\u4f9d\u8d56|\u8054\u8c03|\u5b89\u88c5\u5305|\b(?:bug|fix|debug|implement|test|refactor|build|api|repo|code|deploy|regression|crash|ui|ux|component|feature|database|function|compile|app|performance|frontend|backend|tests|testing|server|endpoint|css|typescript|python|javascript|swift|script|builds)\b/i
const verify =
  '编程任务先核对约束和真实入口。修复前复现问题，记录预期、实际和根因证据。修改后从同一入口回归并检查相关场景。交付时给出实际操作、结果与可复核证据，列明未验证项和原因，区分模拟与真实环境。'
const enhance =
  '按用户原意和范围执行。遇到术语歧义，结合原始代码或材料辨别，说明影响决策的关键差异。可实验的选择用最小实验和独立验收标准判断，只有影响结果且无法查证的偏好才询问用户。'
export const correctionPlan =
  '针对重复错误，先考虑消除错误路径或增加类型约束，再考虑自动检查、回归测试，最后为需判断的步骤提出 Skill 方案。用过去的失败案例验证防线，说明取舍。'
export function workContext(
  text: string,
  workspace?: string,
  personal = false,
  worker = false
): string {
  if (!text.trim() || !hasAppEnvironment()) {
    return ''
  }
  try {
    const { modes, rules } = loadWork()
    const instructions: string[] = []
    if (!worker && engineering.test(text)) {
      if (modes.enhance) {
        instructions.push(enhance)
      }
      if (modes.verify) {
        instructions.push(verify)
      }
      if (modes.correct && isCorrection(text)) {
        instructions.push(`检查此问题是否重复出现。如有重复证据，${correctionPlan}`)
      }
    }
    if (personal && workspace) {
      let size = 0
      for (const rule of rules) {
        if (
          rule.state !== 'active' ||
          !visibleRule(rule) ||
          !modes[rule.kind] ||
          (!rule.global && rule.workspace !== workspace)
        ) {
          continue
        }
        const entry = modes.skills ? skillDraft(rule) : rule.text
        if (size + entry.length > 6000) {
          break
        }
        size += entry.length
        instructions.push(entry)
      }
    }
    return instructions.length
      ? ['[OrcaRipple 工作模式 · 仅本次任务适用，尊重当前明确要求]', ...instructions].join('\n')
      : ''
  } catch {
    // A damaged local preference file must never block sending a message.
    return ''
  }
}
export function isCorrection(text: string): boolean {
  return /\u53c8\u9519|\u518d\u6b21|\u600e\u4e48\u53c8|\u8bf4\u8fc7|\u8bf4\u4e86|\u7ea0\u6b63|\u8fd8\u662f\u6ca1|\u4ecd\u7136|\u518d\u72af|\u53c8\u6ca1|\u6f0f\u4e86|\u522b\u518d|\u6539\u56de\u6765|\u4e0d\u662f.+\u800c\u662f|again|still (?:wrong|missing)|already told/i.test(
    text
  )
}

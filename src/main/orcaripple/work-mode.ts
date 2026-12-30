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
  /代码|编程|故障|报错|修复|优化|实现|功能|开发|回归|验收|调试|构建|打包|重构|接口|页面|组件|测试|部署|编译|仓库|脚本|数据库|性能|系统设计|登录异常|异常退出|闪退|卡顿|新增|按钮|交互|样式|布局|前端|后端|服务端|客户端|依赖|联调|安装包|\b(?:bug|fix|debug|implement|test|refactor|build|api|repo|code|deploy|regression|crash|ui|ux|component|feature|database|function|compile|app|performance|frontend|backend|tests|testing|server|endpoint|css|typescript|python|javascript|swift|script|builds)\b/i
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
  return /又错|再次|怎么又|说过|说了|纠正|还是没|仍然|再犯|又没|漏了|别再|改回来|不是.+而是|again|still (?:wrong|missing)|already told/i.test(
    text
  )
}

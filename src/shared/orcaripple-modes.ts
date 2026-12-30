export const modeDefaults = {
  enhance: true,
  verify: true,
  correct: true,
  learn: true,
  skills: true
}
export type WorkModes = typeof modeDefaults
export type RuleState = 'pending' | 'active' | 'disabled' | 'rejected'
export type WorkRule = {
  id: string
  topic: string
  workspace: string
  kind: 'correct' | 'learn'
  state: RuleState
  text: string
  global: boolean
  sources: { key: string; chat: string; time: number }[]
}
export type WorkReview = { modes: WorkModes; rules: WorkRule[]; historyUnavailable?: boolean }
export type WorkChange =
  | { mode: keyof WorkModes; enabled: boolean }
  | { id: string; state: RuleState; text: string; global: boolean }
  | { scan: true }
export type WorkModeApi = {
  review: (change?: WorkChange) => Promise<WorkReview>
}
export function skillDraft(rule: WorkRule): string {
  return [
    '---',
    `name: orcaripple-${rule.id}`,
    `description: "处理${rule.topic}相关任务时遵循已审核的工作约定。"`,
    '---',
    `# ${rule.topic}`,
    '',
    rule.text,
    '',
    '仅在当前任务涉及此约定时使用。若与用户本次明确要求冲突，以本次要求为准。'
  ].join('\n')
}

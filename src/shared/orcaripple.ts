import type { NativeChatMessage } from './native-chat/native-chat-types'

export type Mode = 'predict' | 'enhance'
export type Model = { follow: boolean; url: string; name: string; hasKey: boolean }
export type Options = { rounds: number; rule: string }
export type EnhancementOptions = { messageCount: number | 'smart'; rule: string }
export const maxCandidates = 10
export const maxContextItems = 20
export function candidateKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .replace(/[，。！？、,.!?]+$/u, '')
}
export function candidateCount(value?: number): number {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= maxCandidates
    ? value
    : 5
}
export type Preferences = Options & {
  candidateCount?: number
  smartEnhance?: boolean
  enabled: boolean
  rules: { id: string; name: string; text: string }[]
  predict: Model
  enhance: Model
}
export const defaults: Preferences = {
  enabled: true,
  candidateCount: candidateCount(),
  rounds: 5,
  rule: '',
  rules: [],
  predict: { follow: true, url: '', name: '', hasKey: false },
  enhance: { follow: true, url: '', name: '', hasKey: false }
}
export type WritingTemplate = { id: string; name: string; text: string }
export type Request = {
  strategy?: string
  clarification?: string
  id: string
  mode: Mode
  model: string
  draft: string
  benchmark?: Mode | 'follow'
  previous?: string
  rule: string
  context: Round[] | ContextMessage[]
}
export type WritingApi = {
  templates(): Promise<WritingTemplate[]>
  updateTemplate(template: WritingTemplate, remove: boolean): Promise<WritingTemplate[]>
  load(): Promise<Preferences>
  save(settings: Preferences, keys: Partial<Record<Mode, string>>): Promise<Preferences>
  generate(request: Request, progress?: (values: string[]) => void): Promise<string[]>
  cancel(id: string): void
}
type Round = { question: string; answer: string }
type ContextMessage = { role: 'user' | 'assistant'; text: string }

function* dialogue(messages: readonly NativeChatMessage[]): Generator<ContextMessage> {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue
    }
    const text = message.blocks
      .flatMap((block) =>
        block.type === 'text' && !block.providerFrame && !block.failure ? [block.text] : []
      )
      .join('\n')
      .trim()
    yield { role: message.role, text: text.slice(0, 2000) }
  }
}

export function recentMessages(messages: readonly NativeChatMessage[]): ContextMessage[] {
  const result: ContextMessage[] = []
  for (const message of dialogue(messages)) {
    if (message.text) {
      result.unshift(message)
      if (result.length === maxContextItems) {
        break
      }
    }
  }
  return result
}

export function recentRounds(messages: readonly NativeChatMessage[], limit: number): Round[] {
  const pairs: Round[] = []
  let answer = ''
  if (!limit) {
    return pairs
  }
  for (const { role, text } of dialogue(messages)) {
    if (role === 'assistant') {
      if (text) {
        answer = `${text}\n${answer}`.trim().slice(0, 2000)
      }
    } else {
      if (answer && text) {
        pairs.unshift({ question: text, answer })
        if (pairs.length === limit) {
          break
        }
      }
      answer = ''
    }
  }
  return pairs
}

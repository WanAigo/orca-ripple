import type { NativeChatMessage } from './native-chat/native-chat-types'

export type Mode = 'predict' | 'enhance'
export type Model = { follow: boolean; url: string; name: string; hasKey: boolean }
export type Options = { rounds: number; rule: string }
export type Preferences = Options & {
  smartEnhance?: boolean
  enabled: boolean
  rules: { id: string; name: string; text: string }[]
  predict: Model
  enhance: Model
}
export const defaults: Preferences = {
  enabled: true,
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
  context: { question: string; answer: string }[]
}
export type WritingApi = {
  templates(): Promise<WritingTemplate[]>
  updateTemplate(template: WritingTemplate, remove: boolean): Promise<WritingTemplate[]>
  load(): Promise<Preferences>
  save(settings: Preferences, keys: Partial<Record<Mode, string>>): Promise<Preferences>
  generate(request: Request, progress?: (values: string[]) => void): Promise<string[]>
  cancel(id: string): void
}
export function recentRounds(
  messages: readonly NativeChatMessage[],
  limit: number
): Request['context'] {
  const pairs: Request['context'] = []
  let answer = ''
  for (let i = messages.length - 1; i >= 0 && pairs.length < limit; i--) {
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
    if (message.role === 'assistant') {
      if (text) {
        answer = `${text}\n${answer}`.trim().slice(0, 2000)
      }
    } else {
      if (answer && text) {
        pairs.unshift({ question: text.slice(0, 2000), answer })
      }
      answer = ''
    }
  }
  return pairs
}

import { candidateCount, candidateKey } from '../../shared/orcaripple'

export type Stream = (prefix: string) => void
export function candidates(raw: string, draft: string, count?: number): string[] {
  const text = raw.trimStart().replace(/^```(?:json|text)?\s*\n?/, '')
  const items: string[] = []
  if (text.startsWith('[')) {
    // Only decode quoted array strings, including a still-open last candidate.
    for (const match of text.matchAll(/"((?:[^"\\]|\\.)*)(?:"|$)/g)) {
      try {
        items.push(JSON.parse(`"${match[1]}"`))
      } catch {
        break
      }
    }
  } else if (text && !text.startsWith('`')) {
    items.push(...text.split('\n').map((s) => s.replace(/^\s*(?:[-*]|\d+[.、])\s*/, '')))
  }
  const unique = new Map<string, string>()
  for (const item of items) {
    const suffix = item.startsWith(draft) ? item.slice(draft.length) : item
    const key = candidateKey(suffix)
    if (key && suffix.length <= 300 && !draft.startsWith(suffix) && !unique.has(key)) {
      unique.set(key, suffix)
    }
  }
  return [...unique.values()].slice(0, candidateCount(count))
}
export async function readStream(response: Response, stream: Stream): Promise<string> {
  if (!response.body) {
    throw new Error('Empty model response')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let output = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += value ?? ''
      const lines = buffer.split(/\r?\n/)
      buffer = done ? '' : (lines.pop() ?? '')
      for (const line of lines) {
        if (!line.startsWith('data:')) {
          continue
        }
        const data = line.slice(5).trim()
        if (!data) {
          continue
        }
        if (data === '[DONE]') {
          return output
        }
        const event = JSON.parse(data)
        if (event.error) {
          throw new Error('Stream failed')
        }
        const text = event.choices?.[0]?.delta?.content
        if (typeof text === 'string' && text) {
          output += text
          if (output.length > 64000) {
            throw new Error('Response too large')
          }
          stream(output)
        }
      }
      if (done) {
        return output
      }
    }
  } finally {
    await reader.cancel()
  }
}

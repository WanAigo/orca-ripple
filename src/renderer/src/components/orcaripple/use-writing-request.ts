import { useEffect, useMemo, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import {
  defaults,
  recentMessages,
  recentRounds,
  type EnhancementOptions,
  type Preferences,
  type Request
} from '../../../../shared/orcaripple'

export function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>()
  useEffect(() => {
    let revision = 0
    const reload = () => {
      revision += 1
      const request = revision
      void window.api?.writing?.load().then((value) => {
        if (request === revision) {
          setPrefs(value)
        }
      })
    }
    reload()
    window.addEventListener('orcaripple-settings', reload)
    return () => {
      revision += 1
      window.removeEventListener('orcaripple-settings', reload)
    }
  }, [])
  return prefs
}

function enhancementHistory(
  history: ReturnType<typeof recentMessages>,
  rounds: number,
  count: EnhancementOptions['messageCount']
) {
  if (count !== 'smart') {
    return history.slice(Math.max(0, history.length - count))
  }
  let start = history.length
  let remaining = rounds
  while (start > 0 && remaining > 0) {
    start--
    if (history[start]?.role === 'user') {
      remaining--
    }
  }
  return history.slice(start)
}

export function useWritingRequest(
  messages: readonly NativeChatMessage[] | undefined,
  prefs: Preferences | undefined,
  model: string,
  draft: string
) {
  const rounds = prefs?.rounds ?? defaults.rounds
  const history = useMemo(() => recentMessages(messages ?? []), [messages])
  const context = useMemo(() => recentRounds(messages ?? [], rounds), [messages, rounds])
  const contextVersion = useMemo(() => JSON.stringify(context), [context])
  const createRequest = useLatestHandler(
    (mode: Request['mode'], options?: EnhancementOptions): Request => ({
      mode,
      id: createNonSecureContextUuid(),
      model,
      draft,
      rule: options?.rule ?? prefs?.rule ?? '',
      context:
        mode === 'predict'
          ? context
          : enhancementHistory(history, rounds, options?.messageCount ?? 'smart')
    })
  )
  return { createRequest, contextVersion, messageCount: history.length }
}

import { useWritingFocus } from './use-writing-focus'
import { flushSync } from 'react-dom'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { nativeChatSendShortcut } from '../../../../shared/native-chat/input/composer/native-chat-send-shortcut'
import type { AgentSessionPromptSuggestion } from '../../../../shared/agent-session/agent-session-wire'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  recentRounds,
  type Options,
  type Preferences,
  type Request
} from '../../../../shared/orcaripple'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { NativeChatComposerFieldProps } from '../native-chat/native-chat-composer-field-props'
import { useLatestHandler } from '@/lib/use-latest-handler'

export type WritingSource = {
  messages: readonly NativeChatMessage[]
  native?: AgentSessionPromptSuggestion | null
  visible: boolean
  localCodex: boolean
  busy: boolean
  lock: (busy: boolean) => void
  replace: (value: string) => void
}
export function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>()
  useEffect(() => {
    let live = true
    const reload = () => {
      void window.api?.writing?.load().then((value) => {
        if (live) {
          setPrefs(value)
        }
      })
    }
    reload()
    window.addEventListener('orcaripple-settings', reload)
    return () => {
      live = false
      window.removeEventListener('orcaripple-settings', reload)
    }
  }, [])
  return prefs
}

let lastLocalModel = ''
export function currentWritingModel(): string {
  return lastLocalModel
}

type Version = { request: Request; value: string; basis?: string; question?: string }
export function useWriting(
  source: WritingSource | undefined,
  scope: string,
  draft: string,
  ref: NativeChatComposerFieldProps['textareaRef'],
  sessionOptionsSnapshot: NativeChatComposerFieldProps['sessionOptionsSnapshot'],
  onSend: NativeChatComposerFieldProps['onSend'],
  alternateSend: NativeChatComposerFieldProps['alternateSend'],
  available: boolean
) {
  const modelOption = sessionOptionsSnapshot.find((option) => option.category === 'model')?.kind
  const model =
    modelOption?.type === 'select'
      ? modelOption.currentValue || modelOption.reportedValue || ''
      : ''
  const prefs = usePreferences()
  const [menuOpen, setMenuOpen] = useState(false)
  const [composing, setComposing] = useState(false)
  const { focused, editingMiddle, inspect, blur } = useWritingFocus(ref)
  const [candidates, setCandidates] = useState<string[]>([])
  const [nativePosition, setNativePosition] = useState<number>()
  const [index, setIndex] = useState(0)
  const [preview, setPreview] = useState<Version>()
  const [version, setVersion] = useState<Version>()
  const [feedback, setFeedback] = useState('')
  const [predicting, setPredicting] = useState(false)
  const [paused, setPaused] = useState<{ draft: string; accepted?: boolean }>()
  const prediction = useRef('')
  const enhancement = useRef('')
  const active = !!source?.visible
  const selected = source?.localCodex ? model : ''
  const configuration = useMemo(() => JSON.stringify({ ...prefs, enabled: undefined }), [prefs])
  const messages = source?.messages
  const rounds = prefs?.rounds ?? 5
  const context = useMemo(
    () => (active && messages ? recentRounds(messages, rounds) : []),
    [active, messages, rounds]
  )
  const contextVersion = useMemo(() => JSON.stringify(context), [context])
  const cache = useRef<string[]>([])
  useLayoutEffect(() => {
    if (active) {
      lastLocalModel = selected
    }
    cache.current = []
  }, [active, scope, selected, model, prefs, contextVersion])
  const nativeId = source?.native?.id
  const [nativeModel, setNativeModel] = useState({
    scope,
    nativeId,
    model,
    pending: !!source?.native?.pending
  })
  if (nativeModel.scope !== scope || nativeModel.nativeId !== nativeId) {
    const previous = nativeModel
    const continuing =
      previous.scope === scope && previous.pending && nativeId && !source?.native?.pending
    setNativeModel({
      scope,
      nativeId,
      model: continuing ? previous.model : model,
      pending: !!source?.native?.pending
    })
  }
  const nativeText = nativeModel.model === model ? source?.native?.text : undefined
  const nativeSuffix = nativeText?.startsWith(draft) ? nativeText.slice(draft.length) : ''
  const dismiss = useLatestHandler(() => {
    if (prediction.current) {
      window.api.writing?.cancel(prediction.current)
    }
    prediction.current = ''
    setCandidates([])
    setIndex(0)
    setPredicting(false)
    setFeedback('')
  })
  const cancelEnhancement = useLatestHandler(() => {
    if (enhancement.current) {
      window.api.writing?.cancel(enhancement.current)
      enhancement.current = ''
      source?.lock(false)
    }
  })
  useLayoutEffect(() => {
    setPreview(undefined)
    setVersion(undefined)
    setMenuOpen(false)
    setPaused(undefined)
    setComposing(false)
    return () => {
      cancelEnhancement()
      dismiss()
    }
  }, [scope, active, selected, model, configuration, cancelEnhancement, dismiss])
  useLayoutEffect(() => {
    setPreview(undefined)
    setVersion((current) => (current?.value === draft ? current : undefined))
    setPaused((current) => (current?.draft === draft ? current : undefined))
    inspect()
    return () => {
      dismiss()
      cancelEnhancement()
    }
  }, [draft, inspect, dismiss, cancelEnhancement])
  const createRequest = useLatestHandler((mode: Request['mode'], options: Options): Request => ({
    mode,
    id: createNonSecureContextUuid(),
    model: selected,
    draft,
    rule: options.rule,
    context: options.rounds === rounds ? context : recentRounds(messages ?? [], options.rounds)
  }))
  const busy = source?.busy ?? false
  const eligible = active && available && !composing && !!draft.trim() && !busy
  const predict = eligible && paused?.draft !== draft && !version
  useLayoutEffect(() => {
    if (predict && nativeSuffix) {
      setNativePosition((current) => Math.min(current ?? candidates.length, candidates.length))
    } else {
      setNativePosition(undefined)
    }
  }, [predict, nativeSuffix, candidates.length, draft])
  useLayoutEffect(() => {
    if (!predict || !prefs?.enabled || !window.api.writing) {
      return
    }
    const matches = cache.current
      .filter((text) => text.startsWith(draft) && text.length > draft.length)
      .map((text) => text.slice(draft.length))
      .slice(0, 3)
    if (matches.length === 3) {
      setCandidates(matches)
      setIndex(0)
      return dismiss
    }
    const timer = window.setTimeout(() => {
      if (!window.api.writing || enhancement.current || ref.current?.value !== draft) {
        return
      }
      if (prefs.predict.follow && !selected) {
        setFeedback('当前会话无法跟随，请设置预判模型')
        return
      }
      const request = createRequest('predict', prefs)
      prediction.current = request.id
      setPredicting(true)
      void window.api.writing
        .generate(request, (values) => {
          if (prediction.current !== request.id || !values.length) {
            return
          }
          setCandidates(values)
          // Earlier array entries are complete once the next entry starts streaming.
          if (values.length > 1) {
            cache.current = [
              ...new Set([...values.slice(0, -1).map((text) => draft + text), ...cache.current])
            ].slice(0, 12)
          }
        })
        .then((values) => {
          if (prediction.current !== request.id) {
            return
          }
          prediction.current = ''
          setPredicting(false)
          setCandidates(values)
          if (!values.length) {
            setFeedback('暂无可用续写')
          }
          cache.current = [
            ...new Set([...values.map((text) => draft + text), ...cache.current])
          ].slice(0, 12)
        })
        .catch(() => {
          if (prediction.current === request.id) {
            prediction.current = ''
            setPredicting(false)
            setCandidates([])
            setFeedback('预判不可用，请检查模型设置')
          }
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      dismiss()
    }
  }, [predict, scope, model, selected, prefs, contextVersion, draft, createRequest, dismiss, ref])
  const combined = candidates.slice()
  if (nativeSuffix && nativePosition !== undefined) {
    const duplicate = combined.indexOf(nativeSuffix)
    if (duplicate === -1) {
      combined.splice(nativePosition, 0, nativeSuffix)
    } else if (duplicate > nativePosition) {
      combined.splice(duplicate, 1)
      combined.splice(nativePosition, 0, nativeSuffix)
    }
  }
  const options =
    focused && predict && !editingMiddle
      ? combined
          .filter(
            (text, position) =>
              text.trim() && combined.findIndex((item) => item.trim() === text.trim()) === position
          )
          .slice(0, 3)
      : []
  const selectedIndex = Math.min(index, Math.max(0, options.length - 1))
  const suffix = options[selectedIndex]
  const shortcut = useAppStoreKey('settings', nativeChatSendShortcut)
  const send = useLatestHandler(onSend)
  // Delay only a send that would queue. A second press can then steer the same draft
  // without first creating a queued message or retracting one from history.
  const pendingEnter = useRef<{ draft: string; timer: number } | undefined>(undefined)
  const clearEnter = useLatestHandler(() => {
    window.clearTimeout(pendingEnter.current?.timer)
    pendingEnter.current = undefined
  })
  useLayoutEffect(() => clearEnter, [scope, active, available, composing, model, clearEnter])
  useLayoutEffect(() => {
    if (pendingEnter.current?.draft !== draft) {
      clearEnter()
    }
  }, [draft, clearEnter])
  function armQueuedSend() {
    clearEnter()
    const timer = window.setTimeout(() => {
      pendingEnter.current = undefined
      if (ref.current?.value === draft && ref.current.contains?.(document.activeElement)) {
        send()
      }
    }, 300)
    pendingEnter.current = { draft, timer }
  }
  function replace(text: string): void {
    setPaused({ draft: text })
    source?.replace(text)
    requestAnimationFrame(() => {
      if (ref.current?.value === text && document.activeElement === document.body) {
        ref.current.focus()
        ref.current.setSelectionRange(text.length, text.length)
      }
    })
  }
  function acceptPreview() {
    if (preview && eligible && ref.current?.value === draft) {
      setPreview(undefined)
      setVersion(preview)
      replace(preview.value)
    }
  }
  function keyDown(event: KeyboardEvent): boolean {
    const editor = ref.current
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      composing
    ) {
      clearEnter()
      return false
    }
    if (
      preview &&
      !event.shiftKey &&
      !event.altKey &&
      (event.key === 'Enter' || event.key === 'Escape')
    ) {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setPreview(undefined)
      } else if (!event.repeat) {
        acceptPreview()
      }
      return true
    }
    if (event.key === 'Enter' && eligible && !event.altKey && !event.shiftKey) {
      const modified = event.ctrlKey || (navigator.userAgent.includes('Mac') && event.metaKey)
      const pending = pendingEnter.current
      const direct = modified || pending?.draft === draft
      if (
        event.repeat ||
        direct ||
        (!suffix && !paused?.accepted && alternateSend === 'steer' && shortcut === 'enter')
      ) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) {
          clearEnter()
          dismiss()
          if (direct) {
            if (!editor || editor.value !== draft || editor.disabled) {
              return true
            }
            const atEnd =
              editor.selectionStart === draft.length && editor.selectionEnd === draft.length
            const completion = modified && atEnd ? (suffix ?? '') : ''
            const target = draft + completion
            if (completion) {
              flushSync(() => editor.insertText?.(completion))
              if (editor.value !== target) {
                return true
              }
            }
            setPaused({ draft: target })
            send(alternateSend === 'steer' ? { alternate: true } : undefined)
          } else {
            setPaused({ draft })
            armQueuedSend()
          }
        }
        return true
      }
    }
    if (event.key !== 'Meta' && event.key !== 'Control') {
      clearEnter()
    }
    if (event.metaKey || event.ctrlKey || event.altKey || (event.shiftKey && event.key !== 'Tab')) {
      return false
    }
    if (
      event.key === 'Escape' &&
      (suffix || predicting || feedback || (predict && (prefs?.enabled || source?.native?.pending)))
    ) {
      dismiss()
      setPaused({ draft })
    } else if (
      !suffix ||
      !editor ||
      editor.value !== draft ||
      editor.selectionStart !== draft.length ||
      editor.selectionEnd !== draft.length
    ) {
      return false
    } else if (event.key === 'Tab') {
      setIndex((selectedIndex + (event.shiftKey ? -1 : 1) + options.length) % options.length)
    } else if (event.key === 'Enter' && editor.insertText) {
      dismiss()
      setPaused({ draft: draft + suffix, accepted: true })
      editor.insertText(suffix)
    } else {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  async function enhance(
    options?: Options,
    strategy?: string,
    clarification?: string
  ): Promise<void> {
    if (
      !eligible ||
      !source ||
      !prefs ||
      !window.api.writing ||
      enhancement.current ||
      ref.current?.value !== draft
    ) {
      return
    }
    dismiss()
    setPaused({ draft })
    if (prefs.enhance.follow && !selected) {
      setFeedback('当前会话无法跟随，请设置增强模型')
      return
    }
    const prior = preview ?? version
    const request = prior
      ? {
          ...prior.request,
          id: createNonSecureContextUuid(),
          previous: prior.value,
          clarification: [prior.request.clarification, clarification]
            .filter(Boolean)
            .join('\n')
            .slice(-6000)
        }
      : { ...createRequest('enhance', options ?? prefs), strategy }
    enhancement.current = request.id
    source.lock(true)
    try {
      const [text, basis, question] = await window.api.writing.generate(request)
      if (enhancement.current === request.id && ref.current?.value === draft) {
        if (text) {
          setPreview({ request, value: text, basis, question })
        } else {
          setFeedback('增强失败，已保留草稿。请检查模型设置')
        }
      }
    } catch (error) {
      if (enhancement.current === request.id) {
        setFeedback(
          String(error).includes('超时')
            ? '增强超时，已保留草稿'
            : '增强失败，已保留草稿。请检查模型设置'
        )
      }
    }
    if (enhancement.current === request.id) {
      enhancement.current = ''
      source.lock(false)
    }
  }
  return {
    prefs,
    preview,
    acceptPreview,
    cancelPreview: () => setPreview(undefined),
    menuOpen,
    setMenuOpen,
    showControls: !!source && !!prefs,
    eligible,
    suffix,
    index: selectedIndex,
    options,
    select: (position: number) => {
      if (ref.current?.value === draft) {
        ref.current.focus()
        ref.current.setSelectionRange(draft.length, draft.length)
        setIndex(position)
      }
    },
    nativePending:
      focused &&
      !editingMiddle &&
      predict &&
      nativeModel.model === model &&
      !!source?.native?.pending,
    feedback: focused || paused?.draft === draft ? feedback : '',
    predicting: focused && !editingMiddle && predicting,
    busy,
    version,
    enhance,
    keyDown,
    inspect,
    setComposing,
    blur: () => {
      blur()
      clearEnter()
      setComposing(false)
    },
    restore: () => {
      if (version && !busy && version.value === draft) {
        setVersion(undefined)
        setFeedback('')
        replace(version.request.draft)
      }
    }
  }
}

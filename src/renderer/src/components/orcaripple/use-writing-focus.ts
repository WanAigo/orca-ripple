import { useLayoutEffect, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { NativeChatComposerFieldProps } from '../native-chat/native-chat-composer-field-props'

export function useWritingFocus(ref: NativeChatComposerFieldProps['textareaRef']) {
  const [focused, setFocused] = useState(false)
  const [editingMiddle, setEditingMiddle] = useState(false)
  const inspect = useLatestHandler(() => {
    const input = ref.current
    const inside = !!input?.contains?.(document.activeElement)
    setFocused(inside && document.hasFocus())
    setEditingMiddle(
      !!input &&
        inside &&
        (input.selectionStart !== input.value.length || input.selectionEnd !== input.value.length)
    )
  })
  useLayoutEffect(() => {
    const hide = () => setFocused(false)
    window.addEventListener('blur', hide)
    window.addEventListener('focus', inspect)
    return () => {
      window.removeEventListener('blur', hide)
      window.removeEventListener('focus', inspect)
    }
  }, [inspect])
  return {
    focused,
    editingMiddle,
    inspect,
    blur: () => {
      setFocused(false)
      setEditingMiddle(false)
    }
  }
}

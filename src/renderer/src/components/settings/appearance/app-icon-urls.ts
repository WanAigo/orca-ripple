import { useState, useEffect } from 'react'
import lightIconUrl from '../../../../../../resources/app-icons/orcaripple-light.png?url'
import darkIconUrl from '../../../../../../resources/app-icons/orcaripple-dark.png?url'
import watercolorIconUrl from '../../../assets/app-icons/orca-watercolor-preview.webp?url'
import blueIconUrl from '../../../assets/app-icons/orca-blue-preview.webp?url'
import {
  CUSTOM_APP_ICON_ID,
  DEFAULT_APP_ICON_ID,
  normalizeAppIconId,
  type BuiltInAppIconId
} from '../../../../../shared/app-lifecycle/identity/app-icon'

const alternateIcons = {
  watercolor: watercolorIconUrl,
  blue: blueIconUrl
} satisfies Record<Exclude<BuiltInAppIconId, 'classic'>, string>

export function useBuiltInAppIconUrl(value: unknown = DEFAULT_APP_ICON_ID): string {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const api = window.api?.appIcon
    let pending = true
    const unsubscribe = api?.onAppearanceChanged?.((next) => {
      pending = false
      setDark(next)
    })
    void api?.systemDark?.().then((next) => {
      if (pending) {
        setDark(next)
      }
    })
    return () => {
      pending = false
      unsubscribe?.()
    }
  }, [])
  const id = normalizeAppIconId(value)
  if (id === CUSTOM_APP_ICON_ID || id === 'classic') {
    return dark ? darkIconUrl : lightIconUrl
  }
  return alternateIcons[id]
}

import { createElement } from 'react'
import type { LucideProps } from 'lucide-react'
import { useBuiltInAppIconUrl } from '@/components/settings/appearance/app-icon-urls'
import { cn } from '@/lib/class-names'

export function OrcaLogoSettingsIcon({ className }: LucideProps): React.JSX.Element {
  const logo = useBuiltInAppIconUrl()
  return createElement('img', {
    src: logo,
    alt: '',
    'aria-hidden': true,
    className: cn('object-contain', className)
  })
}

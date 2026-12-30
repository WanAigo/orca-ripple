import type { CustomAppIconImportResult } from '#shared/app-lifecycle/identity/app-icon'

export type AppIconApi = {
  systemDark?: () => Promise<boolean>
  onAppearanceChanged?: (callback: (dark: boolean) => void) => () => void
  importCustom: () => Promise<CustomAppIconImportResult | null>
  readCustomPreview: () => Promise<string | null>
  removeCustom: () => Promise<void>
}

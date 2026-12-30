import { loadWindowsNativeRegistry } from './windows-native-registry'

// Match nsis.guid in electron-builder.config.cjs.
const INSTALL_KEY = 'Software\\da3d04a9-a861-533c-a5aa-6808329a213a'

/** Folders the Windows installer registered, which a user can choose; empty when unreadable. */
export function windowsRegisteredInstallDirectories(): string[] {
  try {
    const registry = loadWindowsNativeRegistry()
    return [registry.HK.CU, registry.HK.LM].flatMap((root) => {
      try {
        const location = registry.getRegistryKey(root, INSTALL_KEY)?.InstallLocation?.value
        return typeof location === 'string' && location ? [location] : []
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}

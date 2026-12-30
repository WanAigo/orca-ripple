import { subscribeToIpc } from '../subscribe-to-ipc'
import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'

export const appIconApi = {
  systemDark: () => ipcRenderer.invoke('appIcon:systemDark'),
  onAppearanceChanged: (callback) =>
    subscribeToIpc('appIcon:appearanceChanged', (_event, dark: boolean) => callback(dark)),
  importCustom: () => ipcRenderer.invoke('appIcon:importCustom'),
  readCustomPreview: () => ipcRenderer.invoke('appIcon:readCustomPreview'),
  removeCustom: () => ipcRenderer.invoke('appIcon:removeCustom')
} satisfies PreloadApi['appIcon']

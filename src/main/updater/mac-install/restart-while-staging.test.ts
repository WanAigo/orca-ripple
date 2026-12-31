import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { app, autoUpdater, powerMonitor } from 'electron'
import { UpdaterSetup } from '../lifecycle/updater-setup'
import { beginMacUpdateDownload } from './updater-mac-install'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), {
      isPackaged: true,
      commandLine: { getSwitchValue: () => '' },
      getVersion: () => '1.0.0',
      quit: vi.fn()
    }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter()
  }
})
vi.mock('./shipit-leftover-recovery', () => ({ prepareThisProcessShipItStaging: () => null }))
vi.mock('./macos-shipit-scheduling', () => ({ configureMacShipItScheduling: () => {} }))
vi.mock('../install/mac-install-preflight', () => ({ preflightMacInstall: async () => true }))
vi.mock('./macos-update-running-instances', () => ({
  getMacUpdateRunningInstances: async () => []
}))
vi.mock('../lifecycle/electron-updater-proxy-session')
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => jsUpdater }))
vi.mock('../releases/updater-prerelease-feed', () => ({
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: ['v1.1.0'] })
}))
vi.mock('../releases/updater-changelog', () => ({ fetchChangelog: async () => null }))

const jsUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: () => {},
  checkForUpdates: vi.fn(async () => {
    jsUpdater.emit('checking-for-update')
    jsUpdater.emit('update-available', { version: '1.1.0' })
  }),
  downloadUpdate: vi.fn(async () => []),
  quitAndInstall: vi.fn()
})
const squirrelIsReady = () => autoUpdater.emit('update-downloaded')
const platform = process.platform
let updater: UpdaterSetup

beforeEach(async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  vi.useFakeTimers({ now: 0 })
  updater = new UpdaterSetup()
  updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })
  updater.checkForUpdatesFromMenu()
  await vi.advanceTimersByTimeAsync(0)
  updater.downloadUpdate()
  jsUpdater.emit('update-downloaded', { version: '1.1.0' })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  for (const emitter of [autoUpdater, app, powerMonitor, jsUpdater]) {
    emitter.removeAllListeners()
  }
  vi.clearAllMocks()
  beginMacUpdateDownload()
  Object.defineProperty(process, 'platform', { value: platform })
})

it('keeps Mac updates isolated from the upstream feed', async () => {
  await vi.advanceTimersByTimeAsync(100_000)
  expect(jsUpdater.checkForUpdates).not.toHaveBeenCalled()
  expect(jsUpdater.downloadUpdate).not.toHaveBeenCalled()
  expect(await updater.listAvailableReleaseBuilds('stable')).toEqual([])
})

it('rejects a manual restart even after an upstream download event', () => {
  expect(updater.quitAndInstall('manual').accepted).toBe(false)
  expect(updater.isQuittingForUpdate()).toBe(false)
})

it('does not restart on a late native staging event', async () => {
  squirrelIsReady()
  await vi.advanceTimersByTimeAsync(120_000)
  expect(jsUpdater.quitAndInstall).not.toHaveBeenCalled()
  expect(app.quit).not.toHaveBeenCalled()
})

it('keeps ordinary quit available while an upstream update is reported', () => {
  const quit = { preventDefault: vi.fn() }
  app.emit('before-quit', quit)
  expect(quit.preventDefault).not.toHaveBeenCalled()
})

it('does not stage a retry after an upstream failure', async () => {
  jsUpdater.emit('update-not-available')
  updater.checkForUpdates()
  await vi.advanceTimersByTimeAsync(600_000)
  expect(jsUpdater.checkForUpdates).not.toHaveBeenCalled()
  expect(updater.isNativeUpdateInstallUnderWay()).toBe(false)
})

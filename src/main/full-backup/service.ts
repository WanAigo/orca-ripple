import { app, dialog, ipcMain, safeStorage } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isFullTrustRendererSender } from '../ipc/renderer-requests/main-renderer-sender-trust'
import type { BackupAction, BackupState, ImportOptions } from '../../shared/full-backup'
import { dataTask } from './data-worker'
import type { Progress } from './engine'
import { targetAt, type Target } from './pack'

type Config = {
  target?: Target
  secret?: string
  next?: number
  latest?: string
  archives?: string[]
  lastResult?: Pick<BackupState, 'message' | 'issues'>
}

export async function registerFullBackup(schedule: boolean): Promise<void> {
  const data = app.getPath('userData')
  const file = join(data, 'full-backup.json')
  let config: Config = JSON.parse(
    await readFile(file, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') {
        return '{}'
      }
      throw error
    })
  )
  const state: BackupState = {
    ...(await dataTask('migrationStatus', [data])),
    busy: false,
    message: config.lastResult?.message ?? '',
    issues: config.lastResult?.issues ?? [],
    daily: !!config.secret,
    directory: config.target?.path,
    latest: config.latest,
    archives: config.archives
  }
  let timer: NodeJS.Timeout | undefined
  let migrationOwner: number | undefined
  let pending:
    | { source: string; target: Target; id: string; owner: number; expires: number }
    | undefined
  const progress: Progress = (stage, done, total) => {
    state.message = total ? stage : `${stage} · ${done.toLocaleString()} 项`
    state.progress = total ? Math.floor((done * 100) / total) : undefined
  }
  async function persist(next: Config): Promise<void> {
    await writeFile(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 })
    await rename(`${file}.tmp`, file)
    config = next
    armBackup()
    state.daily = !!next.secret
    state.directory = next.target?.path
    state.latest = next.latest
    state.archives = next.archives
  }
  async function choose(title: string) {
    const result = await dialog.showOpenDialog({
      title,
      properties: ['openDirectory', 'createDirectory']
    })
    if (!result.canceled && result.filePaths[0]) {
      return targetAt(result.filePaths[0])
    }
    return undefined
  }
  const locations = [data, app.getPath('home'), app.getPath('appData')] as const
  async function perform(action: BackupAction, passphrase: string, owner: number): Promise<void> {
    if (action !== 'restore') {
      pending = undefined
      state.preview = undefined
    }
    const { target } = config
    if (action === 'choose') {
      const selected = await choose('选择备份目录')
      if (!selected) {
        return
      }
      const plan = await dataTask('estimate', [...locations, selected], progress)
      await persist({ ...config, target: selected, secret: undefined, next: undefined })
      state.issues = plan.issues
      state.message = `预计 ${(plan.bytes / 1e9).toFixed(2)} GB · ${plan.count.toLocaleString()} 项`
    } else if (action === 'preview') {
      const input = await dialog.showOpenDialog({
        title: '选择完整快照',
        properties: ['openFile'],
        filters: [{ name: 'OrcaRipple', extensions: ['orcapack'] }]
      })
      const source = input.filePaths[0]
      if (!source) {
        return
      }
      const selected = await choose('选择导入目录')
      if (!selected) {
        return
      }
      const result = await dataTask('preview', [source, selected, passphrase])
      pending = { source, target: selected, id: result.id, owner, expires: Date.now() + 1800000 }
      const { path, roots, exists, bytes, files, created } = result
      state.preview = { source, path, roots, exists, bytes, files, created }
      state.issues = result.issues
      state.message = `快照排除 ${result.skipped} 项`
    } else if (action === 'restore') {
      if (!pending || pending.owner !== owner) {
        throw new Error('请重新预览')
      }
      const path = await dataTask(
        'restore',
        [pending.source, pending.target, passphrase, pending.id, state.preview?.path],
        progress
      )
      state.issues = JSON.parse(await readFile(join(path, 'issues.json'), 'utf8'))
      await persist({ ...config, archives: [...new Set([path, ...(config.archives ?? [])])] })
      state.message = `离线档案已就绪 · ${path}`
      state.preview = undefined
      pending = undefined
    } else if (action === 'disable') {
      await persist({ ...config, secret: undefined, next: undefined })
      state.message = '定时备份已关闭'
    } else if (target && action === 'daily') {
      if (passphrase.length < 12 || !safeStorage.isEncryptionAvailable()) {
        throw new Error('请检查口令和系统安全存储')
      }
      await persist({
        ...config,
        secret: safeStorage.encryptString(passphrase).toString('base64'),
        next: Date.now() + 86400000
      })
      state.message = '已开启每日备份'
    } else if (target && action === 'save') {
      const result = await dataTask('save', [...locations, target, passphrase], progress)
      state.issues = result.issues
      state.message = `${result.issues.length ? '部分完成' : '校验通过'} · ${(result.bytes / 1e9).toFixed(2)} GB · ${result.files.toLocaleString()} 项 · 排除 ${result.skipped} 项`
      await persist({
        ...config,
        latest: result.path,
        next: owner === -1 ? Date.now() + 86400000 : config.next,
        lastResult: { message: state.message, issues: state.issues }
      })
    }
  }
  async function run(
    action: BackupAction,
    passphrase: string,
    owner: number,
    archive?: string,
    options?: ImportOptions
  ): Promise<BackupState> {
    if (action === 'status' && !state.busy) {
      state.codexStatus = await dataTask('codexStatus', [data, app.getPath('home')])
    }
    if (state.busy || action === 'status') {
      return state
    }
    state.busy = true
    state.message = ''
    state.error = undefined
    state.issues = []
    try {
      if (action === 'inspect') {
        state.migration = undefined
        if (!archive || !config.archives?.includes(archive)) {
          throw new Error('请选择已验证档案')
        }
        state.migration = await dataTask('inspectMigration', [
          archive,
          app.getPath('home'),
          data,
          options
        ])
        migrationOwner = owner
      } else if (action === 'queue') {
        if (!state.migration || migrationOwner !== owner || archive !== state.migration.archive) {
          throw new Error('请重新预览')
        }
        if (state.migration.options.overwrite && passphrase !== '确认覆盖') {
          throw new Error('输入确认覆盖后再提交')
        }
        await dataTask('scheduleMigration', [data, state.migration])
        state.migration = undefined
        Object.assign(state, await dataTask('migrationStatus', [data]))
      } else if (action === 'discard') {
        await dataTask('scheduleMigration', [data])
        Object.assign(state, await dataTask('migrationStatus', [data]))
      } else {
        state.migration = undefined
        await perform(action, passphrase, owner)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      state.error = /^[\u4e00-\u9fff]/.test(message)
        ? message.split(' · ')[0]
        : '操作失败，请检查磁盘、口令、快照完整性和目录权限'
      state.message = ''
    } finally {
      state.busy = false
      armBackup()
      state.progress = undefined
    }
    return state
  }
  ipcMain.handle('backup-library', async (event, archive: string, path: string) => {
    if (
      !isFullTrustRendererSender(event.sender) ||
      event.senderFrame !== event.sender.mainFrame ||
      (archive !== 'migrated' && !config.archives?.includes(archive)) ||
      typeof path !== 'string'
    ) {
      throw new Error('Unauthorized')
    }
    return archive === 'migrated'
      ? dataTask('migratedHistory', [data, path])
      : dataTask('readLibrary', [archive, path])
  })
  ipcMain.handle(
    'full-backup',
    async (
      event,
      action: BackupAction,
      passphrase = '',
      archive?: string,
      options?: ImportOptions
    ) => {
      if (
        !isFullTrustRendererSender(event.sender) ||
        event.senderFrame !== event.sender.mainFrame ||
        typeof passphrase !== 'string'
      ) {
        throw new Error('Unauthorized')
      }
      return run(action, passphrase, event.sender.id, archive, options)
    }
  )
  function armBackup() {
    clearTimeout(timer)
    if (!schedule || !config.secret || !config.next) {
      return
    }
    const due = Math.max(config.next, pending?.expires ?? 0)
    timer = setTimeout(
      () => void tick(),
      Math.min(86400000, Math.max(1000, due - Date.now()))
    ).unref()
  }
  async function tick() {
    if (!config.secret || !config.next) {
      return
    }
    if (state.busy) {
      return
    }
    if ((pending && pending.expires > Date.now()) || Date.now() < config.next) {
      armBackup()
      return
    }
    config.next = Date.now() + 3600000
    try {
      const passphrase = safeStorage.decryptString(Buffer.from(config.secret, 'base64'))
      await run('save', passphrase, -1)
    } catch {
      state.error = '定时备份失败，请检查系统安全存储和目录权限'
      armBackup()
    }
  }
  armBackup()
}

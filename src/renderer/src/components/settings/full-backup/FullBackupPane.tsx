import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useEffect, useState } from 'react'
import { FolderOpen, HardDriveDownload, History, Loader2, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectValue,
  SelectItem
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  revealInFileManager,
  getRevealInFileManagerLabel
} from '@/lib/files/os-open/reveal-in-file-manager'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { RestoredLibrary } from './RestoredLibrary'
import type {
  BackupApi,
  BackupAction,
  BackupState,
  ImportOptions
} from '../../../../../shared/full-backup'

function useBackupStatus(
  api: BackupApi,
  pending: boolean,
  setState: (state: BackupState) => void,
  setError: (error: string) => void
) {
  useEffect(() => {
    let active = true
    const refresh = () =>
      void api('status')
        .then((status) => {
          if (active) {
            setState(status)
          }
        })
        .catch(() => {
          if (active) {
            setError('备份服务不可用')
          }
        })
    refresh()
    const stop = installWindowVisibilityInterval({
      run: refresh,
      intervalMs: pending ? 700 : 5000,
      slowWhileUnfocused: true
    })
    return () => {
      active = false
      stop()
    }
  }, [api, pending, setState, setError])
}

export function FullBackupPane({ api }: { api: BackupApi }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [state, setState] = useState<BackupState>({
    daily: false,
    message: '',
    busy: false,
    issues: []
  })
  const [passphrase, setPassphrase] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const pending = waiting || state.busy
  const preview = state.preview
  useBackupStatus(api, pending, setState, setError)
  async function run(action: BackupAction, archive?: string, options?: ImportOptions) {
    if (['preview', 'restore', 'save', 'daily'].includes(action) && passphrase.length < 12) {
      setError('请输入至少 12 个字符的备份口令')
      return
    }
    setError('')
    setWaiting(true)
    try {
      const result = await api(
        action,
        action === 'queue' ? confirmation : passphrase,
        archive,
        options
      )
      setConfirmation('')
      setState(result)
      if (!result.error && ['daily', 'restore', 'save'].includes(action)) {
        setPassphrase('')
      }
    } catch {
      setError('备份服务连接中断，请查看任务状态')
    }
    setWaiting(false)
  }
  return (
    <div className="space-y-7 text-sm">
      <SettingsGroup
        title={t('ripple.localSnapshot', 'Local snapshot')}
        description={t(
          'ripple.chooseADirectoryWithAt',
          'Choose a directory with at least 50 GB of free space and room for the entire snapshot.'
        )}
      >
        <div data-settings-row className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <FolderOpen className="size-4" />
              {t('ripple.backupLocation', 'Backup location')}
            </div>
            <p className="font-mono text-xs break-all text-muted-foreground">
              {state.directory ?? t('ripple.noneSelected', 'None selected')}
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => void run('choose')}>
            {t('ripple.chooseDirectory', 'Choose directory')}
          </Button>
        </div>
        <div data-settings-row className="space-y-2 py-3">
          <label htmlFor="backup-password" className="flex items-center gap-2">
            <LockKeyhole className="size-4" />
            {t('ripple.backupPassphrase', 'Backup passphrase')}
          </label>
          <Input
            id="backup-password"
            autoComplete="off"
            type="password"
            placeholder={t('ripple.atLeast12Characters', 'At least 12 characters')}
            disabled={pending}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'ripple.keepThePassphraseSeparatelyYou',
              'Keep the passphrase separately. You need it on the new machine. Configure login credentials again after importing.'
            )}
          </p>
        </div>
        <div data-settings-row className="flex items-center justify-between gap-4 py-3">
          <div>
            <div>{t('ripple.dailyBackup', 'Daily backup')}</div>
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'ripple.systemSecureStorageProtectsYour',
                'System secure storage protects your passphrase. Backups run every 24 hours while the app is running. Enable again after changing directories.'
              )}
            </p>
          </div>
          <Switch
            aria-label={t('ripple.dailyBackup', 'Daily backup')}
            checked={state.daily}
            disabled={pending || !state.directory}
            onCheckedChange={(checked) => void run(checked ? 'daily' : 'disable')}
          />
        </div>
        <div data-settings-row className="flex flex-wrap items-center justify-between gap-3 py-3">
          <p className="min-w-0 flex-1 text-settings-detail break-all text-muted-foreground">
            {state.latest ??
              t(
                'ripple.keepPreviousVersionsAndExclude',
                'Keep previous versions and exclude dependency directories and recognized private files.'
              )}
          </p>
          <Button size="sm" disabled={pending || !state.directory} onClick={() => void run('save')}>
            <HardDriveDownload />
            {state.latest
              ? t('ripple.backUpNow', 'Back up now')
              : t('ripple.fullBackup', 'Full backup')}
          </Button>
        </div>
      </SettingsGroup>
      <SettingsGroup
        title={t('ripple.importFromAnotherComputer', 'Import from another computer')}
        description={t(
          'ripple.decryptTheSnapshotToA',
          'Decrypt the snapshot to a private directory, then preview and choose what to merge. Other agents’ history is available in the archive.'
        )}
      >
        <div data-settings-row className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2">
            <History className="size-4" />
            {t('ripple.offlineArchive', 'Offline archive')}
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => void run('preview')}
          >
            {t('ripple.selectAndPreviewSnapshot', 'Select and preview snapshot')}
          </Button>
        </div>
        {preview && (
          <div data-settings-row className="space-y-3 py-3">
            <p>
              {new Date(preview.created).toLocaleString(locale)} ·{' '}
              {preview.files.toLocaleString(locale)} {t('ripple.items', 'items ·')}{' '}
              {(preview.bytes / 1e9).toFixed(2)} {t('ripple.gb', 'GB')}
            </p>
            <p className="font-mono text-xs break-all">{preview.path}</p>
            <details>
              <summary className="cursor-pointer">
                {t('ripple.pathMapping', 'Path mapping ·')} {preview.roots.length}
              </summary>
              <div className="scrollbar-sleek max-h-48 space-y-2 overflow-auto py-2 font-mono text-xs break-all">
                {preview.roots.map((root) => (
                  <p key={root}>{root}</p>
                ))}
              </div>
            </details>
            <div className="flex gap-2">
              <Button size="sm" disabled={pending} onClick={() => void run('restore')}>
                {preview.exists
                  ? t('ripple.linkExistingArchive', 'Link existing archive')
                  : t('ripple.decryptIntoPrivateDirectory', 'Decrypt into private directory')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => void run('cancel')}
              >
                {t('ripple.cancel', 'Cancel')}
              </Button>
            </div>
          </div>
        )}
        {state.scheduled && (
          <div data-settings-row className="space-y-2 py-3">
            <p>
              {t(
                'ripple.quitCodexAndRestartOrcaripple',
                'Quit Codex and restart OrcaRipple to recheck conflicts and complete the import.'
              )}
            </p>
            <p className="break-all font-mono text-xs">{state.scheduled}</p>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => void run('discard')}
            >
              {t('ripple.cancelScheduledImport', 'Cancel scheduled import')}
            </Button>
          </div>
        )}
        {state.result && (
          <div data-settings-row className="select-text break-all py-3">
            {state.result}
            {state.codexStatus && <p>{state.codexStatus}</p>}
            {window.api?.backupLibrary && (
              <RestoredLibrary archive="migrated" read={window.api.backupLibrary} />
            )}
          </div>
        )}
        {state.archives?.map((path) => (
          <div
            key={path}
            data-settings-row
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <span className="min-w-0 flex-1 select-text font-mono text-xs break-all">
              {path}
              {t('ripple.indexHtml', '/index.html')}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void revealInFileManager(`${path}/index.html`, LOCAL_EXECUTION_HOST_ID)
              }
            >
              {getRevealInFileManagerLabel()}
            </Button>
            {!state.scheduled && (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => void run('inspect', path)}
              >
                {t('ripple.previewLocalImport', 'Preview local import')}
              </Button>
            )}
            {state.migration?.archive === path && (
              <MigrationPreview
                value={state.migration}
                pending={pending}
                change={(options) => void run('inspect', path, options)}
                confirm={() => void run('queue', path)}
                confirmation={confirmation}
                setConfirmation={setConfirmation}
              />
            )}
            {window.api?.backupLibrary && (
              <div className="w-full">
                <RestoredLibrary archive={path} read={window.api.backupLibrary} />
              </div>
            )}
          </div>
        ))}
      </SettingsGroup>
      <div aria-live="polite" className="space-y-2 break-all">
        {pending && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
        {state.message} {state.progress !== undefined && `${state.progress}%`}
        {(error || state.error) && (
          <p role="alert" className="text-destructive">
            {error || state.error}
          </p>
        )}
        {!!state.issues.length && (
          <details>
            <summary className="cursor-pointer text-destructive">
              {t('ripple.needsAttention', 'Needs attention ·')} {state.issues.length} 项
            </summary>
            <div className="scrollbar-sleek max-h-56 overflow-auto py-2 font-mono text-xs">
              {state.issues.map((issue, index) => (
                <p key={index}>{issue}</p>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  )
}

function MigrationPreview({
  value,
  pending,
  change,
  confirm,
  confirmation,
  setConfirmation
}: {
  value: NonNullable<BackupState['migration']>
  pending: boolean
  change: (v: ImportOptions) => void
  confirm: () => void
  confirmation: string
  setConfirmation: (v: string) => void
}) {
  const t = useTranslate()
  const { options, sources, changes } = value
  const labels = {
    workspace: '项目、工作区、Orca 会话、Bot 与自动化',
    codex: 'Codex 本地会话、归档、附件和记忆',
    plugins: '插件和插件配置'
  }
  return (
    <div className="w-full space-y-3">
      {sources.length > 1 && (
        <Select
          value={options.source}
          disabled={pending}
          onValueChange={(source) => change({ ...options, source })}
        >
          <SelectTrigger aria-label={t('ripple.sourceApp', 'Source app')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sources.map((path) => (
              <SelectItem key={path} value={path}>
                {path.split(/[\\/]/).pop()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {(['workspace', 'codex', 'plugins'] as const).map((key) => (
        <label key={key} className="flex items-center justify-between gap-3">
          {labels[key]}
          <Switch
            disabled={pending}
            checked={options[key]}
            onCheckedChange={(checked) => change({ ...options, [key]: checked })}
          />
        </label>
      ))}
      <div className="flex items-center justify-between gap-3">
        {t('ripple.projectLocation', 'Project location')}
        <Select
          disabled={pending}
          value={options.location}
          onValueChange={(location) =>
            change({ ...options, location: location as ImportOptions['location'] })
          }
        >
          <SelectTrigger aria-label={t('ripple.projectLocation', 'Project location')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="archive">
              {t('ripple.selectedArchiveDirectory', 'Selected archive directory')}
            </SelectItem>
            <SelectItem value="home">
              {t('ripple.newHomeDirectory', 'New home directory')}
            </SelectItem>
            <SelectItem value="original">
              {t('ripple.availableOriginalPaths', 'Available original paths')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <label className="flex items-center justify-between gap-3">
        {t(
          'ripple.overwriteDivergentCodexSessionsAttachments',
          'Overwrite divergent Codex sessions, attachments with matching filenames, memories and project lists'
        )}
        <Switch
          disabled={pending}
          checked={options.overwrite}
          onCheckedChange={(overwrite) => change({ ...options, overwrite })}
        />
      </label>
      <div className="scrollbar-sleek max-h-48 space-y-1 overflow-auto break-all text-settings-detail text-muted-foreground">
        {changes.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
      {options.overwrite && (
        <Input
          aria-label={t('ripple.confirmOverwrite', 'Confirm overwrite')}
          placeholder={t('ripple.type', 'Type “确认覆盖”')}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
      )}
      <p className="text-settings-detail text-muted-foreground">
        {t(
          'ripple.keepTheArchiveDirectoryA',
          'Keep the archive directory. A rollback snapshot is saved before the import. If Codex is not installed yet, it will create its index on first launch.'
        )}
      </p>
      <Button
        size="sm"
        variant={options.overwrite ? 'destructive' : 'default'}
        disabled={pending || (options.overwrite && confirmation !== '确认覆盖')}
        onClick={confirm}
      >
        {options.overwrite
          ? t('ripple.overwriteOnNextLaunch', 'Overwrite on next launch')
          : t('ripple.mergeOnNextLaunch', 'Merge on next launch')}
      </Button>
    </div>
  )
}

import { useTranslate } from '@/i18n/use-translate'
import { useState } from 'react'
import { ArrowLeft, FileText, Folder } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { appStoreActions } from '@/store/actions'
import { showWorkspaceForFile } from '@/components/plugins/view/plugin-view-editor-workspace'
import { detectLanguage } from '../../../../../shared/editor-language/editor-language-detect'
import type { ReadLibrary, LibraryItem } from '../../../../../shared/full-backup'

export function RestoredLibrary({
  archive,
  read
}: {
  archive: string
  read: ReadLibrary
}): React.JSX.Element {
  const t = useTranslate()
  const [stack, setStack] = useState<LibraryItem[]>([])
  const [view, setView] = useState<Awaited<ReturnType<ReadLibrary>>>()
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const current = stack.at(-1)
  async function navigate(next: LibraryItem[]) {
    setBusy(true)
    setMessage('')
    try {
      const nextView = await read(archive, next.at(-1)?.path ?? '')
      setStack(next)
      setFilter('')
      setView(nextView)
    } catch {
      setMessage('无法读取，请检查磁盘和导入目录。')
    }
    setBusy(false)
  }
  async function open(item: LibraryItem) {
    setBusy(true)
    setMessage('')
    try {
      const path = `${archive}/${item.path}`
      if (item.kind === 'file') {
        const workspace = await showWorkspaceForFile([path], archive)
        if (!workspace) {
          setMessage('打开失败，请检查本机目录权限')
          setBusy(false)
          return
        }
        const { filePath, relativePath, worktreeId } = workspace
        await appStoreActions.openFile(
          { filePath, relativePath, worktreeId, language: detectLanguage(filePath), mode: 'edit' },
          { preview: false }
        )
      } else {
        const repo = await appStoreActions.addRepoPath(path, item.kind, {
          runtimeEnvironmentId: null,
          displayName: item.name
        })
        if (!repo) {
          setMessage('打开失败，请检查本机目录权限')
          setBusy(false)
          return
        }
        await appStoreActions.fetchWorktrees(repo.id)
        setMessage('已加入项目侧栏')
      }
    } catch {
      setMessage('打开失败，请检查本机目录权限。')
    }
    setBusy(false)
  }
  const items =
    view?.items.filter((item) =>
      `${item.group} ${item.name}`.toLowerCase().includes(filter.toLowerCase())
    ) ?? []
  return (
    <div className="space-y-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {view && current && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void navigate(stack.slice(0, -1))}
          >
            <ArrowLeft />
            {t('ripple.back', 'Back')}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => (view ? setView(undefined) : void navigate([]))}
        >
          {view
            ? t('ripple.collapseArchive', 'Collapse archive')
            : archive === 'migrated'
              ? t('ripple.viewImportedConversations', 'View imported conversations')
              : t('ripple.openRestoredFiles', 'Open restored files')}
        </Button>
        {archive !== 'migrated' && view && current && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void open(current)}>
            {current.kind === 'file'
              ? t('ripple.openInEditor', 'Open in editor')
              : t('ripple.addToProjectSidebar', 'Add to project sidebar')}
          </Button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {view && (
        <div className="space-y-2">
          {current && (
            <p className="text-settings-detail break-all text-muted-foreground">{current.name}</p>
          )}
          {view.text !== undefined ? (
            <>
              <pre className="scrollbar-sleek max-h-96 select-text overflow-auto rounded-md bg-muted p-3 font-mono text-xs break-words whitespace-pre-wrap">
                {view.text}
              </pre>
              {view.truncated && (
                <p>
                  {archive === 'migrated'
                    ? t('ripple.showingRecentContentOnly', 'Showing recent content only')
                    : t(
                        'ripple.previewingTheFirst1Mb',
                        'Previewing the first 1 MB. Open in the editor to view the whole file.'
                      )}
                </p>
              )}
            </>
          ) : (
            <>
              <Input
                aria-label={t('ripple.filterRestoredFiles', 'Filter restored files')}
                placeholder={t(
                  'ripple.filterProjectsWorkspacesBotsOr',
                  'Filter projects, workspaces, bots or conversations'
                )}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
              <div className="scrollbar-sleek max-h-80 overflow-auto">
                {items.slice(0, 300).map((item, index) => (
                  <Button
                    key={`${item.path}-${index}`}
                    variant="ghost-inset"
                    className="w-full justify-start"
                    disabled={busy}
                    onClick={() => void navigate([...stack, item])}
                  >
                    {item.kind === 'file' ? <FileText /> : <Folder />}
                    <span className="text-xs text-muted-foreground">{item.group}</span>
                    <span className="truncate">{item.name}</span>
                  </Button>
                ))}
                {items.length > 300 && (
                  <p>
                    {t(
                      'ripple.showingTheFirst300Items',
                      'Showing the first 300 items. Search by name to see more.'
                    )}
                  </p>
                )}
                {!items.length && <p>{t('ripple.noMatches', 'No matches')}</p>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

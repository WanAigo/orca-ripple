export type ImportOptions = {
  codex: boolean
  workspace: boolean
  plugins: boolean
  location: 'archive' | 'home' | 'original'
  overwrite: boolean
  source: string
}
export type BackupAction =
  | 'inspect'
  | 'queue'
  | 'discard'
  | 'status'
  | 'choose'
  | 'save'
  | 'daily'
  | 'disable'
  | 'preview'
  | 'restore'
  | 'cancel'
export type BackupState = {
  migration?: {
    archive: string
    sources: string[]
    changes: string[]
    options: ImportOptions
    fingerprint: string
  }
  scheduled?: string
  result?: string
  codexStatus?: string
  busy: boolean
  directory?: string
  daily: boolean
  message: string
  progress?: number
  issues: string[]
  error?: string
  latest?: string
  archives?: string[]
  preview?: {
    source: string
    path: string
    roots: string[]
    exists: boolean
    bytes: number
    files: number
    created: string
  }
}
export type BackupApi = (
  action: BackupAction,
  passphrase?: string,
  archive?: string,
  options?: ImportOptions
) => Promise<BackupState>

export type LibraryItem = {
  group: string
  name: string
  path: string
  kind: 'git' | 'folder' | 'file'
}

export type ReadLibrary = (
  archive: string,
  relativePath: string
) => Promise<{
  items: LibraryItem[]
  text?: string
  truncated?: boolean
}>

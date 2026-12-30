import { runProcess } from '@orca/process-host'
import { lstat, readFile, readdir, realpath, readlink, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sourceBelow } from './source-path'

export type Sources = { roots: string[]; issues: string[]; home?: string; codexHomes?: string[] }
export type Entry = {
  path: string
  relativePath?: string
  size: number
  mode: number
  modified: number
  link?: string
  directory?: boolean
  discarded?: number
  omitted?: boolean
}

const providers = {
  '.orca': 'bots threads settings.json keybindings.json host-settings',
  '.orcaripple': 'bots threads settings.json keybindings.json host-settings',
  '.orcaplus': 'bots threads settings.json keybindings.json host-settings',
  '.orca-plus': 'bots threads settings.json keybindings.json host-settings',
  '.agents': 'skills rules AGENTS.md',
  '.codex':
    'sessions archived_sessions attachments session_index.jsonl history.jsonl memories memories_v2 skills rules AGENTS.md automations task-guides agent-memory-workflow obsidian-knowledge-brain obsidian-works-memory worktrees plans config.toml keybindings.json sqlite .codex-global-state.json plugins/cache',
  '.claude': 'projects sessions history.jsonl skills agents commands rules CLAUDE.md settings.json',
  '.gemini': 'tmp history settings.json GEMINI.md skills agents',
  '.cursor': 'projects rules agents skills-cursor',
  '.copilot': 'session-state settings.json',
  '.pi/agent': 'sessions pi-web-session-index.json settings.json skills',
  '.local/share/opencode': 'storage tool-output repos',
  '.config/opencode': 'skills agents commands AGENTS.md',
  '.local/share/amp': 'threads',
  '.config/goose': 'sessions',
  '.local/share/goose': 'sessions'
}

const orcaFiles = [
  'orcaplus-writing.json',
  'orcaplus-work-mode.json',
  'agent-session-domain.db',
  'agent-session-attachments',
  'agent-sessions',
  'bot-items.sqlite',
  'bot-work.sqlite',
  'plugins',
  'bot-linked-skills',
  'bot-memory-history',
  'orchestration.db',
  'ai-vault/session-search.sqlite',
  'orca-profile-index.json',
  'pi-native-chat',
  'chat-scratch',
  'orca-state.json',
  'automations',
  'skills',
  'bots',
  'threads',
  'codex-runtime-home/home/config.toml'
]

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false
    }
    throw error
  }
}

function registrations(path: string, sources: Sources): void {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('BEGIN')
    for (const { domain, payload } of db
      .prepare(
        "SELECT domain,payload FROM profile_state_documents WHERE domain IN ('repos','projectHostSetups','folderWorkspaces','bots','worktreeMeta','settings')"
      )
      .all()) {
      const value = JSON.parse(String(payload))
      if (domain === 'settings') {
        if (isAbsolute(value.workspaceDir ?? '')) {
          sources.roots.push(value.workspaceDir)
        }
      } else if (domain === 'worktreeMeta') {
        for (const id of Object.keys(value)) {
          sources.roots.push(id.slice(id.indexOf('::') + 2))
        }
      } else {
        for (const row of value) {
          if (row.connectionId || (row.hostId && row.hostId !== 'local')) {
            sources.issues.push(`远程数据需在对应主机备份 · ${row.id}`)
          } else {
            const root = row.path ?? row.folderPath ?? row.folder
            if (typeof root === 'string' && isAbsolute(root)) {
              sources.roots.push(root)
            } else if (domain !== 'bots') {
              sources.issues.push(`路径不可用 · ${row.id}`)
            }
          }
        }
      }
    }
    for (const { part_key } of db
      .prepare("SELECT part_key FROM profile_state_document_parts WHERE domain='worktreeMeta'")
      .all()) {
      const [id] = JSON.parse(String(part_key))
      sources.roots.push(id.slice(id.indexOf('::') + 2))
    }
  } finally {
    db.close()
  }
}

export async function discover(home: string, appData: string, current: string): Promise<Sources> {
  const sources: Sources = { roots: [], issues: [], home, codexHomes: [] }
  const { roots, issues } = sources
  const homes = new Map<string, string>(
    Object.keys(providers).map((folder) => [join(home, folder), folder])
  )
  async function include(root: string, names: string[]): Promise<void> {
    for (const name of names) {
      const path = join(root, name)
      if (await exists(path)) {
        roots.push(path)
      }
    }
  }
  const installations = new Set([
    current,
    ...(await readdir(appData))
      .filter((name) => /^orca(?:[ -]?(?:plus|ripple))?$/i.test(name))
      .map((name) => join(appData, name))
  ])
  for (const root of installations) {
    await include(root, orcaFiles)
    const plugins = join(root, 'plugins-data')
    if (await exists(plugins)) {
      for (const name of await readdir(plugins)) {
        await include(join(plugins, name), ['settings.json', 'storage.json'])
      }
    }
    const sessions = join(root, 'agent-session-domain.db')
    if (await exists(sessions)) {
      try {
        const db = new DatabaseSync(sessions, { readOnly: true })
        try {
          for (const { record_json } of db
            .prepare('SELECT record_json FROM agent_session_records')
            .iterate()) {
            const { provider, accountHome } = JSON.parse(String(record_json))
            const folder = provider === 'pi' ? '.pi/agent' : `.${provider}`
            if (
              accountHome?.path &&
              isAbsolute(accountHome.path) &&
              Object.hasOwn(providers, folder)
            ) {
              homes.set(accountHome.path, folder)
            }
          }
        } finally {
          db.close()
        }
      } catch {
        issues.push(`会话来源索引不可读 · ${sessions}`)
      }
    } else {
      issues.push(`缺少原生会话库 · ${sessions}`)
    }
    const profiles = join(root, 'profiles')
    if (!(await exists(profiles))) {
      issues.push(`缺少配置目录 · ${profiles}`)
      continue
    }
    for (const name of await readdir(profiles)) {
      if (name.startsWith('.')) {
        continue
      }
      const profile = join(profiles, name)
      await include(profile, [
        'orca-state.json',
        'agent-session-domain.db',
        'agent-session-attachments',
        'bot-items.sqlite',
        'bot-work.sqlite'
      ])
      const db = join(profile, 'profile-state.db')
      roots.push(db)
      try {
        registrations(db, sources)
      } catch {
        issues.push(`无法读取项目注册表 · ${db}`)
      }
    }
  }
  const providerNames = new Map(Object.entries(providers))
  for (const [root, folder] of homes) {
    const names = providerNames.get(folder)
    if (!names || !(await exists(root))) {
      if (root !== join(home, folder)) {
        issues.push(`智能体目录不可用 · ${root}`)
      }
      continue
    }
    if (folder === '.codex') {
      sources.codexHomes?.push(root)
    }
    await include(root, names.split(' '))
    if (folder === '.codex') {
      for (const file of [
        'sessions',
        'archived_sessions',
        'attachments',
        'session_index.jsonl',
        'history.jsonl',
        'thread_history_1.sqlite'
      ]) {
        if (!(await exists(join(root, file)))) {
          sources.issues.push(`本机未发现 · ${join(root, file)}`)
        }
      }
    }
    if (folder === '.codex' || folder === '.local/share/opencode') {
      await include(
        root,
        (await readdir(root)).filter((name) =>
          /^(?!logs_|queue_|goals_).+\.(db|sqlite)$/.test(name)
        )
      )
    }
  }
  const obsidian = join(appData, 'obsidian', 'obsidian.json')
  if (await exists(obsidian)) {
    try {
      const { vaults } = JSON.parse(await readFile(obsidian, 'utf8'))
      for (const vault of Object.values<{ path: string }>(vaults)) {
        roots.push(vault.path)
      }
    } catch {
      issues.push('无法读取 Obsidian 库目录')
    }
  }
  await include(home, [
    'AGENTS.md',
    'Library/Mobile Documents/iCloud~md~obsidian/Documents/iClouds'
  ])
  const repositories = new Set(roots)
  for (const root of repositories) {
    if (!isAbsolute(root)) {
      continue
    }
    try {
      const git = join(root, '.git')
      if (!(await stat(git)).isDirectory()) {
        const pointer = (await readFile(git, 'utf8')).trim()
        if (pointer.startsWith('gitdir: ')) {
          const metadata = resolve(root, pointer.slice(8))
          roots.push(metadata)
          if (await exists(join(metadata, 'commondir'))) {
            const common = resolve(
              metadata,
              (await readFile(join(metadata, 'commondir'), 'utf8')).trim()
            )
            roots.push(common)
            if (basename(common) === '.git') {
              repositories.add(dirname(common))
            }
          }
        }
        continue
      }
      const worktrees = join(git, 'worktrees')
      if (!(await exists(worktrees))) {
        continue
      }
      for (const name of await readdir(worktrees)) {
        const pointer = await readFile(join(worktrees, name, 'gitdir'), 'utf8')
        roots.push(dirname(resolve(worktrees, name, pointer.trim())))
      }
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTDIR'].includes(String(error.code))
      )) {
        issues.push(`Git 工作区不可读 · ${root}`)
      }
    }
  }
  return sources
}

const privateName =
  /^(?:\.env(?:\..*)?|\.ssh|\.gnupg|\.aws|\.netrc|\.npmrc|\.pypirc|\.git-credentials|id_(rsa|ecdsa|ed25519)|(?:.*[-_.])?(?:auth|oauth|credentials?|secrets?|tokens?|passwords?|cookies|keychain|api[-_]?key|bot-tool-credentials)(?:\.(?:json|toml|db|sqlite|txt|ya?ml|xml|bak))*|.*\.(?:key|p12|pem|pfx|jks|keystore|enc|sealed|mobileprovision))$/i

export async function inventory(
  sources: Sources,
  destination: string,
  progress: (count: number) => void
) {
  const entries: Entry[] = []
  const skipped: string[] = []
  const issues = [...sources.issues]
  const roots: string[] = []
  const placeholders = new Set<string>()
  let bytes = 0
  async function visit(path: string, isRoot = false): Promise<void> {
    if (
      process.platform === 'darwin' &&
      (isRoot || /\/Library\/(?:Mobile Documents|CloudStorage)$/.test(path)) &&
      /\/Library\/(?:Mobile Documents|CloudStorage)(?:\/|$)/.test(path)
    ) {
      try {
        const { code, timedOut, outputTruncated, stdout } = await runProcess({
          program: '/usr/bin/find',
          args: [path, '-flags', '+dataless', '-print0'],
          timeoutMs: 60000,
          maxOutputBytes: 32 * 1024 * 1024,
          killOnOutputLimit: true
        })
        if (code !== 0 || timedOut || outputTruncated) {
          issues.push(`无法确认云端文件可用性 · ${path}`)
          return
        }
        for (const file of stdout.split('\0')) {
          if (file) {
            placeholders.add(file)
          }
        }
      } catch {
        issues.push(`无法确认云端文件可用性 · ${path}`)
        return
      }
    }

    const name = basename(path)
    if (
      ['.ssh', '.aws', '.gnupg', 'node_modules', '.DS_Store', 'bot-tool-credentials'].includes(
        name
      ) ||
      ['SingletonLock', 'thread-writer-locks', 'node_modules', '.git-credentials'].includes(name) ||
      /(?:^|[.-])(?:writer|session_index\.jsonl|index|config|packed-refs|HEAD|shallow|daemon|orcad)\.lock$/i.test(
        name
      ) ||
      /\.orcapack(?:\.partial)?$/.test(name)
    ) {
      skipped.push(path)
      return
    }
    if (/\.(db|sqlite|sqlite3)-(wal|shm|journal)$/.test(name)) {
      return
    }
    try {
      const info = await lstat(path)
      if (!info.isDirectory() && privateName.test(name)) {
        skipped.push(path)
        return
      }
      if (name.endsWith('.icloud') || placeholders.has(path)) {
        issues.push(`云端占位，请下载后更新 · ${path}`)
        return
      }
      const relativePath =
        sources.home && path.startsWith(sources.home + sep)
          ? path.slice(sources.home.length + 1)
          : path.slice(parse(path).root.length)
      const entry: Entry = {
        path,
        relativePath,
        size: 0,
        mode: info.mode & 0o777,
        modified: info.mtimeMs
      }
      if (info.isSymbolicLink()) {
        entry.link = await readlink(path)
        try {
          await stat(path)
        } catch {
          issues.push(`失效链接 · ${path}`)
        }
      } else if (info.isDirectory()) {
        entry.directory = true
        entries.push(entry)
        for (const child of await readdir(path)) {
          await visit(join(path, child))
        }
        return
      } else if (info.isFile()) {
        entry.size = info.size
        bytes += info.size
      } else {
        issues.push(`特殊文件 · ${path}`)
        return
      }
      entries.push(entry)
      if (entries.length % 1000 === 0) {
        progress(entries.length)
      }
    } catch {
      issues.push(`无法读取 · ${path}`)
    }
  }
  const resolved = new Set<string>()
  for (const path of new Set(sources.roots)) {
    if (!isAbsolute(path) || dirname(path) === path) {
      issues.push(`无效根目录 · ${path}`)
      continue
    }
    try {
      resolved.add(await realpath(path))
    } catch {
      issues.push(`源不可用 · ${path}`)
    }
  }
  for (const path of [...resolved].sort((a, b) => a.length - b.length)) {
    if (sourceBelow(path, destination) || sourceBelow(destination, path)) {
      throw new Error('备份目录与数据源重叠')
    }
    if (roots.some((root) => sourceBelow(root, path))) {
      continue
    }
    roots.push(path)
    await visit(path, true)
  }
  if (!entries.length) {
    throw new Error('没有可用数据源')
  }
  return {
    entries,
    roots,
    issues,
    skipped,
    bytes,
    home: sources.home,
    codexHomes: sources.codexHomes
  }
}

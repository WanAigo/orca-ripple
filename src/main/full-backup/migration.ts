import { absoluteSource, sourceBelow as below, sourceName, sourcePaths } from './source-path'
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, isAbsolute, resolve, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BackupState, ImportOptions } from '../../shared/full-backup'
import { isRepoOnCatalogHost } from '#shared/execution-host/execution-host'
import Database from '../sqlite/sync-database'
import { openWritableProfileStateDatabase } from '../persistence/profile-state/database/profile-state-database'
import { writeProfileStateDomains } from '../persistence/profile-state/documents/profile-state-domain-writes'
import { initializeJournalDomainDatabase } from '../native-chat/agent-session-journal/database/journal-domain-database'
import { mergePlan, profile } from './migration-plan'
import { copyHistory, history } from './migration-history'
import { applyCodex, codexPlan } from './codex-import'
import {
  MigrationFiles,
  copyTree,
  ensureSpace,
  fingerprint,
  readJson,
  recover,
  safePath,
  saveJson,
  stamp
} from './migration-files'
import type { Manifest } from './pack'
import { cleanJson, portableWritingSettings } from './content'

const profileFile = 'profiles/local-default/profile-state.db'
const historyFile = 'agent-session-domain.db'
const queue = 'pending-migration.json'
const result = 'migration-result.json'
type Request = NonNullable<BackupState['migration']>
type Archive = Manifest & { namespace: string }
function layout(archive: string, home: string, data: string, input?: ImportOptions) {
  if (!isAbsolute(archive) || resolve(archive) !== archive) {
    throw new Error('档案路径异常')
  }
  const files = safePath(archive, 'Files')
  const manifest = readJson(safePath(archive, 'manifest.json')) as Archive
  if (
    !/^[0-9a-f]{64}$/.test(manifest.namespace) ||
    readFileSync(safePath(archive, '.complete'), 'utf8') !== manifest.namespace
  ) {
    throw new Error('档案未完成')
  }
  const paths = manifest.entries.filter((x) => !x.omitted).map((x) => x.path)
  for (const path of paths) {
    sourceName(path)
  }
  const origin = sourcePaths(manifest.home ?? paths[0] ?? '/')
  const suffix = origin.sep + origin.normalize(profileFile)
  const sources = paths
    .filter((x) => x.endsWith(suffix))
    .map((x) => x.slice(0, -suffix.length))
    .filter((x) =>
      /[\\/](?:Application Support|AppData[\\/]Roaming)[\\/]orca(?:[ -]?(?:plus|ripple))?$/i.test(x)
    )
    .sort((a, b) => Number(/orca$/i.test(a)) - Number(/orca$/i.test(b)))
  const oldHome =
    manifest.home ??
    sources[0]?.split(/[\\/](?:Library[\\/]Application Support|AppData[\\/]Roaming)[\\/]/i)[0] ??
    paths.find((x) => /[\\/]\.codex[\\/]/.test(x))?.split(/[\\/]\.codex[\\/]/)[0]
  if (!oldHome) {
    throw new Error('无法识别旧用户目录')
  }
  sourceName(oldHome)
  function relative(root: string, path: string) {
    return origin.relative(root, path).split(origin.sep).join('/')
  }
  const source = input?.source || sources[0] || ''
  if (source && !sources.includes(source)) {
    throw new Error('请选择有效的配置来源')
  }
  const codexHome =
    manifest.codexHomes?.find((x) => x === origin.join(oldHome, '.codex')) ??
    manifest.codexHomes?.[0] ??
    origin.join(oldHome, '.codex')
  const codexSource = safePath(files, sourceName(codexHome))
  const options = input ?? {
    source,
    codex: paths.some(
      (path) =>
        below(codexHome, path) &&
        path.endsWith('.jsonl') &&
        origin.basename(path).startsWith('rollout-')
    ),
    workspace: !!source,
    plugins: !!source,
    location: 'archive',
    overwrite: false
  }
  if (
    !['archive', 'original', 'home'].includes(options.location) ||
    [options.codex, options.workspace, options.plugins, options.overwrite].some(
      (v) => typeof v !== 'boolean'
    ) ||
    (!options.codex && !options.workspace && !options.plugins)
  ) {
    throw new Error('请选择恢复内容')
  }
  if ((options.workspace || options.plugins) && !source) {
    throw new Error('缺少本地默认配置')
  }
  const changes: string[] = []
  if (manifest.issues.length) {
    changes.push(`快照有 ${manifest.issues.length} 项提示，详见档案 issues.json`)
  }
  const knownPaths = new Set(paths)
  const from = source ? safePath(files, sourceName(source)) : files
  const toCodex = join(home, '.codex')
  const rollbackKey = fingerprint([manifest.namespace, source])
  const receipts = safePath(data, 'migration-receipts')
  const done = (group: string) =>
    safePath(receipts, `${group === 'codex' ? manifest.namespace : rollbackKey}-${group}.json`)
  const active = {
    workspace: options.workspace && !existsSync(done('workspace')),
    codex: options.codex && !existsSync(done('codex')),
    plugins: options.plugins && !existsSync(done('plugins'))
  }
  for (const key of ['workspace', 'codex', 'plugins'] as const) {
    if (options[key] && !active[key]) {
      changes.push(`已导入 · ${key}`)
    }
  }
  const original = active.workspace ? profile(safePath(from, profileFile)) : undefined
  const targets = new Map<string, string>()
  const folders = (original?.values.get('repos') ?? []) as { path: string; connectionId?: string }[]
  const workspaces = (original?.values.get('folderWorkspaces') ?? []) as {
    folderPath: string
    connectionId?: string
  }[]
  const roots = manifest.roots.filter(
    (root) =>
      below(oldHome, root) &&
      root !== oldHome &&
      !/^(?:\.|(?:Library|AppData)(?:\/|$))/.test(relative(oldHome, root)) &&
      knownPaths.has(root) &&
      (folders.some((repo) => isRepoOnCatalogHost(repo) && below(root, repo.path)) ||
        workspaces.some((w) => isRepoOnCatalogHost(w) && below(root, w.folderPath)))
  )
  if (options.location !== 'archive' && active.workspace) {
    const movable = manifest.roots.filter(
      (root) =>
        roots.includes(root) ||
        (below(oldHome, root) &&
          root !== oldHome &&
          !/^(?:\.|(?:Library|AppData)(?:\/|$))/.test(relative(oldHome, root)) &&
          knownPaths.has(origin.join(root, '.git'))) ||
        root === origin.join(oldHome, 'orca/workspaces') ||
        root.startsWith(origin.join(oldHome, 'orca/workspaces') + origin.sep)
    )
    const conflict = movable.find(
      (root) =>
        !below(oldHome, root) ||
        !knownPaths.has(root) ||
        (options.location === 'original' && oldHome !== home) ||
        stamp(safePath(home, relative(oldHome, root)))
    )
    if (conflict) {
      changes.push(`原位置不可用或已占用，关联目录统一留在档案 · ${conflict}`)
    } else {
      for (const root of movable) {
        targets.set(root, safePath(home, relative(oldHome, root)))
      }
    }
  }
  function map(path: string) {
    if (!absoluteSource(path)) {
      return path
    }
    sourceName(path)
    if (below(codexHome, path)) {
      return join(toCodex, relative(codexHome, path))
    }
    for (const [root, to] of targets) {
      if (below(root, path)) {
        return join(to, relative(root, path))
      }
    }
    if (below(oldHome, path) || manifest.roots.some((root) => below(root, path))) {
      return join(files, sourceName(path))
    }
    return path
  }
  for (const repo of folders) {
    if (isRepoOnCatalogHost(repo)) {
      if (!below(oldHome, repo.path) && !manifest.roots.some((root) => below(root, repo.path))) {
        throw new Error('项目路径未包含在快照中')
      }
      if (!knownPaths.has(repo.path)) {
        changes.push(`缺少项目目录，保留注册信息 · ${repo.path}`)
      }
      changes.push(`${repo.path} → ${map(repo.path)}`)
    }
  }
  const incoming = active.workspace
    ? history(safePath(from, historyFile))
    : new Map<string, string>()
  const existing = active.workspace
    ? history(safePath(data, historyFile))
    : new Map<string, string>()
  const reuse = new Map(
    [...incoming].filter(([id, digest]) => digest === existing.get(id)).map(([id]) => [id, id])
  )
  const conflicts = [...incoming.keys()].filter((id) => existing.has(id) && !reuse.has(id))
  if (original) {
    const target = profile(safePath(data, profileFile))
    const currentIds = new Set(
      ((target.values.get('repos') as { id: string }[]) ?? []).map((x) => x.id)
    )
    const same = ((original.values.get('repos') as { id: string }[]) ?? []).filter((x) =>
      currentIds.has(x.id)
    )
    changes.unshift(
      `仓库 ${folders.length} · 同 ID ${same.length} · Orca 会话 ${incoming.size} · 去重 ${reuse.size} · 分叉保留 ${conflicts.length}`,
      options.overwrite
        ? '替换项目注册、工作区、Bot 和自动化列表，已有会话正文保留'
        : '保留本机项目和设置，迁入 Bot 与自动化暂停'
    )
  }
  const codex = active.codex ? codexPlan(codexSource, toCodex, map, options.overwrite) : undefined
  if (codex) {
    if (!codex.changes.length && !codex.assets.length) {
      throw new Error('档案缺少可迁移的 Codex 数据')
    }
    changes.unshift(
      `Codex ${codex.changes.length} · ${['新增', '补全', '去重', '分叉保留', '覆盖'].map((action) => `${action} ${codex.changes.filter((x) => x.action === action).length}`).join(' · ')}`
    )
    changes.push(
      ...codex.issues,
      ...codex.changes
        .filter((x) => ['覆盖', '分叉保留', '补全'].includes(x.action))
        .map((x) => `${x.action} · ${x.from} → ${x.id}`)
    )
  }
  if (active.plugins) {
    changes.push('插件与配置仅添加缺少的文件，已安装版本优先')
  }
  const needed =
    manifest.entries.reduce(
      (n, x) =>
        n +
        (targets.has(x.path) ||
        [codexHome, source].some((root) => root && below(root, x.path)) ||
        [...targets.keys()].some((root) => below(root, x.path))
          ? x.size
          : 0),
      0
    ) +
    [
      join(data, profileFile),
      join(data, historyFile),
      join(toCodex, 'thread_history_1.sqlite'),
      join(toCodex, 'state_5.sqlite')
    ].reduce((n, f) => n + (statSync(f, { throwIfNoEntry: false })?.size ?? 0), 0)
  ensureSpace(data, needed)
  changes.push(`预计额外空间 ${(needed / 1e9).toFixed(2)} GB`)
  const request: Request = {
    archive,
    sources,
    changes,
    options: { ...options, source },
    fingerprint: fingerprint([
      manifest.namespace,
      options,
      active,
      [...targets],
      [...incoming],
      conflicts,
      [...reuse],
      codex?.changes,
      codex?.assets
    ])
  }
  return {
    request,
    targets,
    codex,
    files,
    from,
    original,
    incoming,
    existing,
    reuse,
    map,
    active,
    done,
    oldHome,
    source
  }
}
export function inspectMigration(
  archive: string,
  home: string,
  data: string,
  input?: ImportOptions
) {
  return layout(archive, home, data, input).request
}
async function workspace(plan: ReturnType<typeof layout>, tx: MigrationFiles) {
  const { data, home } = tx
  const { original, source, files, from, oldHome, map, incoming, existing, reuse } = plan
  if (!original) {
    return
  }
  const target = join(data, profileFile)
  const profilePath = await tx.database(target)
  const current = profile(profilePath)
  const dest = join(data, historyFile)
  if (!existsSync(dest)) {
    await initializeJournalDomainDatabase(data)
  }
  const chatPath = await tx.database(dest)
  const origin = sourcePaths(source)
  const botRoot = /^orca$/i.test(origin.basename(source))
    ? origin.join(oldHome, '.orca/bots')
    : origin.join(source, 'bots')
  const merge = mergePlan(
    { source, target: data, botRoot, files, map, overwrite: plan.request.options.overwrite, reuse },
    original,
    current,
    [...incoming.keys()],
    new Set(existing.keys())
  )
  for (const copy of merge.copies) {
    safePath(files, copy.from)
    safePath(join(data, 'bots'), copy.to)
    const staged = tx.stage(copy.to)
    copyTree(copy.from, staged)
    const bot = readJson(safePath(staged, 'bot.json'))
    saveJson(join(staged, 'bot.json'), {
      ...JSON.parse(cleanJson(JSON.stringify(bot))),
      id: merge.ref(bot.id),
      folder: basename(copy.to),
      members: [],
      paused: true
    })
    if (!/^[a-zA-Z0-9_-]+$/.test(bot.id)) {
      throw new Error('Bot 标识不规范')
    }
    const memory = safePath(from, 'bot-memory-history', `${bot.id}.json`)
    if (existsSync(memory)) {
      copyTree(
        safePath(join(from, 'bot-memory-history'), memory),
        tx.stage(safePath(data, 'bot-memory-history', `${merge.ref(bot.id)}.json`))
      )
    }
  }
  for (const name of ['orcaplus-writing.json', 'orcaplus-work-mode.json']) {
    const file = safePath(from, name)
    const targetFile = safePath(data, name)
    if (existsSync(file) && !existsSync(targetFile)) {
      const value = readJson(file)
      const settings =
        name === 'orcaplus-writing.json'
          ? portableWritingSettings(value)
          : { modes: value.modes, rules: value.rules, cursor: 0, pending: [] }
      saveJson(tx.stage(targetFile), settings)
    }
  }
  const uploads = new Map<string, string>()
  const attachment = 'agent-session-attachments'
  const uploadRoot = safePath(from, attachment)
  if (existsSync(uploadRoot)) {
    for (const id of readdirSync(uploadRoot)) {
      const newId = existsSync(safePath(data, attachment, id)) ? randomUUID() : id
      uploads.set(id, newId)
      copyTree(safePath(uploadRoot, id), tx.stage(safePath(data, attachment, newId)))
    }
  }
  function pathFor(path: string) {
    const root = origin.join(source, attachment)
    if (below(root, path)) {
      const [id, ...parts] = origin.relative(root, path).split(origin.sep)
      return safePath(join(data, attachment), uploads.get(id) ?? id, ...parts)
    }
    return merge.pathFor(path)
  }
  const opened = openWritableProfileStateDatabase(profilePath, 'local-default')
  const db = opened.db
  try {
    db.prepare('ATTACH DATABASE ? AS history').run(chatPath)
    const sourceChat = safePath(from, historyFile)
    const read = existsSync(sourceChat) ? new Database(sourceChat, { readonly: true }) : undefined
    try {
      read?.exec('PRAGMA trusted_schema=OFF')
      writeProfileStateDomains(
        db,
        { expectedRevision: current.revision, replacements: merge.replacements },
        () => {
          const sessions = read
            ? copyHistory(read, db, merge.ref, home, new Set(reuse.keys()), pathFor, uploads)
            : []
          db.exec('CREATE TABLE IF NOT EXISTS history.orcaripple_imports(sessions TEXT NOT NULL)')
          db.prepare('INSERT INTO history.orcaripple_imports(sessions) VALUES(?)').run(
            JSON.stringify(sessions)
          )
        }
      )
    } finally {
      read?.close()
    }
  } finally {
    db.close()
  }
  profile(profilePath)
}
export function migrationStatus(data: string) {
  const path = join(data, queue)
  const report = join(data, result)
  return {
    scheduled: existsSync(path) ? String(readJson(path).archive) : undefined,
    result: existsSync(report) ? String(readJson(report).message) : undefined
  }
}
export function scheduleMigration(data: string, request?: Request) {
  const file = join(data, queue)
  if (!request) {
    rmSync(file, { force: true })
    return
  }
  if (existsSync(file)) {
    throw new Error('请先撤销待处理任务')
  }
  saveJson(file, request)
}
export async function resumeMigration(data: string, home: string) {
  recover(data, home)
  const file = safePath(data, queue)
  if (!existsSync(file)) {
    return
  }
  const request = readJson(file) as Request
  if (!existsSync(request.archive)) {
    saveJson(join(data, result), { message: '等待连接档案目录' })
    return
  }
  let tx: MigrationFiles | undefined
  try {
    const plan = layout(request.archive, home, data, request.options)
    if (!Object.values(plan.active).some(Boolean)) {
      rmSync(file)
      return
    }
    if (plan.request.fingerprint !== request.fingerprint) {
      throw new Error('数据已变化，请撤销后重新预览')
    }
    tx = new MigrationFiles(data, home)
    for (const [root, to] of plan.targets) {
      copyTree(safePath(plan.files, sourceName(root)), tx.stage(to))
    }
    if (plan.codex) {
      await applyCodex(plan.codex, tx)
    }
    if (plan.active.workspace) {
      await workspace(plan, tx)
    }
    if (plan.active.plugins) {
      for (const folder of ['plugins', 'plugins-data']) {
        const dir = safePath(plan.from, folder)
        if (!existsSync(dir)) {
          continue
        }
        for (const name of readdirSync(dir)) {
          const target = safePath(data, folder, name)
          if (!existsSync(target)) {
            copyTree(safePath(dir, name), tx.stage(target))
          }
        }
      }
    }
    for (const [name, active] of Object.entries(plan.active)) {
      if (active) {
        saveJson(tx.stage(plan.done(name)), { archive: request.archive, at: Date.now() })
      }
    }
    if (plan.codex) {
      saveJson(tx.stage(join(data, 'codex-import-status.json'), true), {
        ids: plan.codex.changes.map((x) => x.id)
      })
    }
    await tx.commit()
    rmSync(file)
    saveJson(join(data, result), {
      message: `已迁入 · 回滚快照 ${tx.dir}${plan.codex ? ' · 启动 Codex 后检查原生索引' : ''}`
    })
  } catch (error) {
    if (existsSync(join(data, 'import-rollback.json'))) {
      throw error
    }
    if (tx && !existsSync(join(tx.dir, 'changes.json'))) {
      rmSync(tx.dir, { recursive: true, force: true })
    }
    saveJson(join(data, result), {
      message: `迁移暂停 · ${error instanceof Error ? error.message : '请检查档案'}`
    })
  }
}

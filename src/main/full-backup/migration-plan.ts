import { absoluteSource, referenceSplit, sourceBelow, sourceName, sourcePaths } from './source-path'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BotSchema } from '../../shared/bots/core/bot-record-schemas'
import { readProfileStateDomains } from '../persistence/profile-state/documents/profile-state-domain-reader'
import { cleanJson } from './content'

const lists = [
  'repos',
  'projects',
  'projectHostSetups',
  'projectGroups',
  'folderWorkspaces',
  'bots',
  'automations'
]
const maps = [
  'worktreeMeta',
  'worktreeLineageById',
  'workspaceLineageByChildKey',
  'worktreeIdentityAliases',
  'worktreeMetaByIdentity',
  'sparsePresetsByRepo'
]
type Row = Record<string, unknown> & { id: string }
export function profile(path: string) {
  const read = readProfileStateDomains(path, 'local-default', [...lists, ...maps, 'ui', 'settings'])
  if (read.kind !== 'values') {
    throw new Error('无法读取本地默认配置')
  }
  return read
}
export type Locations = {
  source: string
  target: string
  botRoot: string
  files: string
  map: (path: string) => string
  overwrite: boolean
  reuse: Map<string, string>
}
export function mergePlan(
  paths: Locations,
  source: ReturnType<typeof profile>,
  target: ReturnType<typeof profile>,
  sourceSessions: string[],
  existingSessions: Set<string>
) {
  const origin = sourcePaths(paths.source)
  const ids = new Map<string, string>()
  const roots = new Map<string, string>([[paths.botRoot, join(paths.target, 'bots')]])
  const copies: { from: string; to: string }[] = []
  const skip = new Set<Row>()
  const original = (domain: string): Row[] => (source.values.get(domain) as Row[]) ?? []
  const existing = (domain: string): Row[] =>
    paths.overwrite ? [] : ((target.values.get(domain) as Row[]) ?? [])
  const used = new Set(lists.flatMap((domain) => existing(domain).map((row) => row.id)))
  const botNames = new Set(existing('bots').map((row) => row.name))
  const botFolders = new Set(existing('bots').map((row) => row.folder))
  const bots = new Map<string, { folder: string; name: string }>()
  for (const raw of original('bots')) {
    const bot = BotSchema.parse(raw)
    let folder = bot.folder,
      name = bot.name
    for (let n = 2; botFolders.has(folder) || existsSync(join(paths.target, 'bots', folder)); n++) {
      folder = `${bot.folder}-${n}`
    }
    for (let n = 2; botNames.has(name); n++) {
      name = `${bot.name.slice(0, 48)} (迁入 ${n})`
    }
    botFolders.add(folder)
    botNames.add(name)
    bots.set(bot.id, { folder, name })
    const from = origin.join(paths.botRoot, bot.folder),
      to = join(paths.target, 'bots', folder)
    roots.set(from, to)
    copies.push({ from: join(paths.files, sourceName(from)), to })
  }
  function pathFor(path: string) {
    if (!absoluteSource(path)) {
      return path
    }
    for (const [root, to] of [...roots].toReversed()) {
      if (sourceBelow(root, path)) {
        return join(to, origin.relative(root, path).split(origin.sep).join('/'))
      }
    }
    return paths.map(path)
  }
  for (const domain of lists) {
    for (const row of original(domain)) {
      if (!row.id) {
        throw new Error('记录缺少标识')
      }
      let same: Row | undefined
      if (domain === 'repos' || domain === 'folderWorkspaces' || domain === 'projectGroups') {
        const key =
          domain === 'repos' ? 'path' : domain === 'folderWorkspaces' ? 'folderPath' : 'parentPath'
        const path = row[key]
        if (typeof path === 'string' && path && !row.connectionId) {
          same = existing(domain).find((old) => !old.connectionId && old[key] === pathFor(path))
        }
      } else if (
        domain === 'projects' &&
        Array.isArray(row.sourceRepoIds) &&
        row.sourceRepoIds.length
      ) {
        same = existing(domain).find(
          (old) =>
            Array.isArray(old.sourceRepoIds) &&
            JSON.stringify(old.sourceRepoIds) ===
              JSON.stringify((row.sourceRepoIds as string[]).map((id) => ids.get(id) ?? id))
        )
      } else if (domain === 'projectHostSetups') {
        same = existing(domain).find(
          (old) =>
            old.repoId === ids.get(String(row.repoId)) &&
            old.projectId === ids.get(String(row.projectId)) &&
            old.hostId === row.hostId
        )
      }
      if (same) {
        skip.add(row)
      }
      const id = same?.id ?? ids.get(row.id) ?? (used.has(row.id) ? randomUUID() : row.id)
      ids.set(row.id, id)
      used.add(id)
    }
  }
  for (const id of sourceSessions) {
    ids.set(id, paths.reuse.get(id) ?? (existingSessions.has(id) ? randomUUID() : id))
  }
  function ref(value: string): string {
    if (ids.has(value)) {
      return ids.get(value)!
    }
    if (value.startsWith('folder:')) {
      return `folder:${ids.get(value.slice(7)) ?? value.slice(7)}`
    }
    if (value.startsWith('worktree:')) {
      return `worktree:${ref(value.slice(9))}`
    }
    if (value.startsWith('local|')) {
      return `local|${ref(value.slice(6))}`
    }
    const split = referenceSplit(value)
    if (split > 0) {
      const repo = value.slice(0, split)
      return `${ids.get(repo) ?? repo}::${pathFor(value.slice(split + 2))}`
    }
    return value
  }
  function remap(value: unknown, key = ''): unknown {
    if (typeof value === 'string') {
      if (/^(path|folderPath|parentPath|cwd|directory)$/i.test(key)) {
        return pathFor(value)
      }
      if (/^(name|displayName|prompt|comment|description|precheck|folder|avatar)$/i.test(key)) {
        return value
      }
      return ref(value)
    }
    if (Array.isArray(value)) {
      return value.map((v) => remap(v, key))
    }
    if (value && typeof value === 'object') {
      const remote = Boolean((value as Row).connectionId)
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          ref(k),
          remote && /^(path|folderPath|parentPath|cwd|directory)$/i.test(k) ? v : remap(v, k)
        ])
      )
    }
    return value
  }
  const replacements = []
  for (const domain of lists) {
    const added = original(domain)
      .filter((row) => !skip.has(row))
      .map((raw) => {
        const row = remap(JSON.parse(cleanJson(JSON.stringify(raw)))) as Row
        if (domain === 'automations') {
          return { ...row, enabled: false, nextRunAt: null }
        }
        if (domain !== 'bots') {
          return row
        }
        const {
          id,
          folderWorkspaceId,
          agent,
          avatar,
          avatarColor,
          avatarOutfit,
          avatarRevision,
          launch,
          sidebarOrder,
          skillProjects,
          notifications,
          projectId,
          chatSessionId,
          chatStartedAt,
          chatAgent,
          createdAt,
          updatedAt
        } = row
        return BotSchema.parse({
          id,
          ...bots.get(raw.id),
          hostId: raw.hostId,
          folderWorkspaceId,
          agent,
          avatar,
          avatarColor,
          avatarOutfit,
          avatarRevision,
          launch,
          sidebarOrder,
          skillProjects,
          notifications,
          projectId,
          chatSessionId,
          chatStartedAt,
          chatAgent,
          createdAt,
          updatedAt,
          paused: true,
          members: [],
          slack: null
        })
      })
    if (added.length || paths.overwrite) {
      replacements.push({ domain, payload: JSON.stringify([...existing(domain), ...added]) })
    }
  }
  for (const domain of maps) {
    if (!source.values.has(domain)) {
      continue
    }
    const incoming = remap(source.values.get(domain)) as Record<string, unknown>
    const local = paths.overwrite
      ? {}
      : (target.values.get(domain) as Record<string, unknown> | undefined)
    replacements.push({ domain, payload: JSON.stringify({ ...incoming, ...local }) })
  }
  const settings = (target.values.get('settings') ?? {}) as Record<string, unknown>
  const preferences = (source.values.get('settings') ?? {}) as Record<string, unknown>
  const safeSettings = { ...settings }
  for (const key of [
    'theme',
    'editorFontSize',
    'terminalFontSize',
    'pluginAppTheme',
    'pluginAppThemeLight',
    'pluginAppThemeDark',
    'pluginIconTheme',
    'showAutomationsButton',
    'showPluginsButton',
    'botsEnabled'
  ]) {
    if ((paths.overwrite || settings[key] === undefined) && preferences[key] !== undefined) {
      safeSettings[key] = preferences[key]
    }
  }
  if (Object.keys(safeSettings).length) {
    replacements.push({ domain: 'settings', payload: JSON.stringify(safeSettings) })
  }
  const ui = (target.values.get('ui') ?? {}) as Record<string, unknown>
  const incomingUi = remap(source.values.get('ui') ?? {}) as Record<string, unknown>
  const merged = { ...ui }
  for (const key of ['manualRepoOrder', 'activityBarBotOrder', 'workspaceHostOrder']) {
    const order = incomingUi[key]
    if (Array.isArray(order)) {
      merged[key] = [
        ...new Set([...(paths.overwrite ? [] : Array.isArray(ui[key]) ? ui[key] : []), ...order])
      ]
    }
  }
  if (paths.overwrite || !existing('repos').length) {
    for (const key of ['groupBy', 'sortBy', 'projectOrderBy']) {
      if (incomingUi[key]) {
        merged[key] = incomingUi[key]
      }
    }
  }
  replacements.push({ domain: 'ui', payload: JSON.stringify(merged) })
  return {
    replacements,
    copies,
    ref,
    pathFor,
    conflicts: [...ids].filter(([a, b]) => a !== b).length
  }
}

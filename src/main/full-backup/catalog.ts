import { absoluteSource, sourceName, referenceSplit } from './source-path'
import { hash } from 'node:crypto'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

type Relation = { id: string; name?: string; displayName?: string; conversationName?: string }
type RecordGroup = { kind: string; records: Relation[] }

export async function buildCatalog(
  stage: string,
  destination: string,
  namespace: string,
  databases: string[],
  issues: string[]
): Promise<void> {
  const groups: RecordGroup[] = []
  const ids = new Set<string>()
  const transcripts = new Map<string, string>()
  const output = join(stage, 'Conversations')
  await mkdir(output, { mode: 0o700 })
  for (const [index, path] of databases.entries()) {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      db.exec('PRAGMA trusted_schema=OFF')
      if (path.endsWith('profile-state.db')) {
        const worktrees: Relation[] = []
        for (const row of db
          .prepare(
            "SELECT part_key,payload FROM profile_state_document_parts WHERE domain='worktreeMeta'"
          )
          .iterate()) {
          const [id] = JSON.parse(String(row.part_key))
          const split = referenceSplit(id)
          if (split === -1) {
            continue
          }
          const folderPath = id.slice(split + 2)
          const record = {
            id,
            folderPath,
            displayName:
              JSON.parse(String(row.payload)).displayName || folderPath.split(/[\\/]/).pop()
          }
          worktrees.push(record)
        }
        groups.push({ kind: 'worktrees', records: worktrees })
        for (const { domain, payload } of db
          .prepare(
            "SELECT domain,payload FROM profile_state_documents WHERE domain IN ('projects','projectGroups','projectHostSetups','repos','folderWorkspaces','automations','bots')"
          )
          .all()) {
          const records: Relation[] = JSON.parse(String(payload))
          if (Array.isArray(records)) {
            groups.push({ kind: String(domain), records })
            for (const record of records) {
              if (record.id) {
                ids.add(record.id)
              }
            }
          }
        }
        continue
      }
      const records: Relation[] = []
      const rows = db.prepare(
        'SELECT payload_json,message_role FROM journal_items WHERE session_id=? AND message_role IS NOT NULL ORDER BY epoch,ordinal'
      )
      for (const row of db
        .prepare('SELECT session_id,record_json FROM agent_session_records')
        .iterate()) {
        const id = String(row.session_id)
        ids.add(id)
        const name = `${index}-${hash('sha256', id)}.txt`
        transcripts.set(id, name)
        const record = JSON.parse(String(row.record_json))
        records.push({ ...record, id, transcript: `Conversations/${name}` })
        const out = await open(join(output, name), 'wx', 0o600)
        try {
          let buffer = ''
          for (const item of rows.iterate(id)) {
            const body = JSON.parse(String(item.payload_json))?.body
            const text = body?.blocks
              ?.map((block: { text?: string }) => block.text)
              .filter(Boolean)
              .join('\n')
            buffer += `[${item.message_role}]\n${text || item.payload_json}\n\n`
            if (buffer.length > 256 * 1024) {
              await out.writeFile(buffer)
              buffer = ''
            }
          }
          await out.writeFile(buffer)
        } finally {
          await out.close()
        }
      }
      groups.push({ kind: 'sessions', records })
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code !== 'ERR_SQLITE_ERROR') {
        throw error
      }
      issues.push(`离线索引生成不完整 · ${index + 1}`)
    } finally {
      db.close()
    }
  }
  function remap(key: string, value: unknown): unknown {
    if (key === 'enabled') {
      return false
    }
    if (key === 'paused') {
      return true
    }
    if (typeof value !== 'string') {
      return value
    }
    if (ids.has(value)) {
      return `${namespace}:${value}`
    }
    if (
      absoluteSource(value) &&
      !value.includes('/../') &&
      /path|folder|cwd|directory/i.test(key)
    ) {
      return join(destination, 'Files', sourceName(value))
    }
    const split = referenceSplit(value)
    if (split > 0 && ids.has(value.slice(0, split))) {
      return `${namespace}:${value.slice(0, split)}::${join(destination, 'Files', sourceName(value.slice(split + 2)))}`
    }
    return value
  }
  await writeFile(join(stage, 'catalog.json'), JSON.stringify({ namespace, groups }, remap, 2), {
    mode: 0o600
  })
  const sections: Record<string, string> = {
    bots: 'Bot',
    sessions: '原生会话',
    projects: '项目',
    folderWorkspaces: '文件夹工作区',
    automations: '自动化（已停用）'
  }
  const html = [
    '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>OrcaRipple 离线档案</title><h1>OrcaRipple 离线档案</h1><a href="Files/">源文件</a> · <a href="catalog.json">关联索引</a> · <a href="issues.json">故障清单</a>'
  ]
  for (const { kind, records } of groups) {
    if (!sections[kind]) {
      continue
    }
    html.push(`<h2>${sections[kind]} (${records.length})</h2><ul>`)
    for (const record of records) {
      const text = String(record.conversationName || record.displayName || record.name || record.id)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
      const name = transcripts.get(
        'chatSessionId' in record ? String(record.chatSessionId) : record.id
      )
      html.push(name ? `<li><a href="Conversations/${name}">${text}</a></li>` : `<li>${text}</li>`)
    }
    html.push('</ul>')
  }
  html.push('</html>')
  await writeFile(join(stage, 'index.html'), html.join('\n'), { mode: 0o600 })
}

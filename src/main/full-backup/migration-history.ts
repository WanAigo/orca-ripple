import { absoluteSource } from './source-path'
import { existsSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isPersistedAgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { foundAgentSessionRecord } from '../runtime/agent-session/records/agent-session-record-founding'
import type Database from '../sqlite/sync-database'
import type { ReadLibrary } from '../../shared/full-backup'

export const historyTables = [
  'journal_chat_state',
  'journal_items',
  'journal_item_aliases',
  'journal_item_tombstones',
  'journal_removed_turns',
  'journal_item_subagent_names',
  'journal_text_tail',
  'agent_session_attachment_claims'
]
export function copyHistory(
  from: Database.Database,
  to: Database.Database,
  ref: (id: string) => string,
  home: string,
  skip: Set<string>,
  map: (path: string) => string,
  uploads: Map<string, string>
) {
  const insert = to.prepare(
    'INSERT INTO history.agent_session_records(session_id,record_json) VALUES(?,?)'
  )
  const sessions: string[] = []
  for (const row of from
    .prepare('SELECT session_id,record_json FROM agent_session_records')
    .iterate()) {
    const record = JSON.parse(String(row.record_json))
    if (!isPersistedAgentSessionRecord(record) || record.sessionId !== row.session_id) {
      throw new Error('原生会话格式不兼容')
    }
    if (skip.has(record.sessionId)) {
      continue
    }
    const sessionId = ref(record.sessionId)
    const accountHome = record.accountHome
    if ('variable' in accountHome) {
      const folder = (
        {
          CODEX_HOME: '.codex',
          CLAUDE_CONFIG_DIR: '.claude',
          PI_CODING_AGENT_DIR: '.pi/agent'
        } as Record<string, string>
      )[accountHome.variable]
      if (folder) {
        accountHome.path = join(home, folder)
      }
    }
    const next = foundAgentSessionRecord(
      {
        sessionId,
        provider: record.provider,
        accountHome,
        conversationName: record.conversationName,
        launchDirectory: record.launchDirectory ? map(record.launchDirectory) : undefined,
        location: { ...record.location, workspaceId: ref(record.location.workspaceId) }
      },
      { claimKeyId: randomUUID(), now: record.createdAt }
    )
    next.updatedAt = record.updatedAt
    if (!isPersistedAgentSessionRecord(next)) {
      throw new Error('迁入会话校验失败')
    }
    insert.run(sessionId, JSON.stringify(next))
    sessions.push(sessionId)
  }
  for (const table of historyTables) {
    const columns = to
      .prepare(`PRAGMA history.table_info(${table})`)
      .all()
      .map((row) => String(row.name))
      .filter(
        (key) =>
          table !== 'journal_chat_state' ||
          (!key.startsWith('queue_') && key !== 'submissions_revision')
      )
    const write = to.prepare(
      `INSERT INTO history.${table} (${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`
    )
    const fields = columns.map((key) => `"${key}"`).join(',')
    for (const row of from
      .prepare(
        `SELECT ${fields} FROM ${table} WHERE session_id IN (SELECT session_id FROM agent_session_records)`
      )
      .iterate()) {
      if (skip.has(String(row.session_id))) {
        continue
      }
      if (table === 'agent_session_attachment_claims') {
        row.upload_id = uploads.get(String(row.upload_id)) ?? row.upload_id
      }
      row.session_id = ref(String(row.session_id))
      if (table === 'journal_chat_state') {
        row.workspace_id = ref(String(row.workspace_id))
        row.retained_sequence = row.last_sequence
        row.highest_fence = 0
        row.accepted_handover_sequence = 0
      }
      if (table === 'journal_items') {
        const payload = JSON.parse(String(row.payload_json))
        if (row.lifecycle_state === 'running') {
          if (row.kind === 'turn') {
            row.lifecycle_state = 'interrupted'
            row.turn_completed_at = Date.now()
            Object.assign(payload.body, {
              state: 'interrupted',
              outcome: 'cancellation',
              completedAt: row.turn_completed_at
            })
          } else {
            row.lifecycle_state = 'failed'
            Object.assign(payload.body, { state: 'failed', endedAs: 'interrupted' })
          }
        }
        const text = JSON.stringify(payload, (key, value) => {
          if (typeof value !== 'string') {
            return value
          }
          if (key === 'path' && absoluteSource(value)) {
            return map(value)
          }
          if (key === 'uploadId') {
            return uploads.get(value) ?? value
          }
          if (['sessionId', 'workspaceId', 'botId', 'projectId'].includes(key)) {
            return ref(value)
          }
          return value
        })
        if (text !== row.payload_json) {
          row.payload_json = text
          row.wire_json = null
          row.wire_blob = null
          row.wire_version = 1
          row.wire_bytes = null
        }
        row.live_work = 0
        row.launch_account_json = null
        row.execution_owner = null
        row.item_owner_json = null
      }
      write.run(...columns.map((k) => row[k]))
    }
  }
  return sessions
}

export const migratedHistory: ReadLibrary = async (data, id) => {
  const db = new DatabaseSync(join(data, 'agent-session-domain.db'), { readOnly: true })
  try {
    if (
      !db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orcaripple_imports'")
        .get()
    ) {
      return { items: [] }
    }
    const rows = db
      .prepare(
        `SELECT session_id,record_json FROM agent_session_records WHERE session_id IN (SELECT value FROM orcaripple_imports,json_each(orcaripple_imports.sessions)) ORDER BY json_extract(record_json,'$.updatedAt') DESC`
      )
      .all()
    if (!id) {
      return {
        items: rows.map((row) => {
          const record = JSON.parse(String(row.record_json))
          return {
            name: record.conversationName || String(row.session_id),
            group: record.provider,
            kind: 'file',
            path: String(row.session_id)
          }
        })
      }
    }
    if (!rows.some((row) => row.session_id === id)) {
      throw new Error('未找到迁入会话')
    }
    let text = ''
    for (const row of db
      .prepare(
        `SELECT message_role,payload_json FROM journal_items WHERE session_id=? AND message_role IN ('user','assistant') AND hidden=0 ORDER BY epoch DESC,ordinal DESC`
      )
      .iterate(id)) {
      const blocks = JSON.parse(String(row.payload_json))?.body?.blocks
      if (!Array.isArray(blocks)) {
        continue
      }
      const content = blocks
        .map((block) => block?.text)
        .filter(Boolean)
        .join('\n')
      if (content) {
        text = `[${row.message_role}]\n${content}\n\n${text}`
      }
      if (text.length > 1000000) {
        break
      }
    }
    return { items: [], text: text.slice(-1000000), truncated: text.length > 1000000 }
  } finally {
    db.close()
  }
}

export function history(path: string) {
  const summaries = new Map<string, string>()
  if (!existsSync(path)) {
    return summaries
  }
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; BEGIN')
    const items = db.prepare(
      'SELECT item_id,payload_json FROM journal_items WHERE session_id=? ORDER BY epoch,ordinal'
    )
    for (const { session_id } of db
      .prepare('SELECT session_id FROM agent_session_records')
      .iterate()) {
      const digest = createHash('sha256')
      const id = String(session_id)
      for (const row of items.iterate(id)) {
        digest.update(JSON.stringify(row))
      }
      summaries.set(id, digest.digest('hex'))
    }
  } finally {
    db.close()
  }
  return summaries
}

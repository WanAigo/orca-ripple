import { parentPort } from 'node:worker_threads'
import { existsSync } from 'node:fs'
import Database from '../sqlite/sync-database'
import { estimate, save, type Progress } from './engine'
import { preview, restore } from './import'
import { discover } from './sources'
import type { Target } from './pack'
import { codexStatus } from './codex-import'
import { inspectMigration, migrationStatus, scheduleMigration, resumeMigration } from './migration'
import { migratedHistory } from './migration-history'
import { readLibrary } from './library'

const port = parentPort!
const sources = (data: string, home: string, appData: string) => discover(home, appData, data)
function operations(progress: Progress) {
  return {
    resumeMigration,
    migrationStatus,
    inspectMigration,
    scheduleMigration,
    codexStatus,
    migratedHistory,
    readLibrary,
    preview,
    restore: (source: string, target: Target, secret: string, id: string, path?: string) =>
      restore(source, target, secret, id, progress, path),
    async estimate(data: string, home: string, appData: string, target: Target) {
      const plan = await estimate(await sources(data, home, appData), target, progress)
      return { bytes: plan.bytes, count: plan.entries.length, issues: plan.issues }
    },
    async save(data: string, home: string, appData: string, target: Target, secret: string) {
      return save(await sources(data, home, appData), target, secret, progress)
    },
    lastSubmission(file: string) {
      if (!existsSync(file)) {
        return 0
      }
      const db = new Database(file, { readonly: true, fileMustExist: true, timeout: 50 })
      try {
        return Number(
          db.prepare('SELECT max(rowid) AS last FROM journal_submission_attempts').get()?.last ?? 0
        )
      } finally {
        db.close()
      }
    },
    readSubmissions
  }
}
export type DataOperations = ReturnType<typeof operations>
port.on(
  'message',
  async ({ id, action, args }: { id: number; action: keyof DataOperations; args: unknown[] }) => {
    try {
      const handlers = operations((...values) => port.postMessage({ id, progress: values }))
      const result = await Reflect.apply(handlers[action], undefined, args)
      port.postMessage({ id, result })
    } catch (error) {
      port.postMessage({ id, error: error instanceof Error ? error.message : '数据处理失败' })
    }
  }
)
const query = `SELECT s.rowid AS position,s.dispatch_state,s.session_id,s.message_id,s.submitted_at,c.workspace_id,
  CASE WHEN s.current=1 AND s.admitted_personal=1 AND s.dispatch_state='accepted'
    AND j.hidden=0 AND j.root=1 AND j.kind='message' AND j.message_role='user'
    AND length(cast(j.payload_json AS blob))<=16384 THEN j.payload_json END AS payload
  FROM journal_submission_attempts s
  LEFT JOIN journal_chat_state c ON c.session_id=s.session_id AND c.epoch=s.epoch
  LEFT JOIN journal_items j ON j.session_id=s.session_id AND j.epoch=s.epoch AND j.item_id=s.item_id
  WHERE `

function readSubmissions(file: string, state: { cursor: number; pending?: number[] }) {
  const db = new Database(file, { readonly: true, fileMustExist: true, timeout: 50 })
  try {
    const rows = db.prepare(`${query}s.rowid>? ORDER BY s.rowid LIMIT 128`).all(state.cursor)
    const pending = new Set(state.pending ?? [])
    const retries = pending.size
      ? db
          .prepare(`${query}s.rowid IN (${Array.from(pending, () => '?').join(',')})`)
          .all(...pending)
      : []
    return { rows, retries }
  } finally {
    db.close()
  }
}

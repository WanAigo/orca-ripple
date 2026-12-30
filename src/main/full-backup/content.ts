import { hash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { Preferences, WritingTemplate } from '../../shared/orcaripple'
import type { Entry } from './sources'

const sensitive =
  /password|credential|(?:access|refresh|auth|session|bearer)token|^token$|serverBinding|apiKey|secret|privateKey|authorization|cookie|^env$|shellEnvironmentVariables|agentDefaultEnv/i

export function cleanJson(text: string): string {
  return JSON.stringify(JSON.parse(text), (key, value) =>
    sensitive.test(key.replace(/[-_]/g, '')) ? undefined : value
  )
}

export function portableWritingSettings({
  settings,
  templates
}: {
  settings: Preferences
  templates?: WritingTemplate[]
}) {
  return {
    settings: {
      ...settings,
      predict: { ...settings.predict, hasKey: false },
      enhance: { ...settings.enhance, hasKey: false }
    },
    templates: templates?.map(({ id, name, text }) => ({ id, name, text })),
    secrets: {}
  }
}

async function snapshot(path: string, target: string): Promise<void> {
  const source = new DatabaseSync(path, { readOnly: true })
  try {
    // Pin the WAL snapshot so concurrent log appends cannot restart every backup step.
    source.exec('BEGIN; SELECT count(*) FROM sqlite_schema')
    await backup(source, target, { rate: 512 })
  } finally {
    source.close()
  }
  const copy = new DatabaseSync(target)
  try {
    copy.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE')
    if (/^(state_\d+|memories(?:_v2)?_\d+)\.sqlite$/.test(basename(path))) {
      copy.exec('PRAGMA secure_delete=ON')
      for (const table of ['remote_control_enrollments', 'jobs', 'external_agent_config_imports']) {
        if (copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
          copy.exec(`DELETE FROM ${table}`)
        }
      }
      copy.exec('VACUUM')
    }
    if (basename(path) === 'profile-state.db') {
      copy.exec('PRAGMA secure_delete=ON; BEGIN')
      for (const table of ['profile_state_documents', 'profile_state_document_parts']) {
        const update = copy.prepare(
          `UPDATE ${table} SET payload=?,content_hash=? WHERE domain=? AND payload=?`
        )
        const rows = copy
          .prepare(
            `SELECT domain,payload FROM ${table} WHERE domain IN ('settings','bots','automations','sshTargets','workspaceSession')`
          )
          .all()
        for (const { domain, payload } of rows) {
          const clean = cleanJson(String(payload))
          if (clean !== payload) {
            update.run(clean, hash('sha256', clean), domain, payload)
          }
        }
      }
      copy.exec('COMMIT; VACUUM')
    }
    if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
      throw new Error('数据库校验失败')
    }
  } finally {
    copy.close()
  }
}

export async function* contents(entry: Entry, scratch: string): AsyncGenerator<Buffer> {
  const { path } = entry
  const name = basename(path)
  const dbPath = join(scratch, 'copy.db')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const before = await file.stat()
    if (!before.isFile()) {
      throw new Error('源类型已变更')
    }
    if (/\.(sqlite3?|db)$/i.test(path)) {
      const header = Buffer.alloc(16)
      await file.read(header, 0, 16, 0)
      if (header.toString() === 'SQLite format 3\0') {
        try {
          await snapshot(path, dbPath)
          const db = await open(dbPath, 'r')
          try {
            for await (const data of db.createReadStream({
              highWaterMark: 1024 * 1024,
              autoClose: false
            })) {
              yield data
            }
          } finally {
            await db.close()
          }
        } finally {
          await rm(dbPath, { force: true })
        }
        return
      }
      if (name === 'profile-state.db' || name === 'agent-session-domain.db') {
        throw new Error('数据库不可读')
      }
    }
    entry.modified = before.mtimeMs
    if (name.endsWith('.jsonl') && before.size > 0) {
      let total = 0
      for await (const data of file.createReadStream({
        highWaterMark: 1024 * 1024,
        end: before.size - 1,
        autoClose: false
      })) {
        total += data.length
        yield data
      }
      if (total !== before.size) {
        throw new Error('会话日志读取中断')
      }
    } else if (name === 'orcaplus-writing.json') {
      const saved = JSON.parse(await file.readFile('utf8'))
      yield Buffer.from(JSON.stringify(portableWritingSettings(saved)))
    } else if (
      /^(settings|storage|bot|orca-state|orca-profile-index|\.codex-global-state)\.json$/i.test(
        name
      )
    ) {
      yield Buffer.from(cleanJson(await file.readFile('utf8')))
    } else if (name === 'config.toml' || /[\\/]\.git[\\/]config$/i.test(path)) {
      const text = await file.readFile('utf8')
      yield Buffer.from(
        text
          .replace(
            /^.*(?:password|token|api[_-]?key|secret|authorization|extraheader|credential|env\s*=).*$/gim,
            ''
          )
          .replace(/(https?:\/\/)[^/\s]+@/gi, '$1')
      )
    } else if (before.size <= 128 * 1024) {
      yield await readFile(file)
    } else {
      for await (const data of file.createReadStream({
        highWaterMark: 1024 * 1024,
        autoClose: false
      })) {
        yield data
      }
    }
    const after = await file.stat()
    if (name.endsWith('.jsonl') && before.size > 0 && after.size > before.size) {
      return
    }
    if (before.ctimeMs !== after.ctimeMs || before.size !== after.size) {
      throw new Error('读取时文件有变更')
    }
  } finally {
    await file.close()
  }
}

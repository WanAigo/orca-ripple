import { absoluteSource } from './source-path'
import { createHash } from 'node:crypto'
import {
  openSync,
  closeSync,
  readSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  copyFileSync
} from 'node:fs'
import { basename, join, relative } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { fingerprint, readJson, type MigrationFiles, safePath, stamp } from './migration-files'

function* lines(path: string) {
  const file = openSync(path, 'r')
  const buffer = Buffer.alloc(256 * 1024)
  const tail: Buffer[] = []
  try {
    for (;;) {
      const count = readSync(file, buffer, 0, buffer.length, null)
      if (!count) {
        break
      }
      const block = buffer.subarray(0, count)
      let start = 0
      for (let end = block.indexOf(10); end !== -1; end = block.indexOf(10, start)) {
        tail.push(block.subarray(start, end))
        yield Buffer.concat(tail).toString('utf8')
        tail.length = 0
        start = end + 1
      }
      if (start < count) {
        tail.push(Buffer.from(block.subarray(start)))
      }
    }
    if (tail.length) {
      yield Buffer.concat(tail).toString('utf8')
    }
  } finally {
    closeSync(file)
  }
}
function firstRecord(path: string) {
  for (const line of lines(path)) {
    return JSON.parse(line)
  }
  throw new Error('缺少会话头')
}
function compare(source: string, existing: string, transform: (line: string) => string) {
  const digest = createHash('sha256')
  const local = existsSync(existing) ? lines(existing) : undefined
  let action = local ? '去重' : '新增'
  try {
    for (const line of lines(source)) {
      const value = transform(line)
      digest.update(value).update('\n')
      if (!local || action !== '去重') {
        continue
      }
      const next = local.next()
      if (next.done) {
        action = '补全'
      } else if (JSON.stringify(JSON.parse(next.value)) !== value) {
        action = '分叉保留'
      }
    }
    return { action, digest: digest.digest('hex') }
  } finally {
    local?.return(undefined)
  }
}
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
function files(root: string): string[] {
  if (!existsSync(root)) {
    return []
  }
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => join(x.parentPath, x.name))
    .sort()
}
function rollouts(root: string) {
  const result = new Map<string, string>()
  for (const group of ['sessions', 'archived_sessions']) {
    for (const path of files(safePath(root, group))) {
      const id = basename(path).match(/^rollout-.*-([a-f0-9-]{36})\.jsonl$/i)?.[1]
      if (!id || !uuid.test(id)) {
        continue
      }
      if (result.has(id)) {
        throw new Error('同一来源存在重复 Codex ID，请检查档案')
      }
      result.set(id, path)
    }
  }
  return result
}
function forkId(id: string, digest: string) {
  const hex = fingerprint([id, digest])
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
type Transfer = {
  file: string
  to: string
  id: string
  from: string
  action: string
  before: string
  digest: string
}
export function codexPlan(
  source: string,
  target: string,
  map: (path: string) => string,
  overwrite: boolean
) {
  const changes: Transfer[] = []
  const current = rollouts(target)
  const ids = new Map<string, string>()
  const issues: string[] = []
  const attachments = new Map<string, string>()
  const assets: { file: string; to: string }[] = []
  for (const group of ['attachments', 'memories', 'memories_v2']) {
    for (const file of files(safePath(source, group))) {
      let to = safePath(target, relative(source, file))
      const content = readFileSync(file)
      if (existsSync(to) && !readFileSync(to).equals(content) && !overwrite) {
        to = safePath(target, `${relative(target, to)}.import-${fingerprint(content).slice(0, 12)}`)
        if (existsSync(to) && !readFileSync(to).equals(content)) {
          throw new Error('同名附件副本已被修改')
        }
      }
      attachments.set(file, to)
      if (!existsSync(to) || !readFileSync(to).equals(content)) {
        assets.push({ file, to })
      }
    }
  }
  const mappedPath = (value: string) => {
    const path = map(value)
    return attachments.get(join(source, relative(target, path))) ?? path
  }
  function transform(text: string) {
    return JSON.stringify(JSON.parse(text), (key, value) => {
      if (typeof value === 'string') {
        if (
          /^(?:thread_id|threadId|session_id|sessionId|parent_thread_id|forked_from_id|id)$/.test(
            key
          )
        ) {
          return ids.get(value) ?? value
        }
        if (
          /^(?:path|cwd|file_path|local_path|workdir|workspace_root|image_path)$/.test(key) &&
          absoluteSource(value)
        ) {
          return mappedPath(value)
        }
      }
      if (
        Array.isArray(value) &&
        ['runtime_workspace_roots', 'workspace_roots', 'local_images'].includes(key)
      ) {
        return value.map((v) => (typeof v === 'string' && absoluteSource(v) ? mappedPath(v) : v))
      }
      return value
    })
  }
  for (const [from, file] of rollouts(source)) {
    let id = from
    let to = current.get(id) ?? safePath(target, relative(source, file))
    const meta = firstRecord(file)
    if (meta.type !== 'session_meta' || meta.payload.id !== from) {
      throw new Error(`会话 ID 与文件不一致 · ${basename(file)}`)
    }
    const comparison = compare(file, to, transform)
    let { action } = comparison
    const { digest } = comparison
    if (action === '分叉保留') {
      if (overwrite) {
        action = '覆盖'
      } else {
        id = forkId(from, digest)
        ids.set(from, id)
        to = current.get(id) ?? to.replace(`${from}.jsonl`, `${id}.jsonl`)
        if (existsSync(to)) {
          if (compare(file, to, transform).action !== '去重') {
            throw new Error('分叉目标已改变，请选择其他档案')
          }
          action = '去重'
        }
      }
    }
    ids.set(from, id)
    changes.push({ file, to, from, id, action, before: stamp(to), digest })
  }
  if (!existsSync(safePath(source, 'thread_history_1.sqlite'))) {
    issues.push('缺少分页历史库，部分版本需续接后才能显示正文')
  }
  return { changes, assets, ids, issues, transform, source, target }
}
type Plan = ReturnType<typeof codexPlan>
function columns(db: DatabaseSync, table: string) {
  return db
    .prepare(`pragma table_info(${table})`)
    .all()
    .map((row) => String(row.name))
}
function migrateRows(
  src: DatabaseSync,
  dst: DatabaseSync,
  table: string,
  item: Transfer,
  offsets: Map<number, number>,
  plan: Plan
) {
  const sourceKeys = new Set(columns(src, table))
  const fields = columns(dst, table).filter((key) => sourceKeys.has(key))
  if (!fields.length) {
    return
  }
  if (fields.some((key) => !/^\w+$/.test(key))) {
    throw new Error('索引结构不兼容')
  }
  const rows = src.prepare(`select ${fields.join(',')} from ${table} where thread_id=?`)
  const insert = dst.prepare(
    `insert into ${table}(${fields.join(',')}) values(${fields.map(() => '?')})`
  )
  dst.prepare(`delete from ${table} where thread_id=?`).run(item.id)
  for (const row of rows.iterate(item.from)) {
    row.thread_id = item.id
    for (const field of fields) {
      const value = row[field]
      if (field.endsWith('byte_offset') && typeof value === 'number') {
        const next = offsets.get(value)
        if (next === undefined) {
          throw new Error('Codex 索引与日志不同步，请重新备份')
        }
        row[field] = next
      } else if (field === 'item_json' && typeof value === 'string') {
        row[field] = plan.transform(value)
      }
    }
    insert.run(...fields.map((key) => row[key] as SQLInputValue))
  }
}
export async function applyCodex(plan: Plan, tx: MigrationFiles) {
  const { changes, assets, source, target, transform } = plan
  for (const { file, to } of assets) {
    copyFileSync(file, tx.stage(to, true))
  }
  const transfers = changes.filter((item) => item.action !== '去重')
  if (!transfers.length) {
    return
  }
  for (const name of ['memories_1.sqlite', 'memories_v2_1.sqlite']) {
    const original = safePath(source, name)
    if (!existsSync(original)) {
      continue
    }
    const to = safePath(target, name)
    const previous = new DatabaseSync(original, { readOnly: true })
    try {
      const db = new DatabaseSync(await tx.database(to, original))
      try {
        db.exec('PRAGMA trusted_schema=OFF;BEGIN')
        if (!existsSync(to)) {
          db.exec('DELETE FROM stage1_outputs;DELETE FROM jobs')
        }
        const fields = columns(db, 'stage1_outputs').filter((field) =>
          columns(previous, 'stage1_outputs').includes(field)
        )
        if (fields.some((key) => !/^\w+$/.test(key))) {
          throw new Error('记忆索引结构不兼容')
        }
        const insert = db.prepare(
          `INSERT OR IGNORE INTO stage1_outputs(${fields.join(',')}) VALUES(${fields.map(() => '?')})`
        )
        for (const row of previous.prepare('SELECT * FROM stage1_outputs').iterate()) {
          const id = plan.ids.get(String(row.thread_id))
          if (!id) {
            continue
          }
          row.thread_id = id
          insert.run(...fields.map((key) => row[key] as SQLInputValue))
        }
        db.exec('COMMIT')
      } finally {
        db.close()
      }
    } finally {
      previous.close()
    }
  }
  const history = 'thread_history_1.sqlite'
  const sourceDb = safePath(source, history)
  const targetDb = safePath(target, history)
  let src: DatabaseSync | undefined
  let dst: DatabaseSync | undefined
  try {
    if (existsSync(sourceDb)) {
      src = new DatabaseSync(sourceDb, { readOnly: true })
      src.exec('PRAGMA trusted_schema=OFF')
      dst = new DatabaseSync(await tx.database(targetDb, sourceDb))
      dst.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; BEGIN')
      if (!existsSync(targetDb)) {
        for (const table of [
          'thread_items',
          'thread_turns',
          'thread_realtime_items',
          'thread_history_projection_state'
        ]) {
          if (columns(dst, table).length) {
            dst.exec(`DELETE FROM ${table}`)
          }
        }
      }
    }
    for (const item of transfers) {
      if (stamp(item.to) !== item.before) {
        throw new Error('Codex 历史已变化')
      }
      const offsets = new Map<number, number>([[0, 0]])
      let original = 0
      let written = 0
      const out = openSync(tx.stage(item.to, !!item.before), 'wx', 0o600)
      try {
        let batch = ''
        for (const line of lines(item.file)) {
          const next = `${transform(line)}\n`
          original += Buffer.byteLength(line) + 1
          written += Buffer.byteLength(next)
          offsets.set(original, written)
          batch += next
          if (batch.length >= 256 * 1024) {
            writeFileSync(out, batch)
            batch = ''
          }
        }
        if (batch) {
          writeFileSync(out, batch)
        }
      } finally {
        closeSync(out)
      }
      if (src && dst) {
        for (const table of [
          'thread_turns',
          'thread_items',
          'thread_realtime_items',
          'thread_history_projection_state'
        ]) {
          migrateRows(src, dst, table, item, offsets, plan)
        }
      }
    }
    dst?.exec('COMMIT')
  } finally {
    src?.close()
    dst?.close()
  }
  for (const name of ['session_index.jsonl', 'history.jsonl']) {
    const file = safePath(source, name)
    if (!existsSync(file)) {
      continue
    }
    const to = safePath(target, name)
    const old = existsSync(to) ? readFileSync(to, 'utf8') : ''
    const seen = new Set(old.split('\n'))
    const lines: string[] = []
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) {
        continue
      }
      const row = JSON.parse(line)
      if (!plan.ids.has(row.session_id ?? row.id)) {
        continue
      }
      const value = transform(line)
      if (!seen.has(value)) {
        seen.add(value)
        lines.push(value)
      }
    }
    if (lines.length) {
      writeFileSync(
        tx.stage(to, true),
        `${old}${old && !old.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`,
        { mode: 0o600 }
      )
    }
  }
  const state = safePath(target, 'state_5.sqlite')
  if (existsSync(state)) {
    const db = new DatabaseSync(await tx.database(state))
    try {
      db.exec('BEGIN; DELETE FROM backfill_state')
      for (const item of transfers) {
        if (item.before) {
          const meta = firstRecord(item.file)
          const cwd = JSON.parse(transform(JSON.stringify(meta))).payload.cwd
          db.prepare('UPDATE threads SET cwd=?,rollout_path=? WHERE id=?').run(
            cwd,
            item.to,
            item.id
          )
        }
      }
      db.exec('COMMIT')
    } finally {
      db.close()
    }
  }
}

export function codexStatus(data: string, home: string) {
  const file = join(data, 'codex-import-status.json')
  if (!existsSync(file)) {
    return undefined
  }
  const state = join(home, '.codex', 'state_5.sqlite')
  if (!existsSync(state)) {
    return '本地文件已就绪，安装并启动 Codex 后将检查索引'
  }
  try {
    const db = new DatabaseSync(state, { readOnly: true })
    try {
      const { ids } = readJson(file) as { ids: string[] }
      const count = db
        .prepare('SELECT COUNT(*) AS n FROM threads WHERE id IN (SELECT value FROM json_each(?))')
        .get(JSON.stringify(ids))?.n
      return `Codex 原生索引已关联 ${count} / ${ids.length} 条`
    } finally {
      db.close()
    }
  } catch {
    return '等待 Codex 索引可用'
  }
}

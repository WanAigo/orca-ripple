import { randomUUID, hash } from 'node:crypto'
import { runProcess } from '@orca/process-host'
import {
  existsSync,
  lstatSync,
  realpathSync,
  readFileSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  cpSync,
  rmSync,
  readlinkSync,
  statfsSync
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'

export function below(root: string, path: string) {
  return path === root || path.startsWith(root + sep)
}
export function safePath(root: string, ...parts: string[]) {
  const path = resolve(root, ...parts)
  if (!below(root, path)) {
    throw new Error('路径超出恢复范围')
  }
  let current = root
  for (const part of ['', ...relative(root, path).split(sep)]) {
    current = join(current, part)
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('恢复路径含符号链接')
    }
  }
  return path
}
export function saveJson(file: string, value: unknown) {
  const temp = `${file}.${randomUUID()}`
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx', flush: true })
  renameSync(temp, file)
}
export function readJson(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'))
}
export function stamp(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (info?.isSymbolicLink()) {
    throw new Error('目标不能是链接')
  }
  return info ? `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}` : ''
}
export function ensureSpace(path: string, size: number) {
  const fs = statfsSync(path)
  if (fs.bsize * fs.bavail < size * 1.1) {
    throw new Error('迁移与回滚空间不足')
  }
}
async function idle(path: string) {
  if (!existsSync(path) || process.platform !== 'darwin') {
    return
  }
  const result = await runProcess({
    program: '/usr/sbin/lsof',
    args: ['-nP', '-t', path],
    timeoutMs: 5000
  })
  if (result.timedOut || result.outputTruncated || result.code === null || result.stderr.trim()) {
    throw new Error('无法确认数据库占用状态，请检查访问权限后重试')
  }
  if (result.code === 1 && !result.stdout.trim()) {
    return
  }
  throw new Error('数据库仍被占用，请退出其他 OrcaRipple 和 Codex 进程后重试')
}
export function copyTree(source: string, target: string) {
  const src = realpathSync(source)
  if (src !== source || below(src, target)) {
    throw new Error('恢复目录与输入重叠或已变更')
  }
  cpSync(src, target, {
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true,
    filter(path) {
      if (lstatSync(path).isSymbolicLink()) {
        const link = readlinkSync(path)
        return !isAbsolute(link) && below(src, resolve(dirname(path), link))
      }
      return true
    }
  })
}
export async function snapshotDb(source: string, target: string) {
  const db = new DatabaseSync(source, { readOnly: true })
  try {
    db.exec('BEGIN; SELECT count(*) FROM sqlite_master')
    await backup(db, target)
  } finally {
    db.close()
  }
  const copy = new DatabaseSync(target)
  try {
    copy.exec('PRAGMA journal_mode=DELETE')
    if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
      throw new Error('数据库完整性异常')
    }
  } finally {
    copy.close()
  }
}
type Change = { to: string; staged: string; original: string; expected: string; installed: string }
export function recover(data: string, home: string) {
  const marker = safePath(data, 'import-rollback.json')
  if (!existsSync(marker)) {
    return
  }
  const { changes, dir } = readJson(marker) as { changes: Change[]; dir: string }
  safePath(data, 'migration-snapshots', relative(join(data, 'migration-snapshots'), dir))
  if (!below(join(data, 'migration-snapshots'), dir)) {
    throw new Error('回滚路径无效')
  }
  for (const item of changes.toReversed()) {
    const root = below(data, item.to) ? data : home
    safePath(root, item.to)
    safePath(dir, item.original)
    safePath(dir, item.staged)
    if (!existsSync(item.staged)) {
      if (stamp(item.to) !== item.installed) {
        throw new Error('检测到并发写入，请检查回滚目录')
      }
      renameSync(item.to, item.staged)
    }
    if (existsSync(item.original)) {
      if (existsSync(item.to)) {
        throw new Error('文件被其他进程修改，需手动检查回滚目录')
      }
      renameSync(item.original, item.to)
    }
  }
  rmSync(marker)
}
export class MigrationFiles {
  readonly changes: Change[] = []
  readonly dir: string
  constructor(
    readonly data: string,
    readonly home: string
  ) {
    this.dir = safePath(data, 'migration-snapshots', randomUUID())
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
  }
  stage(to: string, replace = false) {
    const root = below(this.data, to) ? this.data : this.home
    safePath(root, to)
    if (to === root || below(join(this.data, 'migration-snapshots'), to)) {
      throw new Error('禁止写入系统目录')
    }
    const expected = stamp(to)
    if ((expected && !replace) || this.changes.some((x) => relative(x.to, to) === '')) {
      throw new Error('恢复位置冲突，请重新预览')
    }
    const n = this.changes.length
    const staged = join(this.dir, `new-${n}`)
    this.changes.push({ to, staged, original: join(this.dir, `old-${n}`), expected, installed: '' })
    return staged
  }
  async database(to: string, seed?: string) {
    await idle(to)
    const path = this.stage(to, true)
    if (existsSync(to)) {
      await snapshotDb(to, path)
    } else if (seed) {
      await snapshotDb(seed, path)
    }
    for (const suffix of ['-wal', '-shm', '-journal']) {
      if (existsSync(to + suffix)) {
        const change = this.stage(to + suffix, true)
        writeFileSync(change, '', { mode: 0o600 })
      }
    }
    return path
  }
  async commit() {
    const marker = join(this.data, 'import-rollback.json')
    for (const change of this.changes) {
      change.installed = stamp(change.staged)
      if (!change.installed) {
        throw new Error('暂存内容不完整')
      }
    }
    saveJson(join(this.dir, 'changes.json'), this.changes)
    saveJson(marker, { changes: this.changes, dir: this.dir })
    try {
      for (const { to, expected, original, staged } of this.changes) {
        if (/\.(db|sqlite)$/.test(to)) {
          await idle(to)
        }
        safePath(below(this.data, to) ? this.data : this.home, to)
        if (stamp(to) !== expected) {
          throw new Error('目标已变化，请重新预览')
        }
        mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
        if (expected) {
          renameSync(to, original)
        }
        renameSync(staged, to)
      }
      rmSync(marker)
    } catch (error) {
      recover(this.data, this.home)
      throw error
    }
  }
}
export function fingerprint(values: unknown) {
  return hash('sha256', JSON.stringify(values))
}

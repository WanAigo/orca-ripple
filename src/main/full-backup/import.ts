import { sourceName, sourcePaths } from './source-path'
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildCatalog } from './catalog'
import { exclusive, type Progress } from './engine'
import { checkTarget, reader, type Manifest, type Target } from './pack'

function importSize(manifest: Manifest): number {
  let size = manifest.entries.length * 4096
  let bytes = 0
  const names = new Set<string>()
  const links = new Set<string>()
  for (const entry of manifest.entries) {
    const name = sourceName(entry.path)
    const identity = process.platform === 'win32' ? name.toLowerCase() : name
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || names.has(identity)) {
      throw new Error('无效或重复的清单项')
    }
    names.add(identity)
    if (entry.link !== undefined) {
      links.add(identity)
    }
    const discarded = entry.discarded ?? 0
    if (!Number.isSafeInteger(discarded) || discarded < 0) {
      throw new Error('清单长度异常')
    }
    bytes += entry.size + discarded
    if (
      ['profile-state.db', 'agent-session-domain.db'].includes(
        sourcePaths(entry.path).basename(entry.path)
      )
    ) {
      size += entry.size * 3
    }
  }
  if (bytes !== manifest.bytes) {
    throw new Error('清单与数据长度不符')
  }
  for (const path of names) {
    for (
      let parent = path.lastIndexOf('/');
      parent > 0;
      parent = path.lastIndexOf('/', parent - 1)
    ) {
      if (links.has(path.slice(0, parent))) {
        throw new Error('清单包含跨链接写入')
      }
    }
  }
  return size + bytes
}

function mapped(root: string, path: string): string {
  return join(root, 'Files', sourceName(path))
}

async function slot(target: Target, id: string) {
  const base = join(target.path, `Orca-${id.slice(0, 16)}`)
  for (let index = 0; index < 1000; index++) {
    const path = index ? `${base}-${index}` : base
    try {
      const found = await lstat(path)
      if (
        found.isDirectory() &&
        (await readFile(join(path, '.complete'), 'utf8').catch(() => '')) === id
      ) {
        return { path, exists: true }
      }
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return { path, exists: false }
      }
      throw error
    }
  }
  throw new Error('恢复目录存在过多同名项')
}

export async function preview(source: string, target: Target, passphrase: string) {
  const file = await open(source, 'r')
  try {
    const { id, manifest } = await reader(file, passphrase)
    const destination = await slot(target, id)
    await checkTarget(target, destination.exists ? 0 : importSize(manifest))
    return {
      ...destination,
      id,
      created: manifest.created,
      bytes: manifest.bytes,
      files: manifest.entries.length,
      issues: manifest.issues,
      skipped: manifest.skipped.length,
      roots: manifest.roots.map((path) => `${path} → ${mapped(destination.path, path)}`)
    }
  } finally {
    await file.close()
  }
}

async function readableRecords(path: string, output: string, id: string): Promise<void> {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    const queries =
      basename(path) === 'profile-state.db'
        ? [
            'SELECT domain,payload FROM profile_state_documents',
            'SELECT domain,part_key,payload FROM profile_state_document_parts'
          ]
        : [
            'SELECT session_id,record_json FROM agent_session_records',
            'SELECT session_id,item_id,kind,message_role,payload_json FROM journal_items ORDER BY session_id,epoch,ordinal'
          ]
    const out = await open(output, 'wx', 0o600)
    try {
      let buffer = ''
      for (const query of queries) {
        for (const row of db.prepare(query).iterate()) {
          buffer += `${JSON.stringify({ namespace: id, ...row })}\n`
          if (buffer.length > 256 * 1024) {
            await out.writeFile(buffer)
            buffer = ''
          }
        }
      }
      await out.writeFile(buffer)
    } finally {
      await out.close()
    }
  } finally {
    db.close()
  }
}

export async function restore(
  source: string,
  target: Target,
  passphrase: string,
  expected: string,
  progress: Progress,
  expectedPath?: string
) {
  return exclusive(target, async () => {
    const file = await open(source, 'r')
    try {
      const { id, manifest, blocks } = await reader(file, passphrase)
      if (id !== expected) {
        throw new Error('快照已变化，请重新预览')
      }
      const destination = await slot(target, id)
      if (expectedPath && destination.path !== expectedPath) {
        throw new Error('导入目录发生变化，请重新预览')
      }
      if (destination.exists) {
        return destination.path
      }
      await checkTarget(target, importSize(manifest))
      const stage = await mkdtemp(join(target.path, '.orca-import-'))
      try {
        const stream = blocks()
        let block: Buffer = Buffer.alloc(0)
        const paths = new Set(
          manifest.entries.filter((entry) => !entry.omitted).map((entry) => entry.path)
        )
        async function consume(
          remaining: number,
          out?: Awaited<ReturnType<typeof open>>
        ): Promise<void> {
          while (remaining) {
            if (!block.length) {
              const next = await stream.next()
              if (next.done) {
                throw new Error('备份数据缺失')
              }
              block = next.value
            }
            const length = Math.min(block.length, remaining)
            if (out) {
              await out.writeFile(block.subarray(0, length))
            }
            block = block.subarray(length)
            remaining -= length
          }
        }
        const issues = [...manifest.issues]
        let count = 0
        for (const entry of manifest.entries) {
          const path = mapped(stage, entry.path)
          if (++count % 100 === 1) {
            progress('验证并导入', count, manifest.entries.length)
          }
          if (entry.discarded) {
            await consume(entry.discarded)
          }
          if (entry.omitted || entry.link !== undefined) {
            continue
          }
          await mkdir(entry.directory ? path : dirname(path), { recursive: true, mode: 0o700 })
          if (entry.directory) {
            continue
          }
          const out = await open(path, 'wx', 0o600 | (entry.mode & 0o100))
          try {
            await consume(entry.size, out)
          } finally {
            await out.close()
          }
        }
        if (block.length || !(await stream.next()).done) {
          throw new Error('清单与数据长度不符')
        }
        const databases: string[] = []
        for (const entry of manifest.entries) {
          if (entry.omitted) {
            continue
          }
          const path = mapped(stage, entry.path)
          if (entry.link !== undefined) {
            const original = sourcePaths(entry.path).resolve(
              sourcePaths(entry.path).dirname(entry.path),
              entry.link
            )
            if (!paths.has(original)) {
              issues.push(`外部链接仅存于清单 · ${entry.path}`)
              continue
            }
            await mkdir(dirname(path), { recursive: true, mode: 0o700 })
            const targetPath = mapped(stage, original)
            try {
              const type =
                process.platform === 'win32' && (await lstat(targetPath)).isDirectory()
                  ? 'dir'
                  : 'file'
              await symlink(relative(dirname(path), targetPath) || '.', path, type)
            } catch (error) {
              if (
                process.platform !== 'win32' ||
                !['EPERM', 'ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '')
              ) {
                throw error
              }
              issues.push(`符号链接未创建，详见清单 · ${entry.path}`)
            }
          } else if (!entry.directory) {
            const name = basename(path)
            if (
              (name === '.git' || (name === 'gitdir' && path.includes(`${sep}worktrees${sep}`))) &&
              entry.size < 8192
            ) {
              const prefix = name === '.git' ? 'gitdir: ' : ''
              const pointer = (await readFile(path, 'utf8')).trim()
              if (!pointer.startsWith(prefix)) {
                continue
              }
              const original = sourcePaths(entry.path).resolve(
                sourcePaths(entry.path).dirname(entry.path),
                pointer.slice(prefix.length)
              )
              if (paths.has(original)) {
                await writeFile(
                  path,
                  `${prefix}${relative(dirname(path), mapped(stage, original)).split(sep).join('/')}\n`
                )
              } else {
                await writeFile(path, `${prefix}missing-worktree\n`)
                issues.push(`缺少 Git 关联 · ${entry.path}`)
              }
            }
            if (
              ['profile-state.db', 'agent-session-domain.db'].includes(name) &&
              /[\\/](?:Application Support|AppData[\\/]Roaming)[\\/]/i.test(entry.path)
            ) {
              databases.push(path)
              const output = join(stage, `${databases.length}-${name}.jsonl`)
              try {
                await readableRecords(path, output, id)
              } catch (error) {
                if (!(
                  error instanceof Error &&
                  'code' in error &&
                  error.code === 'ERR_SQLITE_ERROR'
                )) {
                  throw error
                }
                issues.push(`数据库版本不支持离线文本导出 · ${entry.path}`)
              }
            }
          }
        }
        progress('建立离线索引', 0, 0)
        await buildCatalog(stage, destination.path, id, databases, issues)
        await writeFile(
          join(stage, 'manifest.json'),
          JSON.stringify({
            ...manifest,
            issues,
            namespace: id,
            paths: manifest.roots.map((path) => [path, mapped(destination.path, path)])
          }),
          { mode: 0o600 }
        )
        await writeFile(join(stage, 'issues.json'), JSON.stringify(issues), { mode: 0o600 })
        await writeFile(join(stage, '.complete'), id, { mode: 0o600 })
        const current = await slot(target, id)
        if (current.path !== destination.path || current.exists) {
          throw new Error('恢复位置已变更')
        }
        await rename(stage, destination.path)
        return destination.path
      } catch (error) {
        await rm(stage, { recursive: true, force: true })
        throw error
      }
    } finally {
      await file.close()
    }
  })
}

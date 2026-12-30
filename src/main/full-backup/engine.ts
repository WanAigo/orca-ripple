import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, open, rename, rm, rmdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { contents } from './content'
import { checkTarget, type Manifest, type Target, writer } from './pack'
import { inventory, type Sources } from './sources'

export type Progress = (stage: string, done: number, total: number) => void
export async function estimate(sources: Sources, target: Target, progress: Progress) {
  await checkTarget(target)
  const plan = await inventory(sources, target.path, (count) => progress('扫描数据源', count, 0))
  await checkTarget(target, plan.bytes + plan.entries.length * 512)
  return plan
}

const active = new Set<string>()
export async function exclusive<T>(target: Target, operation: () => Promise<T>): Promise<T> {
  if (active.has(target.path)) {
    throw new Error('已有任务运行中')
  }
  active.add(target.path)
  try {
    await checkTarget(target)
    const lock = join(target.path, '.orca-backup.lock')
    await mkdir(lock, { mode: 0o700 }).catch((error) => {
      if (error.code === 'EEXIST') {
        throw new Error('目录被锁定，请检查其他备份任务或上次中断的 .orca-backup.lock')
      }
      throw error
    })
    try {
      return await operation()
    } finally {
      await rmdir(lock)
    }
  } finally {
    active.delete(target.path)
  }
}

export async function save(
  sources: Sources,
  target: Target,
  passphrase: string,
  progress: Progress
) {
  return exclusive(target, async () => {
    const plan = await estimate(sources, target, progress)
    const name = `OrcaRipple-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.orcapack`
    const path = join(target.path, name)
    const temp = `${path}.partial`
    const scratch = await mkdtemp(join(tmpdir(), 'orca-snapshot-'))
    try {
      const file = await open(temp, 'wx+', 0o600)
      const dev = (await file.stat()).dev
      try {
        const stream = await writer(file, passphrase)
        const digest = createHash('sha256')
        let bytes = 0
        let lastUpdate = 0
        for (const entry of plan.entries) {
          if (entry.directory || entry.link !== undefined) {
            continue
          }
          for (let attempt = 0; attempt < 2; attempt++) {
            const start = bytes
            const source = contents(entry, scratch)
            let next = await source.next().catch(() => null)
            while (next && !next.done) {
              digest.update(next.value)
              bytes += next.value.length
              if (Date.now() - lastUpdate > 500) {
                progress('加密备份', Math.min(bytes, plan.bytes), plan.bytes)
                lastUpdate = Date.now()
              }
              try {
                await stream.write(next.value)
              } catch (error) {
                await source.return(undefined)
                throw error
              }
              next = await source.next().catch(() => null)
            }
            if (next?.done) {
              entry.size = bytes - start
              break
            }
            // Keep authenticated block numbers monotonic across retries.
            entry.discarded = (entry.discarded ?? 0) + bytes - start
            if (attempt === 1) {
              plan.issues.push(`文件读取失败 · ${entry.path}`)
              entry.omitted = true
              entry.size = 0
            }
          }
        }
        if (
          !plan.entries.some(
            (entry) => !entry.omitted && !entry.directory && entry.link === undefined
          )
        ) {
          throw new Error('所有来源均不可读取')
        }
        const manifest: Manifest = {
          ...plan,
          bytes,
          created: new Date().toISOString(),
          version: 1,
          digest: digest.digest('hex')
        }
        const expected = await stream.finish(manifest)
        const actual = createHash('sha256')
        const { size } = await file.stat()
        let verified = 0
        for await (const chunk of file.createReadStream({
          start: 0,
          autoClose: false,
          highWaterMark: 4 * 1024 * 1024
        })) {
          actual.update(chunk)
          verified += chunk.length
          progress('回读校验', verified, size)
        }
        if (expected !== actual.digest('hex')) {
          throw new Error('写入后校验失败')
        }
        if ((await stat(target.path)).dev !== dev) {
          throw new Error('磁盘已断开')
        }
        await rename(temp, path)
        return {
          path,
          bytes,
          files: plan.entries.length,
          issues: plan.issues,
          skipped: plan.skipped.length
        }
      } finally {
        await file.close()
      }
    } finally {
      await rm(scratch, { recursive: true, force: true })
      await rm(temp, { force: true })
    }
  })
}

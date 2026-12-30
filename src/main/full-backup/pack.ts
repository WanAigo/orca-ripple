import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from 'node:crypto'
import { runProcess } from '@orca/process-host'
import { type FileHandle, lstat, realpath, statfs } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzip, gunzip } from 'node:zlib'
import type { inventory } from './sources'

export type Target = { path: string; device: string; inode: number }
export type Manifest = Awaited<ReturnType<typeof inventory>> & {
  created: string
  version: 1
  digest: string
}
export const blockSize = 4 * 1024 * 1024
const signature = Buffer.from('ORCAPK01')
const saltSize = 32
const tagSize = 16
const headerSize = signature.length + saltSize

export async function targetAt(path: string, bytes = 0): Promise<Target> {
  const canonical = await realpath(path)
  const info = await lstat(canonical)
  if (!info.isDirectory()) {
    throw new Error('需要选择现有目录')
  }
  let device = String(info.dev)
  if (process.platform === 'darwin' && canonical.startsWith('/Volumes/')) {
    const volume = canonical.split('/').slice(0, 3).join('/')
    const { code, timedOut, outputTruncated, stdout } = await runProcess({
      program: '/usr/sbin/diskutil',
      args: ['info', '-plist', volume],
      timeoutMs: 10000,
      killOnOutputLimit: true
    })
    if (code !== 0 || timedOut || outputTruncated) {
      throw new Error('无法确认备份磁盘身份，请检查挂载状态')
    }
    const uuid = stdout.match(/<key>VolumeUUID<\/key>\s*<string>([^<]+)</)?.[1]
    const mount = stdout
      .match(/<key>MountPoint<\/key>\s*<string>([^<]+)</)?.[1]
      ?.replaceAll('&amp;', '&')
    if (!uuid || mount !== volume || (await lstat(volume)).dev !== info.dev) {
      throw new Error('请重新连接原备份盘')
    }
    device = uuid
  }
  const fs = await statfs(canonical)
  if (fs.bavail * fs.bsize < Math.max(50_000_000_000, bytes * 1.05)) {
    throw new Error(`可用空间不足，至少需要 ${Math.max(50, Math.ceil((bytes * 1.05) / 1e9))} GB`)
  }
  return { path: canonical, device, inode: info.ino }
}

export async function checkTarget(target: Target, bytes = 0): Promise<void> {
  const actual = await targetAt(target.path, bytes)
  if (
    actual.device !== target.device ||
    actual.inode !== target.inode ||
    actual.path !== target.path
  ) {
    throw new Error('目标目录或磁盘已变更')
  }
}

async function derive(passphrase: string, salt: Buffer): Promise<Buffer> {
  if (passphrase.length < 12) {
    throw new Error('备份口令至少需要 12 个字符')
  }
  return new Promise((resolve, reject) =>
    scrypt(passphrase, salt, 32, { N: 65536, maxmem: 128 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key)
    )
  )
}

function nonce(index: number): Buffer {
  const iv = Buffer.alloc(12)
  iv.writeBigUInt64BE(BigInt(index), 4)
  return iv
}

function seal(key: Buffer, index: number, data: Buffer): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, nonce(index))
  return Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()])
}

function unseal(key: Buffer, index: number, data: Buffer): Buffer {
  const cipher = createDecipheriv('aes-256-gcm', key, nonce(index))
  cipher.setAuthTag(data.subarray(-tagSize))
  return Buffer.concat([cipher.update(data.subarray(0, -tagSize)), cipher.final()])
}

async function read(file: FileHandle, offset: number, size: number): Promise<Buffer> {
  const data = Buffer.allocUnsafe(size)
  let done = 0
  while (done < size) {
    const { bytesRead } = await file.read(data, done, size - done, offset + done)
    if (!bytesRead) {
      throw new Error('备份文件不完整')
    }
    done += bytesRead
  }
  return data
}

export async function writer(file: FileHandle, passphrase: string) {
  const salt = randomBytes(saltSize)
  const key = await derive(passphrase, salt)
  const hash = createHash('sha256')
  const block = Buffer.allocUnsafe(blockSize)
  let used = 0
  let index = 1
  async function append(data: Buffer): Promise<void> {
    hash.update(data)
    await file.writeFile(data)
  }
  await append(Buffer.concat([signature, salt]))
  return {
    async write(data: Buffer) {
      let cursor = 0
      while (cursor < data.length) {
        const length = data.copy(block, used, cursor)
        used += length
        cursor += length
        if (used === blockSize) {
          await append(seal(key, index++, block))
          used = 0
        }
      }
    },
    async finish(manifest: Manifest) {
      if (used) {
        await append(seal(key, index, block.subarray(0, used)))
      }
      const json = JSON.stringify(manifest)
      if (Buffer.byteLength(json) > 512 * 1024 * 1024) {
        throw new Error('清单超过版本上限，请拆分数据源')
      }
      const encrypted = seal(key, 0, await promisify(gzip)(json))
      if (encrypted.length > 256 * 1024 * 1024) {
        throw new Error('压缩清单超过版本上限')
      }
      const footer = Buffer.alloc(4)
      footer.writeUInt32BE(encrypted.length)
      await append(encrypted)
      await append(footer)
      await file.sync()
      return hash.digest('hex')
    }
  }
}

export async function reader(file: FileHandle, passphrase: string) {
  const { size } = await file.stat()
  const header = await read(file, 0, headerSize)
  if (!header.subarray(0, signature.length).equals(signature)) {
    throw new Error('未知备份格式')
  }
  const key = await derive(passphrase, header.subarray(signature.length))
  const length = (await read(file, size - 4, 4)).readUInt32BE()
  const end = size - 4 - length
  if (length > 256 * 1024 * 1024 || end < headerSize) {
    throw new Error('清单长度错误')
  }
  const data = await read(file, end, length)
  const id = createHash('sha256').update(data).digest('hex')
  const json = await promisify(gunzip)(unseal(key, 0, data), { maxOutputLength: 512 * 1024 * 1024 })
  const manifest: Manifest = JSON.parse(json.toString())
  if (
    manifest.version !== 1 ||
    !Number.isSafeInteger(manifest.bytes) ||
    manifest.bytes < 0 ||
    end !== headerSize + manifest.bytes + tagSize * Math.ceil(manifest.bytes / blockSize)
  ) {
    throw new Error('无效清单')
  }
  async function* blocks() {
    let index = 1
    const hash = createHash('sha256')
    for (let offset = headerSize; offset < end; offset += blockSize + tagSize) {
      const plain = unseal(
        key,
        index++,
        await read(file, offset, Math.min(blockSize + tagSize, end - offset))
      )
      hash.update(plain)
      yield plain
    }
    if (hash.digest('hex') !== manifest.digest) {
      throw new Error('内容校验失败')
    }
  }
  return { id, manifest, blocks }
}

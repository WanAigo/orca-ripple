import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { getMainHttpClient } from '../network/http-client'
import {
  downloadVerifiedArchive,
  extractRuntimeArchive
} from '../node-runtime/runtime-archive-download'
import { sdkRoot, sdkVersion, verifiedSdk } from './claude-sdk-runtime'

const archive = {
  label: `Claude Agent SDK ${sdkVersion}`,
  url: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/-/claude-agent-sdk-${sdkVersion}.tgz`,
  archiveSha512: Buffer.from(
    'WLrQu0V0WxareDXVlzk352Cv7Vmuri4GGyUIf1doTs9PfdIuk4zhbN6XzVbrNMJ0KIVIx6te/Fk0QcmPkCx0AQ==',
    'base64'
  ).toString('hex'),
  maxArchiveBytes: 1561687
}

export async function installClaudeSdk(confirm: () => Promise<boolean>): Promise<void> {
  if (await verifiedSdk()) {
    return
  }
  if (!(await confirm())) {
    throw new Error('已取消 Claude SDK 安装，可再次打开 Claude 重试。')
  }
  const root = sdkRoot()
  await mkdir(root, { recursive: true, mode: 0o700 })
  const stage = await mkdtemp(join(root, '.install-'))
  try {
    const file = join(stage, 'sdk.tgz')
    const signal = AbortSignal.timeout(90000)
    await downloadVerifiedArchive(
      archive,
      file,
      (url, init) => getMainHttpClient().fetch(url, { ...init, redirect: 'error' }),
      signal,
      []
    )
    const result = await extractRuntimeArchive(archive, file, stage, signal)
    const source = join(stage, 'package')
    if (result.code !== 0 || !(await verifiedSdk(source))) {
      throw new Error('Claude SDK 解压或文件校验失败')
    }
    // Publish the verified entry last so readers cannot load a partial installation.
    for (const name of ['LICENSE.md', 'README.md', 'sdk.mjs']) {
      await rename(join(source, name), join(root, name))
    }
  } catch (error) {
    if (!(await verifiedSdk())) {
      throw new Error('Claude SDK 安装失败，请检查网络、磁盘空间及 tar 后重试。', { cause: error })
    }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'

export const sdkVersion = '0.3.346'
export const sdkRoot = () => join(homedir(), '.orcaripple', 'claude-sdk', sdkVersion)
const digest = '0cc6831cef0c5bae00000598e4e77c51a8e1a12a04d73aeff7bbb55a2ae45c69'

export async function verifiedSdk(directory = sdkRoot()): Promise<boolean> {
  try {
    const bytes = await readFile(join(directory, 'sdk.mjs'))
    return createHash('sha256').update(bytes).digest('hex') === digest
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

let requestInstall: (() => Promise<unknown>) | undefined
export function registerClaudeSdkInstaller(install: () => Promise<unknown>) {
  requestInstall = install
}

async function resolveClaudeSdk() {
  if (!(await verifiedSdk())) {
    await requestInstall?.()
    if (!(await verifiedSdk())) {
      throw new Error(
        `Claude Agent SDK ${sdkVersion} 未安装或校验失败。请在本机 OrcaRipple 桌面端打开 Claude 并确认安装后重试。`
      )
    }
  }
  return pathToFileURL(join(sdkRoot(), 'sdk.mjs')).href
}

let pending: Promise<string> | undefined
export function ensureClaudeSdk(): Promise<string> {
  pending ??= resolveClaudeSdk().finally(() => {
    pending = undefined
  })
  return pending
}

import { posix, win32 } from 'node:path'

const drive = /^[a-z]:[\\/]/i
const share = /^\\\\[^\\/]+\\[^\\/]+\\/

export function sourcePaths(path: string) {
  return drive.test(path) || share.test(path) ? win32 : posix
}

export function absoluteSource(path: string) {
  return path.startsWith('/') || drive.test(path) || share.test(path)
}

// Resolve against the snapshot's filesystem syntax, never the importing machine's current drive.
export function sourceName(path: string, windowsTarget = process.platform === 'win32'): string {
  const paths = sourcePaths(path)
  const normalized = paths === win32 ? path.replaceAll('/', '\\') : path
  const root = paths.parse(normalized).root
  if (
    !root ||
    normalized === root ||
    normalized.includes('\0') ||
    paths.normalize(normalized) !== normalized
  ) {
    throw new Error(`无效源路径 · ${path}`)
  }
  const components = normalized.slice(root.length).split(paths.sep)
  if (paths === win32) {
    if (drive.test(root)) {
      components.unshift('Drives', root[0].toUpperCase())
    } else {
      components.unshift('Shares', ...root.slice(2, -1).split('\\'))
    }
  }
  for (const part of components) {
    if (
      !part ||
      part === '.' ||
      part === '..' ||
      ((windowsTarget || paths === win32) &&
        (/[<>:"\\|?*]|[. ]$/.test(part) ||
          Array.from(part).some((char) => char.charCodeAt(0) < 32) ||
          /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))
    ) {
      throw new Error(`目标系统不支持此文件名 · ${path}`)
    }
  }
  return components.join('/')
}

export function sourceBelow(root: string, path: string): boolean {
  const paths = sourcePaths(root)
  if (!absoluteSource(root) || !absoluteSource(path) || paths !== sourcePaths(path)) {
    return false
  }
  const rel = paths.relative(root, path)
  return rel !== '..' && !rel.startsWith(`..${paths.sep}`) && !paths.isAbsolute(rel)
}

export function referenceSplit(value: string): number {
  const position = value.indexOf('::')
  return position > 0 && absoluteSource(value.slice(position + 2)) ? position : -1
}

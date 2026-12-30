import { open, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { LibraryItem, ReadLibrary } from '../../shared/full-backup'

type RecordRow = {
  id: string
  name?: string
  displayName?: string
  folderWorkspaceId?: string
  chatSessionId?: string
  conversationName?: string
  folderPath?: string
  path?: string
  kind?: string
  transcript?: string
}

async function library(archive: string): Promise<LibraryItem[]> {
  const { groups }: { groups: { kind: string; records: RecordRow[] }[] } = JSON.parse(
    await readFile(join(archive, 'catalog.json'), 'utf8')
  )
  const all = groups.flatMap((group) => group.records)
  const byId = new Map(all.map((row) => [row.id, row]))
  const result: LibraryItem[] = []
  for (const { kind, records } of groups) {
    for (const row of records) {
      const name = row.name || row.displayName || row.conversationName || row.id
      if (kind === 'sessions' && row.transcript) {
        result.push({ group: '历史会话', name, path: row.transcript, kind: 'file' })
      } else if (kind === 'bots') {
        const folder = byId.get(row.folderWorkspaceId ?? '')?.folderPath
        const chat = byId.get(row.chatSessionId ?? '')?.transcript
        if (folder) {
          result.push({
            group: 'Bot',
            name: `${name} · 身份与记忆`,
            path: relative(archive, folder),
            kind: 'folder'
          })
        }
        if (chat) {
          result.push({ group: 'Bot', name: `${name} · 对话`, path: chat, kind: 'file' })
        }
      } else if (kind === 'repos' && row.path) {
        result.push({
          group: '项目',
          name,
          path: relative(archive, row.path),
          kind: row.kind === 'git' ? 'git' : 'folder'
        })
      } else if ((kind === 'folderWorkspaces' || kind === 'worktrees') && row.folderPath) {
        result.push({
          group: '工作区',
          name,
          path: relative(archive, row.folderPath),
          kind: 'folder'
        })
      }
    }
  }
  result.push({
    group: '全部文件',
    name: '浏览所有源文件与智能体记录',
    path: 'Files',
    kind: 'folder'
  })
  return result.filter(
    (item) =>
      item.path === 'Files' ||
      item.path.startsWith(`Files${sep}`) ||
      /^Conversations[\\/]/.test(item.path)
  )
}

export const readLibrary: ReadLibrary = async (archive, relativePath) => {
  if ((await realpath(archive)) !== archive) {
    throw new Error('导入目录已变更')
  }
  if (!relativePath) {
    if ((await realpath(join(archive, 'catalog.json'))) !== join(archive, 'catalog.json')) {
      throw new Error('索引位置异常')
    }
    return { items: await library(archive) }
  }
  const path = join(archive, relativePath)
  if (!path.startsWith(archive + sep) || (await realpath(path)) !== path) {
    throw new Error('路径超出导入目录')
  }
  const info = await stat(path)
  if (info.isDirectory()) {
    const items: LibraryItem[] = []
    for (const file of await readdir(path, { withFileTypes: true })) {
      if (file.isSymbolicLink() || file.name === '.git') {
        continue
      }
      items.push({
        name: file.name,
        group: file.isDirectory() ? '目录' : '文件',
        kind: file.isDirectory() ? 'folder' : 'file',
        path: join(relativePath, file.name)
      })
    }
    return { items }
  }
  if (!info.isFile()) {
    throw new Error('无法读取此文件')
  }
  const file = await open(path, 'r')
  try {
    const data = Buffer.alloc(Math.min(info.size, 1024 * 1024))
    const { bytesRead } = await file.read(data)
    const text = data.subarray(0, bytesRead)
    return {
      items: [],
      text: text.includes(0) ? '二进制文件' : text.toString('utf8'),
      truncated: bytesRead < info.size
    }
  } finally {
    await file.close()
  }
}

import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import type { DataOperations } from './ripple-data-worker-entry'
import type { Progress } from './engine'

type Response = { id: number; result?: unknown; error?: string; progress?: Parameters<Progress> }
type Request = {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  progress?: Progress
}
let sequence = 0
let current: ReturnType<typeof launch> | undefined
function launch() {
  const pending = new Map<number, Request>()
  const entry = resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    'ripple-data-worker-entry.js'
  )
  const worker = spawnWorkerThread(entry, { name: 'orcaripple-local-data', execArgv: [] })
  worker.on('message', (message: Response) => {
    const request = pending.get(message.id)
    if (!request) {
      return
    }
    if (message.progress) {
      request.progress?.(...message.progress)
      return
    }
    pending.delete(message.id)
    if (message.error !== undefined) {
      request.reject(new Error(message.error))
    } else {
      request.resolve(message.result)
    }
    if (!pending.size) {
      worker.unref()
    }
  })
  const close = (error: Error) => {
    if (current?.worker === worker) {
      current = undefined
    }
    for (const request of pending.values()) {
      request.reject(error)
    }
    pending.clear()
  }
  worker.once('error', close)
  worker.once('exit', () => close(new Error('本地数据线程已退出')))
  worker.unref()
  return { worker, pending }
}
export function dataTask<K extends keyof DataOperations>(
  action: K,
  args: Parameters<DataOperations[K]>,
  progress?: Progress
): Promise<Awaited<ReturnType<DataOperations[K]>>>
export function dataTask(
  action: keyof DataOperations,
  args: unknown[],
  progress?: Progress
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const { worker, pending } = (current ??= launch())
    const id = ++sequence
    worker.postMessage({ id, action, args })
    worker.ref()
    pending.set(id, {
      resolve,
      reject,
      progress
    })
  })
}

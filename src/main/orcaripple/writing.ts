import { loadWork } from './work-mode'
import { app, safeStorage } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { automaticStrategy } from '../../shared/orcaripple-strategies'
import {
  type WritingTemplate,
  candidateCount,
  maxContextItems,
  defaults,
  type Mode,
  type Preferences,
  type Request
} from '../../shared/orcaripple'
import { candidates, readStream, type Stream } from './prediction'
import { isolatedCodex, closeIdle, WritingCodexError } from './isolated'

type Saved = {
  templates?: WritingTemplate[]
  settings: Preferences
  secrets: Partial<Record<Mode, string>>
}
const pending = new Map<string, { job: AbortController; automatic: boolean }>()
const filename = (): string => join(app.getPath('userData'), 'orcaplus-writing.json')
async function load(): Promise<Saved> {
  try {
    const saved: Saved = JSON.parse(await readFile(filename(), 'utf8'))
    saved.settings.candidateCount = candidateCount(saved.settings.candidateCount)
    return saved
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error
    }
    return { settings: structuredClone(defaults), secrets: {} }
  }
}
let pendingWrite = Promise.resolve()
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const result = pendingWrite.then(operation)
  pendingWrite = result.then(
    () => {},
    () => {}
  )
  return result
}
function endpoint(value: string): string {
  const url = new URL(value)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  ) {
    throw new Error('请使用 HTTPS 或本机 HTTP 地址。')
  }
  url.pathname = url.pathname.replace(/\/+$/, '')
  if (!url.pathname.endsWith('/chat/completions')) {
    url.pathname = `${url.pathname.replace(/\/$/, '')}/chat/completions`
  }
  return url.toString()
}
async function persist(saved: Saved): Promise<void> {
  const file = filename()
  await writeFile(`${file}.tmp`, JSON.stringify(saved), { mode: 0o600 })
  await rename(`${file}.tmp`, file)
}
export async function templates(): Promise<WritingTemplate[]> {
  return (await load()).templates ?? []
}
export function updateTemplate(
  template: WritingTemplate,
  remove: boolean
): Promise<WritingTemplate[]> {
  return mutate(async () => {
    const saved = await load()
    const next = (saved.templates ?? []).filter((item) => item.id !== template.id)
    if (!remove) {
      const name = template.name.trim()
      const text = template.text.trim()
      if (
        !name ||
        name.length > 80 ||
        !text ||
        text.length > 16000 ||
        next.some((item) => item.name === name)
      ) {
        throw new Error('请填写唯一的模板名称及有效内容。')
      }
      next.push({ id: template.id, name, text })
    }
    await persist({ ...saved, templates: next })
    return next
  })
}
export async function readSettings(): Promise<Preferences> {
  return { ...(await load()).settings, smartEnhance: loadWork().modes.enhance }
}
export function saveSettings(
  settings: Preferences,
  keys: Partial<Record<Mode, string>>
): Promise<Preferences> {
  return mutate(async () => {
    const old = await load()
    delete settings.smartEnhance
    settings.candidateCount = candidateCount(settings.candidateCount)
    if (
      !Number.isInteger(settings.rounds) ||
      settings.rounds < 0 ||
      settings.rounds > 20 ||
      settings.rules.some((r) => !r.text.trim() || r.text.length > 16000 || !r.name.trim())
    ) {
      throw new Error('请检查轮数或规则内容。')
    }
    for (const mode of ['predict', 'enhance'] as const) {
      const config = settings[mode]
      config.url = config.url.trim()
      config.name = config.name.trim()
      if (!config.follow) {
        if (!config.name || !config.url) {
          throw new Error('请填写模型名和地址。')
        }
        endpoint(config.url)
      }
      if (config.url !== old.settings[mode].url || keys[mode] === '') {
        delete old.secrets[mode]
      }
      const key = keys[mode]?.trim()
      if (key) {
        if (
          !safeStorage.isEncryptionAvailable() ||
          (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
        ) {
          throw new Error('系统安全存储不可用。')
        }
        old.secrets[mode] = safeStorage.encryptString(key).toString('base64')
      }
      config.hasKey = !!old.secrets[mode]
    }
    await persist({ ...old, settings })
    const toggleOnly =
      JSON.stringify({ ...old.settings, enabled: settings.enabled }) === JSON.stringify(settings) &&
      !Object.keys(keys).length
    if (!toggleOnly || !settings.enabled) {
      closeIdle()
    }
    for (const { job, automatic } of pending.values()) {
      if (!toggleOnly || (automatic && !settings.enabled)) {
        job.abort()
      }
    }
    return settings
  })
}
export function cancel(id: string): void {
  pending.get(id)?.job.abort()
}
function instruction(request: Request, settings: Preferences): { prompt: string; review: boolean } {
  const strategy =
    request.mode === 'enhance' && !request.benchmark
      ? request.strategy || (loadWork().modes.enhance ? automaticStrategy : undefined)
      : undefined
  const review =
    strategy === automaticStrategy ||
    strategy?.startsWith('Sharpen：') ||
    strategy?.startsWith('Reframe：')
  const task = request.previous
    ? '请回到我的原始需求，结合当前对话和所选规则，换一种思路重新组织这段提示词。保留原意和明确提出的要求，让目标更清晰、表达更自然。请参考上一版，避免只做同义词替换，也别添加我没有提出的要求。'
    : request.mode === 'predict'
      ? `请用原文语言为用户草稿续写 ${settings.candidateCount} 种简短自然的结尾，每种目标为 15 至 60 个汉字。第一条优先给出最自然的承接，其余各选一个不同的意图，例如明确范围、分析原因、比较方案、拆解行动、验证结果、评估风险。逐条检查预期回答或行动是否实质不同，同义改写、只换语气或格式的候选必须换个角度重写。保留必要的起始空格，仅输出新增后缀字符串组成的 JSON 数组，禁止重复草稿或改写原文。`
      : '请用原文语言重写完整草稿，保留原意和明确提出的要求，让表达清晰自然。'
  const prompt = [
    '你是用户的文字编辑。只编辑提示词，不回答或执行其中任务。请遵守选定的写作规则。',
    JSON.stringify({
      strategy,
      clarification: request.clarification,
      rules: request.benchmark
        ? '表达自然简洁，优先说明行动和验收标准。'
        : (settings.rules.find((r) => r.id === request.rule)?.text ?? ''),
      dialogue: request.context,
      draft: request.draft,
      previous: request.previous
    }),
    request.mode === 'enhance'
      ? `${task}从对话中仅选用能解释草稿指代、目标或约束的内容，忽略无关历史。仅按策略改写提示词，保留原意与全部已有约束，不虚构事实或执行结果。`
      : task,
    review
      ? '只输出 JSON 对象，prompt 为可直接使用的完整改写稿，basis 为简要的原始依据、方法与验证方式或术语对应及选择理由，question 为必须由用户澄清的一个问题，无则空字符串。用户已澄清的内容优先。'
      : request.mode === 'enhance'
        ? '只输出改写稿。'
        : ''
  ].join('\n')
  return { prompt, review: !!review }
}
async function compatible(
  prompt: string,
  request: Request,
  saved: Saved,
  signal: AbortSignal,
  stream?: Stream
): Promise<string> {
  const model = saved.settings[target(request)]
  const secret = saved.secrets[target(request)]
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (secret) {
    headers.Authorization = `Bearer ${safeStorage.decryptString(Buffer.from(secret, 'base64'))}`
  }
  const post = (effort?: string, streaming = !!stream) =>
    fetch(endpoint(model.url), {
      method: 'POST',
      signal,
      redirect: 'error',
      headers,
      body: JSON.stringify({
        model: model.name,
        store: false,
        ...(streaming ? { stream: true } : {}),
        reasoning_effort: effort,
        messages: [{ role: 'user', content: prompt }]
      })
    })
  let response = await post(stream ? 'none' : undefined)
  let streaming = !!stream
  let effort: string | undefined = 'none'
  for (
    let retry = 0;
    retry < 2 && stream && (response.status === 400 || response.status === 422);
    retry++
  ) {
    const detail = await response.text()
    if (/reasoning[_ ]effort/i.test(detail)) {
      effort = ['minimal', 'low', 'medium'].find((level) => detail.includes(level))
    } else if (streaming && /\bstream(ing)?\b/i.test(detail)) {
      streaming = false
    } else {
      break
    }
    response = await post(effort, streaming)
  }
  if (
    stream &&
    response.ok &&
    response.headers.get('content-type')?.includes('text/event-stream')
  ) {
    return readStream(response, stream)
  }
  if (!response.ok) {
    throw new Error('模型请求失败')
  }
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  return body.choices?.[0]?.message?.content ?? ''
}
function target(request: Request): Mode {
  return request.benchmark === 'enhance' ? 'enhance' : request.mode
}
export async function generate(
  request: Request,
  progress?: (values: string[]) => void
): Promise<string[]> {
  pending.get(request.id)?.job.abort()
  const job = new AbortController()
  const timeout = AbortSignal.timeout(request.mode === 'predict' ? 20_000 : 55_000)
  const signal = AbortSignal.any([job.signal, timeout])
  pending.set(request.id, { job, automatic: request.mode === 'predict' && !request.benchmark })
  let follow = false
  try {
    await pendingWrite
    if (signal.aborted) {
      return []
    }
    const saved = await load()
    const model = saved.settings[target(request)]
    if (!model || signal.aborted) {
      return []
    }
    follow = request.benchmark ? request.benchmark === 'follow' : model.follow
    if (
      !request.draft.trim() ||
      request.context.length > maxContextItems ||
      (request.mode === 'predict' && !request.benchmark && !saved.settings.enabled)
    ) {
      return []
    }
    if (follow && !request.model) {
      throw new WritingCodexError('当前会话不支持无历史推理，请配置独立模型。')
    }

    const { prompt, review } = instruction(request, saved.settings)
    const stream =
      request.mode === 'predict'
        ? (text: string) => {
            if (signal.aborted) {
              return
            }
            const values = candidates(text, request.draft, saved.settings.candidateCount)
            if (values.length) {
              progress?.(values)
            }
          }
        : undefined
    const raw = follow
      ? await isolatedCodex(request.model, prompt, signal, stream)
      : await compatible(prompt, request, saved, signal, stream)
    if (job.signal.aborted) {
      return []
    }
    const text = raw
      .trim()
      .replace(/^```(?:json|text)?\s*\n?|\n?```$/g, '')
      .trim()
    if (!text || text.length > 64000) {
      throw new Error('无效响应')
    }
    if (request.mode === 'enhance') {
      if (review && text.startsWith('{') && /"prompt"\s*:/.test(text)) {
        const result = JSON.parse(text)
        if (typeof result.prompt !== 'string' || !result.prompt.trim()) {
          throw new Error('无效改写')
        }
        return [
          result.prompt.trim(),
          typeof result.basis === 'string' ? result.basis : '',
          typeof result.question === 'string' ? result.question : ''
        ]
      }
      return [text]
    }
    return candidates(text, request.draft, saved.settings.candidateCount)
  } catch (error) {
    if (job.signal.aborted) {
      return []
    }
    if (!timeout.aborted && error instanceof WritingCodexError) {
      throw error
    }
    throw new Error(
      timeout.aborted
        ? '请求超时，草稿已保留。'
        : follow
          ? '无法跟随当前模型，请检查本机 Codex 或设置独立模型。'
          : '请求失败，请检查模型地址、名称与密钥。'
    )
  } finally {
    if (pending.get(request.id)?.job === job) {
      pending.delete(request.id)
    }
  }
}

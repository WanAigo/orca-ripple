import { useTranslate } from '@/i18n/use-translate'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Gauge, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { Preferences, Request } from '../../../../shared/orcaripple'
import { currentWritingModel } from './use-writing'

type Target = NonNullable<Request['benchmark']>
type Result = {
  first?: number
  elapsed?: number
  value?: string
  failed?: boolean
  running?: boolean
}
const sample = '请帮我整理这次改动，'
export function ModelBenchmark({ settings }: { settings: Preferences }) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const model = currentWritingModel()
  const options: [Target, string][] = []
  if (model) {
    options.push(['follow', `当前会话 · ${model}`])
  }
  for (const mode of ['predict', 'enhance'] as const) {
    const config = settings[mode]
    if (config.url && config.name) {
      options.push([mode, `${mode === 'predict' ? '预判' : '增强'} · ${config.name}`])
    }
  }
  const [excluded, setExcluded] = useState<Target[]>([])
  const [results, setResults] = useState<Partial<Record<Target, Result>>>({})
  const [running, setRunning] = useState(false)
  const active = useRef('')
  useEffect(() => {
    setResults({})
    setRunning(false)
    return () => {
      if (active.current) {
        window.api.writing?.cancel(active.current)
      }
      active.current = ''
    }
  }, [settings, model])
  const selected = options.map((item) => item[0]).filter((key) => !excluded.includes(key))
  function cancel() {
    if (active.current) {
      window.api.writing?.cancel(active.current)
    }
    active.current = ''
    setRunning(false)
    setResults((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([, item]) => !item.running))
    )
  }
  async function run(targets: Target[]) {
    if (!window.api.writing || active.current) {
      return
    }
    setRunning(true)
    for (const key of targets) {
      const id = createNonSecureContextUuid()
      active.current = id
      const request: Request = {
        id,
        mode: 'predict',
        benchmark: key,
        draft: sample,
        model,
        rule: '',
        context: [{ question: '新版搜索做了哪些改动？', answer: '新增按时间筛选和空结果提示。' }]
      }
      const update = (result: Result) => setResults((previous) => ({ ...previous, [key]: result }))
      update({ running: true })
      let first: number | undefined
      const started = performance.now()
      const elapsed = () => Math.round(performance.now() - started)
      try {
        const values = await window.api.writing.generate(request, (partial) => {
          if (active.current !== id || !partial[0]) {
            return
          }
          if (first === undefined) {
            first = elapsed()
          }
          update({ running: true, value: partial[0], first })
        })
        if (active.current !== id) {
          return
        }
        update(values[0] ? { first, elapsed: elapsed(), value: values[0] } : { failed: true })
      } catch {
        if (active.current !== id) {
          return
        }
        update({ failed: true })
      }
    }
    active.current = ''
    setRunning(false)
  }
  return (
    <div className="border-t pt-3">
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown className={open ? 'size-4' : 'size-4 -rotate-90'} />
        {t('ripple.modelBenchmark', 'Model benchmark')}
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-settings-detail leading-relaxed text-muted-foreground">
            {t(
              'ripple.testSavedModelsInSequence',
              'Test saved models in sequence with the same Chinese prompt. First text measures time to the first visible response. Total time includes all suggestions.'
            )}
          </p>
          {!options.length && (
            <p className="text-xs text-muted-foreground">
              {t(
                'ripple.openALocalCodexChat',
                'Open a local Codex chat or save an independent model to run a benchmark.'
              )}
            </p>
          )}
          {options.map(([key, label]) => {
            const record = results[key]
            return (
              <div key={key} className="space-y-2 rounded-md bg-muted/40 p-3">
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={!excluded.includes(key)}
                    disabled={running}
                    onCheckedChange={(checked) =>
                      setExcluded(checked ? excluded.filter((t) => t !== key) : [...excluded, key])
                    }
                  />
                  <span className="min-w-0 break-all font-medium">{label}</span>
                  {record?.running && <Loader2 className="ml-auto size-3.5 animate-spin" />}
                </label>
                {record?.failed ? (
                  <div className="flex items-center justify-between gap-2 text-xs text-destructive">
                    {t(
                      'ripple.requestFailedOrReturnedNo',
                      'Request failed or returned no suggestions'
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="text-foreground"
                      disabled={running}
                      onClick={() => void run([key])}
                    >
                      {t('ripple.retry', 'Retry')}
                    </Button>
                  </div>
                ) : (
                  record && (
                    <>
                      <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
                        <span>
                          {t('ripple.firstText', 'First text')}{' '}
                          {record.first !== undefined
                            ? `${record.first} ${t('ripple.ms', 'ms')}`
                            : record.running
                              ? t('ripple.waiting', 'Waiting')
                              : t(
                                  'ripple.unavailableForNonStreamingResponses',
                                  'Unavailable for non-streaming responses'
                                )}
                        </span>
                        <span>
                          {t('ripple.total', 'Total')}{' '}
                          {record.elapsed !== undefined
                            ? `${record.elapsed} ${t('ripple.ms', 'ms')}`
                            : t('ripple.generating', 'Generating')}
                        </span>
                      </div>
                      {record.value && (
                        <p className="text-sm leading-relaxed">
                          <span className="text-muted-foreground">{sample}</span>
                          {record.value}
                        </p>
                      )}
                    </>
                  )
                )}
              </div>
            )
          })}
          <div className="flex justify-end">
            {running ? (
              <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                {t('ripple.cancelBenchmark', 'Cancel benchmark')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!selected.length}
                onClick={() => void run(selected)}
              >
                <Gauge />
                {t('ripple.startBenchmark', 'Start benchmark')}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

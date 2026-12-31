import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { ModelBenchmark } from './ModelBenchmark'
import { useRef, useState } from 'react'
import { Check, FileText, Plus, Upload, Trash2, Pencil, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import {
  candidateCount,
  maxCandidates,
  maxContextItems,
  type Mode,
  type Preferences
} from '../../../../shared/orcaripple'
import { usePreferences } from './use-writing-request'

export function Choices({
  value,
  label,
  items,
  change
}: {
  value: string
  label: string
  items: [string, string][]
  change: (id: string) => void
}) {
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger aria-label={label} size="sm" className="w-36 max-w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map(([id, name]) => (
          <SelectItem value={id} key={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function WritingRule({
  settings,
  value,
  change
}: {
  settings: Preferences
  value: string
  change: (rule: string) => void
}) {
  const t = useTranslate()
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span>{t('ripple.activeRules', 'Active rules')}</span>
      <div className="flex justify-end">
        <Choices
          label={t('ripple.activeRules', 'Active rules')}
          value={value || 'none'}
          items={[
            ['none', '不使用规则'],
            ...settings.rules.map((r): [string, string] => [r.id, r.name])
          ]}
          change={(v) => change(v === 'none' ? '' : v)}
        />
      </div>
    </div>
  )
}
export function Action({
  label,
  children,
  disabled,
  click
}: {
  label: string
  children: React.ReactNode
  disabled?: boolean
  click: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={label}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={click}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
export function WritingSettings() {
  const settings = usePreferences()
  return settings ? <WritingForm initial={settings} /> : null
}
type Rule = Preferences['rules'][number]
async function readRuleFile(selected: File): Promise<Rule | string> {
  if (!/\.(md|txt|json)$/i.test(selected.name) || selected.size > 64000) {
    return '请选择 64 KB 以内的 MD、TXT 或 JSON 文件。'
  }
  try {
    const text = (await selected.text()).trim()
    if (/\.json$/i.test(selected.name)) {
      JSON.parse(text)
    }
    if (!text || text.length > 16000) {
      return '规则内容应为 1 至 16,000 个字符。'
    }
    return { id: createNonSecureContextUuid(), name: selected.name, text }
  } catch {
    return '读取失败，请检查文件编码和 JSON 格式。'
  }
}
function WritingForm({ initial }: { initial: Preferences }) {
  const t = useTranslate()
  const [settings, setSettings] = useState(initial)
  const [keys, setKeys] = useState<Partial<Record<Mode, string>>>({})
  const [editing, setEditing] = useState<Rule>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  function update(patch: Partial<Preferences>) {
    setSaved(false)
    setError('')
    setSettings({ ...settings, ...patch })
  }
  async function importFile(selected: File) {
    const result = await readRuleFile(selected)
    if (typeof result === 'string') {
      setError(result)
      return
    }
    setEditing(result)
    setError('')
    setSaved(false)
  }
  async function toggle(enabled: boolean) {
    if (!window.api.writing || saving) {
      return
    }
    setSaving(true)
    setError('')
    try {
      await window.api.writing.save({ ...initial, enabled }, {})
      setSettings((current) => ({ ...current, enabled }))
      window.dispatchEvent(new Event('orcaripple-settings'))
    } catch {
      setError('切换智能续写失败，请重试。')
    }
    setSaving(false)
  }
  async function save() {
    if (!window.api.writing || saving) {
      return
    }
    setSaving(true)
    setError('')
    try {
      const next = await window.api.writing.save(settings, keys)
      setKeys({})
      setSettings(next)
      setSaved(true)
      window.dispatchEvent(new Event('orcaripple-settings'))
    } catch {
      setError('保存失败。请检查模型名称、HTTPS 或本机地址及系统安全存储。')
    }
    setSaving(false)
  }
  return (
    <fieldset
      disabled={saving}
      data-settings-row=""
      className="min-w-0 space-y-4 py-4 text-sm"
      data-writing-settings=""
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">{t('ripple.smartCompletion', 'Smart completion')}</h3>
          <p className="mt-1 text-settings-detail text-muted-foreground">
            {t(
              'ripple.suggestTextAsYouType',
              'Suggest text as you type. You can still use the wand to rewrite the entire draft when suggestions are off.'
            )}
          </p>
        </div>
        <Switch
          aria-label={t('ripple.smartCompletion', 'Smart completion')}
          checked={settings.enabled}
          onCheckedChange={(enabled) => void toggle(enabled)}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{t('ripple.candidateCount', 'Completion count')}</span>
        <Choices
          label={t('ripple.candidateCount', 'Completion count')}
          value={String(candidateCount(settings.candidateCount))}
          items={Array.from({ length: maxCandidates }, (_, i) => [String(i + 1), `${i + 1} 条`])}
          change={(v) => update({ candidateCount: Number(v) })}
        />
      </div>
      {(['predict', 'enhance'] as const).map((mode) => {
        const model = settings[mode]
        const label = mode === 'predict' ? '预判模型' : '增强模型'
        const patch = (value: Partial<typeof model>) => update({ [mode]: { ...model, ...value } })
        return (
          <div key={mode} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span>{label}</span>
              <Choices
                label={label}
                value={model.follow ? 'follow' : 'custom'}
                items={[
                  ['follow', '跟随会话模型'],
                  ['custom', '独立模型']
                ]}
                change={(v) => patch({ follow: v === 'follow' })}
              />
            </div>
            {!model.follow && (
              <div className="grid gap-2 rounded-md bg-muted/40 p-3">
                <Input
                  aria-label={`${label}${t('ripple.endpoint', 'Endpoint')}`}
                  placeholder={t(
                    'ripple.openaiCompatibleEndpointHttpsExample',
                    'OpenAI-compatible endpoint · https://example.com/v1'
                  )}
                  value={model.url}
                  onChange={(e) => {
                    patch({ url: e.target.value, hasKey: false })
                    setKeys({ ...keys, [mode]: '' })
                  }}
                />
                <Input
                  aria-label={`${label}${t('ripple.name', 'Name')}`}
                  placeholder={t('ripple.modelName', 'Model name')}
                  value={model.name}
                  onChange={(e) => patch({ name: e.target.value })}
                />
                <div className="flex items-center gap-1">
                  <Input
                    type="password"
                    autoComplete="new-password"
                    aria-label={`${label}${t('ripple.apiKey', 'API key')}`}
                    placeholder={
                      model.hasKey
                        ? t(
                            'ripple.keyStoredSecurelyTypeTo',
                            'Key stored securely · type to replace'
                          )
                        : t(
                            'ripple.apiKeyOptionalForLocal',
                            'API key · optional for local services'
                          )
                    }
                    value={keys[mode] ?? ''}
                    onChange={(e) => {
                      setKeys({ ...keys, [mode]: e.target.value })
                      setSaved(false)
                    }}
                  />
                  {model.hasKey && (
                    <Action
                      label={t('ripple.clearKey', 'Clear key')}
                      click={() => {
                        setKeys({ ...keys, [mode]: '' })
                        patch({ hasKey: false })
                      }}
                    >
                      <KeyRound />
                    </Action>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}
      <p className="text-settings-detail leading-relaxed text-muted-foreground">
        {t(
          'ripple.followModeUsesATemporary',
          'Follow mode uses a temporary local Codex session. Choose an independent model for other agents.'
        )}
      </p>
      <p className="rounded-md bg-muted/50 px-3 py-2 text-settings-detail leading-relaxed text-muted-foreground">
        {t(
          'ripple.theModelReceivesYourDraft',
          'The model receives the draft, selected rules and up to 2,000 characters per message. Completion uses whole exchanges. Rewriting uses up to {{limit}} messages. Right-click the wand to choose how many. Regeneration includes the previous version. Retention depends on the provider.',
          { limit: maxContextItems }
        )}
      </p>
      <div className="flex items-center justify-between gap-4 text-sm">
        <span>{t('ripple.conversationContext', 'Conversation context')}</span>
        <Choices
          label={t('ripple.conversationContext', 'Conversation context')}
          value={String(settings.rounds)}
          items={Array.from({ length: maxContextItems + 1 }, (_, i) => [
            String(i),
            i ? `最近 ${i} 轮` : '仅草稿'
          ])}
          change={(v) => update({ rounds: Number(v) })}
        />
      </div>
      <WritingRule settings={settings} value={settings.rule} change={(rule) => update({ rule })} />
      <div className="space-y-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{t('ripple.ruleLibrary', 'Rule library')}</span>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => file.current?.click()}
              disabled={!!editing}
            >
              <Upload />
              {t('ripple.importFile', 'Import file')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!!editing}
              onClick={() => {
                setEditing({ id: createNonSecureContextUuid(), name: '', text: '' })
                setSaved(false)
              }}
            >
              <Plus />
              {t('ripple.pasteStyle', 'Paste style')}
            </Button>
          </div>
        </div>
        <input
          hidden
          ref={file}
          type="file"
          accept=".md,.txt,.json"
          onChange={(event) => {
            const f = event.target.files?.[0]
            event.target.value = ''
            if (f) {
              void importFile(f)
            }
          }}
        />
        {!settings.rules.length && !editing && (
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'ripple.importMarkdownTextOrJson',
              'Import Markdown, text or JSON, or paste a writing sample.'
            )}
          </p>
        )}
        {settings.rules.map((r) => (
          <div
            key={r.id}
            className="flex items-center gap-1 rounded-md px-2 hover:bg-accent data-[current=true]:bg-accent"
            data-current={settings.rule === r.id}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
              onClick={() => update({ rule: r.id })}
            >
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{r.name}</span>
              {settings.rule === r.id && <Check className="size-3.5" />}
            </button>
            <Action
              label={t('ripple.editRule', 'Edit rule')}
              disabled={!!editing}
              click={() => setEditing(r)}
            >
              <Pencil />
            </Action>
            <Action
              label={t('ripple.removeRule', 'Remove rule')}
              disabled={!!editing}
              click={() =>
                update({
                  rules: settings.rules.filter((x) => x.id !== r.id),
                  rule: settings.rule === r.id ? '' : settings.rule
                })
              }
            >
              <Trash2 />
            </Action>
          </div>
        ))}
        {editing && (
          <div className="space-y-2">
            <Input
              aria-label={t('ripple.ruleName', 'Rule name')}
              maxLength={80}
              placeholder={t('ripple.ruleName', 'Rule name')}
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
            <Textarea
              aria-label={t('ripple.ruleText', 'Rule text')}
              className="max-h-56 min-h-24"
              maxLength={16000}
              value={editing.text}
              placeholder={t('ripple.pasteARuleOrStyle', 'Paste a rule or style example…')}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            />
            <div className="flex justify-end gap-1">
              <Button type="button" size="xs" variant="ghost" onClick={() => setEditing(undefined)}>
                {t('ripple.cancel', 'Cancel')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={!editing.name.trim() || !editing.text.trim()}
                onClick={() => {
                  update({
                    rules: [...settings.rules.filter((x) => x.id !== editing.id), editing],
                    rule: editing.id
                  })
                  setEditing(undefined)
                }}
              >
                {t('ripple.addAndSelect', 'Add and select')}
              </Button>
            </div>
          </div>
        )}
      </div>
      <ModelBenchmark settings={initial} />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          size="sm"
          type="button"
          disabled={!!editing || saving || saved}
          onClick={() => void save()}
        >
          {saving
            ? t('ripple.saving', 'Saving…')
            : saved
              ? t('ripple.saved', 'Saved')
              : t('ripple.saveSettings', 'Save settings')}
        </Button>
      </div>
    </fieldset>
  )
}

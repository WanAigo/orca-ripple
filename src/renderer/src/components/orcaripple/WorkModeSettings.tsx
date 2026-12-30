import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  skillDraft,
  type RuleState,
  type WorkChange,
  type WorkModes,
  type WorkReview,
  type WorkRule
} from '../../../../shared/orcaripple-modes'

const switches: [keyof WorkModes, string, string][] = [
  ['enhance', '智能增强', '魔棒自动选择深化或术语改写策略，编程时明确范围与关键取舍。'],
  ['verify', '实证验收', '要求从实际入口复现、定位根因、回归，并列出证据和未验证项。'],
  ['correct', '重复错误分析', '归纳反复纠正的问题，优先建议结构约束、自动检查或回归测试。'],
  ['learn', '个人习惯学习', '在本机整理本人反复提出的偏好。关闭后暂停学习和应用个人习惯。'],
  ['skills', '生成 Skills', '将建议整理为应用内 Skill 草稿。关闭后仅按已确认的规则文本应用。']
]
const states: Record<RuleState, string> = {
  pending: '待确认',
  active: '已确认',
  disabled: '已停用',
  rejected: '已拒绝'
}

type Save = (change: WorkChange) => Promise<boolean>
function RuleEditor({ rule, review, save }: { rule: WorkRule; review: WorkReview; save: Save }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [text, setText] = useState(rule.text)
  const [global, setGlobal] = useState(rule.global)
  const [editing, setEditing] = useState(false)
  const dirty = text !== rule.text || global !== rule.global
  const draft = skillDraft({ ...rule, text })
  async function update(state: RuleState) {
    const applying = state === 'active'
    if (
      await save({
        id: rule.id,
        state,
        text: applying ? text : rule.text,
        global: applying ? global : rule.global
      })
    ) {
      setEditing(false)
    }
  }
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{rule.topic}</span>
        <span className="text-xs text-muted-foreground">
          {rule.kind === 'correct'
            ? t('ripple.repeatedCorrection', 'Repeated correction')
            : t('ripple.personalPreference', 'Personal preference')}{' '}
          · {rule.sources.length} {t('ripple.examples', 'examples')}
        </span>
        {rule.state === 'active' && !review.modes[rule.kind] && (
          <span className="text-xs text-muted-foreground">
            {t('ripple.modePaused', 'Mode paused')}
          </span>
        )}
      </div>
      {editing ? (
        <>
          <Textarea
            maxLength={1000}
            aria-label={t('ripple.ruleText', 'Rule text')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <label className="flex items-center justify-between gap-3 text-xs">
            {t('ripple.applyToAllLocalWorkspaces', 'Apply to all local workspaces')}
            <Switch checked={global} onCheckedChange={setGlobal} />
          </label>
        </>
      ) : (
        <p className="whitespace-pre-wrap wrap-anywhere">{rule.text}</p>
      )}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer wrap-anywhere">
          {t('ripple.sourceAndScope', 'Source and scope ·')}{' '}
          {global ? t('ripple.allWorkspaces', 'All workspaces') : rule.workspace}
        </summary>
        <p className="my-1 wrap-anywhere">
          {t('ripple.sourceWorkspace', 'Source workspace')} {rule.workspace}
        </p>
        {rule.sources.map((source) => (
          <div className="tabular-nums" key={source.key}>
            {new Date(source.time).toLocaleString(locale)}{' '}
            {t('ripple.conversation', '· Conversation')} {source.chat}{' '}
            {t('ripple.message', '· Message')} {source.key.slice(0, 8)}
          </div>
        ))}
      </details>
      {review.modes.skills && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            {rule.state === 'active' && !dirty
              ? t('ripple.viewSkill', 'View skill')
              : t('ripple.viewSkillDraft', 'View skill draft')}
          </summary>
          <pre className="mt-2 select-text rounded-md bg-muted p-2 whitespace-pre-wrap wrap-anywhere">
            {draft}
          </pre>
        </details>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {editing ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setText(rule.text)
              setGlobal(rule.global)
              setEditing(false)
            }}
          >
            {t('ripple.cancel', 'Cancel')}
          </Button>
        ) : (
          <>
            {rule.state === 'active' && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void update('disabled')}
              >
                {t('ripple.disable', 'Disable')}
              </Button>
            )}
            {rule.state !== 'pending' && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void update('pending')}
              >
                {t('ripple.undo', 'Undo')}
                {rule.state === 'rejected'
                  ? t('ripple.reject', 'Reject')
                  : t('ripple.confirm', 'Confirm')}
              </Button>
            )}
            {rule.state === 'pending' && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void update('rejected')}
              >
                {t('ripple.reject', 'Reject')}
              </Button>
            )}
            {rule.state !== 'rejected' && (
              <Button type="button" variant="outline" size="xs" onClick={() => setEditing(true)}>
                {t('ripple.edit', 'Edit')}
              </Button>
            )}
          </>
        )}
        {(editing || rule.state === 'pending' || rule.state === 'disabled') && (
          <Button
            type="button"
            size="xs"
            disabled={!text.trim()}
            onClick={() => void update('active')}
          >
            {rule.state === 'disabled'
              ? t('ripple.enableAgain', 'Enable again')
              : t('ripple.confirmAndApply', 'Confirm and apply')}
          </Button>
        )}
      </div>
    </div>
  )
}
export function WorkModeSettings() {
  const t = useTranslate()
  const [review, setReview] = useState<WorkReview>()
  const [tab, setTab] = useState<RuleState>('pending')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const api = window.api?.workMode
  useEffect(() => {
    let live = true
    const refresh = () =>
      void api
        ?.review()
        .then((value) => {
          if (live) {
            setReview(value)
          }
        })
        .catch(() => {
          if (live) {
            setError('读取工作模式失败')
          }
        })
    if (!api || busy) {
      return
    }
    if (!review) {
      refresh()
    }
    const stop = installWindowVisibilityInterval({
      run: refresh,
      intervalMs: 10000,
      slowWhileUnfocused: true
    })
    return () => {
      live = false
      stop()
    }
  }, [api, busy, review])
  if (!api) {
    return null
  }
  async function save(change: WorkChange) {
    if (!api || busy) {
      return false
    }
    setBusy(true)
    setError('')
    try {
      const result = await api.review(change)
      setReview(result)
      if ('mode' in change && change.mode === 'enhance') {
        window.dispatchEvent(new Event('orcaripple-settings'))
      }
      if ('id' in change) {
        setTab(change.state)
      }
      setBusy(false)
      return true
    } catch {
      setError('保存失败，请检查规则中的敏感信息和本机写入权限。')
      setBusy(false)
      return false
    }
  }
  if (!review) {
    return error ? <p role="alert">{error}</p> : null
  }
  const rows = review.rules.filter((rule) => rule.state === tab)
  return (
    <fieldset
      data-settings-row=""
      data-work-mode=""
      disabled={busy}
      className="min-w-0 space-y-4 py-4 text-sm"
    >
      <h3 className="text-settings-heading font-semibold">
        {t('ripple.aiWorkModes', 'AI work modes')}
      </h3>
      {switches.map(([mode, name, description]) => (
        <div key={mode} className="flex items-center justify-between gap-4">
          <div>
            <div className="font-medium">{name}</div>
            <p className="mt-1 text-settings-detail text-muted-foreground">{description}</p>
          </div>
          <Switch
            aria-label={name}
            checked={review.modes[mode]}
            onCheckedChange={(enabled) => void save({ mode, enabled })}
          />
        </div>
      ))}
      <div className="space-y-3 border-t pt-3">
        <div className="flex items-center justify-between">
          <span className="font-medium">{t('ripple.workRules', 'Work rules')}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!review.modes.learn && !review.modes.correct}
            onClick={() => void save({ scan: true })}
          >
            {t('ripple.analyzeAgain', 'Analyze again')}
          </Button>
        </div>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'ripple.repeatedPreferencesAreSummarizedLocally',
            'Repeated preferences are summarized locally by workspace. Quotes and sensitive information are filtered. Approved matching rules are sent with tasks.'
          )}
        </p>
        {review.historyUnavailable && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('ripple.noReadableLocalChatHistory', 'No readable local chat history.')}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          {(Object.keys(states) as RuleState[]).map((state) => (
            <Button
              type="button"
              key={state}
              size="xs"
              variant={tab === state ? 'secondary' : 'ghost'}
              aria-pressed={tab === state}
              onClick={() => setTab(state)}
            >
              {states[state]} {review.rules.filter((item) => item.state === state).length}
            </Button>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {rows.length ? (
          rows.map((rule) => <RuleEditor key={rule.id} rule={rule} review={review} save={save} />)
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('ripple.no', 'No')}
            {states[tab]}
            {t('ripple.rulesYet', 'rules yet')}
          </p>
        )}
      </div>
    </fieldset>
  )
}

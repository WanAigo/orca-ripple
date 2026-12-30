import { useTranslate } from '@/i18n/use-translate'
import { useState, useEffect, Fragment } from 'react'
import { WandSparkles, Pencil, Trash2, Plus } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { WritingTemplate } from '../../../../shared/orcaripple'
import { writingGroups } from '../../../../shared/orcaripple-strategies'
import { Action } from './WritingSettings'

type MenuProps = {
  smart: boolean
  eligible: boolean
  apply: (strategy: string) => void
  onOpenChange: (open: boolean) => void
}

export function EnhanceMenu({ smart, eligible, apply, onOpenChange }: MenuProps) {
  const t = useTranslate()
  const [panel, setPanel] = useState<'custom' | 'manage'>()
  return (
    <>
      <DropdownMenu modal={false} onOpenChange={onOpenChange}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('ripple.improvePrompt', 'Improve prompt')}
                className="text-muted-foreground hover:text-foreground"
              >
                <WandSparkles className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t(
              'ripple.improvePromptRightClickFor',
              'Improve prompt · right-click for one-time settings'
            )}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side="top"
          align="end"
          className="w-56"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {writingGroups.map((group) => (
            <Fragment key={group[0]!.name}>
              {group.map((item) => (
                <DropdownMenuItem
                  key={item.name}
                  disabled={!eligible || (!item.instruction && !smart)}
                  onSelect={() => apply(item.instruction)}
                >
                  {item.name}
                  {!item.instruction && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {smart ? t('ripple.default', 'Default') : t('ripple.off', 'Off')}
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </Fragment>
          ))}
          <DropdownMenuItem disabled={!eligible} onSelect={() => setPanel('custom')}>
            {t('ripple.customPrompt', 'Custom prompt')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel('manage')}>
            {t('ripple.managePromptTemplates', 'Manage prompt templates')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {panel && (
        <TemplateDialog
          manage={panel === 'manage'}
          close={() => setPanel(undefined)}
          apply={apply}
          eligible={eligible}
        />
      )}
    </>
  )
}

function blankTemplate(): WritingTemplate {
  return { id: createNonSecureContextUuid(), name: '', text: '' }
}
function TemplateDialog({
  manage,
  close,
  apply,
  eligible
}: Pick<MenuProps, 'apply' | 'eligible'> & { manage: boolean; close: () => void }) {
  const t = useTranslate()
  const [templates, setTemplates] = useState<WritingTemplate[]>([])
  const [draft, setDraft] = useState(blankTemplate)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(true)
  useEffect(() => {
    void window.api
      .writing!.templates()
      .then(setTemplates)
      .catch(() => setError('无法读取模板'))
      .finally(() => setSaving(false))
  }, [])
  async function update(item: WritingTemplate, remove: boolean) {
    setSaving(true)
    setError('')
    try {
      const next = await window.api.writing!.updateTemplate(item, remove)
      setTemplates(next)
      if (manage && (!remove || draft.id === item.id)) {
        setDraft(blankTemplate())
      }
    } catch {
      setError('更新失败，请检查模板名称是否重复及本地写入权限。')
    }
    setSaving(false)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close()
        }
      }}
    >
      <DialogContent
        className="max-h-[85vh] overflow-y-auto scrollbar-sleek"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <DialogTitle>
          {manage
            ? t('ripple.managePromptTemplates', 'Manage prompt templates')
            : t('ripple.customPrompt', 'Custom prompt')}
        </DialogTitle>
        <DialogDescription>
          {t(
            'ripple.describeHowToRewriteThe',
            'Describe how to rewrite the draft. Save the instructions for reuse on this device.'
          )}
        </DialogDescription>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          {!!templates.length && (
            <div className="scrollbar-sleek max-h-40 overflow-y-auto">
              {templates.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-1 rounded-md px-2 hover:bg-accent data-[current=true]:bg-accent"
                  data-current={draft.id === item.id}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-w-0 flex-1 justify-start"
                    onClick={() => setDraft(item)}
                  >
                    <span className="truncate">{item.name}</span>
                  </Button>
                  {manage && (
                    <>
                      <Action
                        label={t('ripple.editTemplate', 'Edit template')}
                        click={() => setDraft(item)}
                      >
                        <Pencil />
                      </Action>
                      <Action
                        label={t('ripple.deleteTemplate', 'Delete template')}
                        click={() => void update(item, true)}
                      >
                        <Trash2 />
                      </Action>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          <Input
            aria-label={t('ripple.templateName', 'Template name')}
            placeholder={t('ripple.templateNameRequiredToSave', 'Template name (required to save)')}
            maxLength={80}
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
          <Textarea
            aria-label={t('ripple.rewriteInstructions', 'Rewrite instructions')}
            placeholder={t(
              'ripple.exampleTurnThisIntoA',
              'Example: Turn this into a developer request and keep the original constraints and examples.'
            )}
            maxLength={16000}
            className="min-h-28 max-h-52"
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDraft(blankTemplate())}
            >
              <Plus />
              {t('ripple.new', 'New')}
            </Button>
            <span className="flex-1" />
            <Button
              type="button"
              size="sm"
              variant={manage ? 'default' : 'outline'}
              disabled={!draft.name.trim() || !draft.text.trim()}
              onClick={() => void update(draft, false)}
            >
              {t('ripple.saveTemplate', 'Save template')}
            </Button>
            {!manage && (
              <Button
                type="button"
                size="sm"
                disabled={!eligible || !draft.text.trim()}
                onClick={() => {
                  close()
                  apply(draft.text.trim())
                }}
              >
                {t('ripple.rewriteDraft', 'Rewrite draft')}
              </Button>
            )}
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  )
}

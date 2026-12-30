import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useLayoutEffect, useRef, useState } from 'react'
import { Loader2, RotateCcw, Undo2, WandSparkles } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { EnhanceMenu } from './EnhanceMenu'
import { Action, WritingOptions } from './WritingSettings'
import type { Options } from '../../../../shared/orcaripple'
import type { useWriting } from './use-writing'

type Writing = ReturnType<typeof useWriting>
function WritingControls({ writing: w }: { writing: Writing }) {
  const t = useTranslate()
  const [override, setOverride] = useState<Options>()
  if (!w.prefs) {
    return null
  }
  return (
    <div
      className="absolute top-0.5 right-0 flex items-center rounded-md text-muted-foreground"
      data-writing-controls=""
      onContextMenu={(event) => event.stopPropagation()}
    >
      {w.busy ? (
        <Loader2 className="m-1.5 size-3.5 animate-spin motion-reduce:animate-none" />
      ) : w.preview ? null : w.version ? (
        <>
          <Action label={t('ripple.returnToOriginal', 'Return to original')} click={w.restore}>
            <Undo2 />
          </Action>
          <Action
            label={t('ripple.regenerate', 'Regenerate')}
            disabled={!w.eligible}
            click={() => void w.enhance()}
          >
            <RotateCcw />
          </Action>
        </>
      ) : (
        <Popover
          open={!!override}
          onOpenChange={(open) => {
            if (!open) {
              setOverride(undefined)
            }
          }}
        >
          <PopoverAnchor asChild>
            <div
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (w.prefs) {
                  setOverride({ rule: w.prefs.rule, rounds: w.prefs.rounds })
                }
              }}
            >
              <EnhanceMenu
                smart={w.prefs.smartEnhance !== false}
                eligible={w.eligible}
                apply={(strategy) => void w.enhance(undefined, strategy)}
                onOpenChange={w.setMenuOpen}
              />
            </div>
          </PopoverAnchor>
          {override && (
            <PopoverContent
              side="top"
              align="end"
              sideOffset={8}
              className="w-72 space-y-4 p-4"
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              <div className="flex items-center gap-2 text-sm font-medium">
                <WandSparkles className="size-4 text-muted-foreground" />
                {t('ripple.rewriteOptions', 'Rewrite options')}
              </div>
              <WritingOptions settings={w.prefs} value={override} change={setOverride} />
              <div className="flex items-center justify-between gap-2 border-t pt-3">
                <span className="text-xs text-muted-foreground">
                  {t('ripple.applyOnce', 'Apply once')}
                </span>
                <Button
                  type="button"
                  size="sm"
                  disabled={!w.eligible}
                  onClick={() => {
                    setOverride(undefined)
                    void w.enhance(override)
                  }}
                >
                  {t('ripple.rewriteDraft', 'Rewrite draft')}
                </Button>
              </div>
            </PopoverContent>
          )}
        </Popover>
      )}
    </div>
  )
}
// Reuse free space between the existing control groups without changing their overflow policy.
export function Status({ writing: w }: { writing: Writing }) {
  const t = useTranslate()
  const status = useRef<HTMLDivElement>(null)
  const visible = !!(w.busy || (w.feedback && !w.suffix))
  useLayoutEffect(() => {
    const node = status.current
    const bar = node?.parentElement?.querySelector<HTMLElement>('[data-compact][data-terminal]')
    const left = bar?.firstElementChild
    const right = bar?.lastElementChild
    if (!node || !bar || !left || !right) {
      return
    }
    function align() {
      if (!node || !bar || !left || !right) {
        return
      }
      const leading = left.getBoundingClientRect().right
      const gap = right.getBoundingClientRect().left - leading
      const fits = bar?.dataset.terminal !== 'true' && gap >= node.scrollWidth + 12
      node.style.position = fits ? 'absolute' : ''
      node.style.left = fits ? `${leading - bar.getBoundingClientRect().left + 6}px` : ''
      node.style.bottom = fits ? `${(bar.clientHeight - node.offsetHeight) / 2}px` : ''
      node.style.zIndex = fits ? '1' : ''
    }
    align()
    const observer = new ResizeObserver(align)
    for (const item of [node, bar, left, right]) {
      observer.observe(item)
    }
    return () => observer.disconnect()
  }, [visible])
  if (!visible) {
    return null
  }
  return (
    <div
      ref={status}
      role="status"
      className="pointer-events-none flex w-max max-w-full items-center gap-1.5 px-1.5 py-1 text-xs text-chat-foreground-faint"
      data-writing-status=""
    >
      {w.busy ? t('ripple.rewritingTheEntireDraft', 'Rewriting the entire draft…') : w.feedback}
    </div>
  )
}

function EnhancementReview({ writing: w }: { writing: Writing }) {
  const t = useTranslate()
  const [answer, setAnswer] = useState('')
  if (!w.preview) {
    return null
  }
  return (
    <div
      data-writing-options=""
      className="scrollbar-sleek absolute inset-x-0 bottom-full z-20 mb-2 max-h-[35vh] space-y-2 overflow-y-auto rounded-xl border bg-popover p-3 text-sm text-popover-foreground shadow-floating"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t('ripple.rewritePreview', 'Rewrite preview')}</span>
        <Button type="button" size="xs" variant="ghost" onClick={w.cancelPreview}>
          {t('ripple.cancel', 'Cancel')}
        </Button>
      </div>
      <p className="whitespace-pre-wrap wrap-anywhere">{w.preview.value}</p>
      {w.preview.basis && (
        <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">{w.preview.basis}</p>
      )}
      {w.preview.question && (
        <>
          <p>{w.preview.question}</p>
          <div className="flex gap-2">
            <Input
              aria-label={t('ripple.additionalInstructions', 'Additional instructions')}
              value={answer}
              maxLength={1500}
              onChange={(event) => setAnswer(event.target.value)}
            />
            <Button
              type="button"
              size="sm"
              disabled={!answer.trim() || !w.eligible}
              onClick={() => void w.enhance(undefined, undefined, answer.trim())}
            >
              {t('ripple.addDetailsAndRewrite', 'Add details and rewrite')}
            </Button>
          </div>
        </>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={!w.eligible}
          onClick={() => void w.enhance()}
        >
          {t('ripple.regenerate', 'Regenerate')}
        </Button>
        <Button type="button" size="xs" disabled={!w.eligible} onClick={w.acceptPreview}>
          {t('ripple.acceptRewrite', 'Accept rewrite')}
        </Button>
      </div>
    </div>
  )
}

export function OptionsPanel({ writing: w }: { writing: Writing }) {
  const t = useTranslate()
  if (w.preview && !w.busy) {
    return <EnhancementReview key={w.preview.request.id} writing={w} />
  }
  const pending = w.nativePending || w.predicting
  if (w.menuOpen || (!pending && !w.suffix)) {
    return null
  }
  return (
    <div
      data-writing-options=""
      className="scrollbar-sleek absolute inset-x-0 bottom-full z-20 mb-2 max-h-[35vh] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-floating"
    >
      <div
        role="status"
        className="flex flex-wrap items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground"
      >
        {pending && <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />}
        {pending ? t('ripple.completing', 'Completing…') : t('ripple.complete', 'Complete')}
        {w.suffix && (
          <>
            <span className="flex-1" />
            {w.options.length > 1 && (
              <>
                <ShortcutKeyCombo keys={['Tab']} size="compact" />
                {t('ripple.switch', 'Switch')}
              </>
            )}
            <ShortcutKeyCombo keys={['Enter']} size="compact" />
            {t('ripple.accept', 'Accept')}
          </>
        )}
      </div>
      {w.options.map((text, position) => (
        <Button
          key={position}
          type="button"
          variant="ghost"
          tabIndex={-1}
          data-writing-option=""
          data-current={position === w.index}
          aria-pressed={position === w.index}
          className="h-auto w-full justify-start gap-2 px-2 py-1.5 text-left text-sm font-normal whitespace-normal data-[current=true]:bg-accent data-[current=true]:ring-1 data-[current=true]:ring-inset data-[current=true]:ring-ring"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => w.select(position)}
        >
          <span className="text-xs text-muted-foreground tabular-nums">{position + 1}</span>
          <span className="line-clamp-2 wrap-anywhere">{text}</span>
        </Button>
      ))}
    </div>
  )
}

export function Surface({
  writing,
  scope,
  oneRow,
  children
}: {
  writing: Writing
  scope: string
  oneRow: boolean
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'group/suggestion relative',
        oneRow && 'min-w-0 flex-1',
        writing.showControls && (writing.version ? 'pr-14' : 'pr-7'),
        writing.suffix &&
          '[&_[data-native-chat-prompt-editor]>p:last-child]:after:content-(--writing-suffix) [&_[data-native-chat-prompt-editor]>p:last-child]:after:text-chat-foreground-faint [&_[data-native-chat-prompt-editor]>p:last-child]:after:pointer-events-none'
      )}
      style={
        writing.suffix
          ? ({ '--writing-suffix': JSON.stringify(writing.suffix) } as React.CSSProperties)
          : undefined
      }
      onFocusCapture={writing.inspect}
    >
      {children}
      {writing.showControls && <WritingControls key={scope} writing={writing} />}
    </div>
  )
}

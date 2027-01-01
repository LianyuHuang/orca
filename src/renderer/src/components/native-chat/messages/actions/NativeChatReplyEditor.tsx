import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { NativeChatReplyEditSurface } from './native-chat-reply-edit-context'

/** The reply's words as an editable field, in the row where the reply reads. */
export function NativeChatReplyEditor({
  itemId,
  words,
  edit
}: {
  itemId: string
  words: string
  edit: NativeChatReplyEditSurface
}): React.JSX.Element {
  const t = useTranslate()
  const [draft, setDraft] = useState(words)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    field.current?.focus()
  }, [])
  const saving = edit.savingItemId === itemId
  const canSave = !saving && /\S/.test(draft) && draft !== words
  const save = () => {
    if (canSave) {
      void edit.save(itemId, draft)
    }
  }
  const label = t('components.native-chat.replyEdit.field', 'Edit response')
  return (
    <div className="flex flex-col gap-2" data-native-chat-reply-editor={itemId}>
      <Textarea
        ref={field}
        value={draft}
        readOnly={saving}
        aria-label={label}
        className="max-h-[60vh] min-h-24 field-sizing-content"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (isImeCompositionKeyDown(event)) {
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            edit.close()
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
        }}
      />
      <div className="flex items-center gap-2">
        <p className="mr-auto text-xs text-chat-foreground-faint">
          {t(
            'components.native-chat.replyEdit.hint',
            'Later messages are kept. The agent continues as if it had written this.'
          )}
        </p>
        <Button type="button" variant="ghost" size="xs" disabled={saving} onClick={edit.close}>
          {t('components.native-chat.replyEdit.cancel', 'Cancel')}
        </Button>
        <Button type="button" size="xs" disabled={!canSave} onClick={save}>
          {saving
            ? t('components.native-chat.replyEdit.saving', 'Saving…')
            : t('components.native-chat.replyEdit.save', 'Save')}
        </Button>
      </div>
    </div>
  )
}

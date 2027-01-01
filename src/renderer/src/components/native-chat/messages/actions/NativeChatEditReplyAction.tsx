import { Pencil } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatReplyEditSurface } from './native-chat-reply-edit-context'
import { NativeChatForkAction } from './NativeChatForkAction'
import type { NativeChatForkRowAction } from './use-native-chat-fork'

function NativeChatEditReplyAction({
  itemId,
  edit
}: {
  itemId: string
  edit: NativeChatReplyEditSurface
}) {
  const t = useTranslate()
  const label = t('components.native-chat.replyEdit.action', 'Edit this response')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-chat-hint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-50"
          aria-label={label}
          aria-description={edit.disabledReason ?? undefined}
          aria-disabled={edit.disabledReason !== null}
          onClick={() => {
            if (edit.disabledReason === null) {
              edit.open(itemId)
            }
          }}
        >
          <Pencil className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {edit.disabledReason ??
          t(
            'components.native-chat.replyEdit.tooltip',
            'Edit this response. The agent continues as if it had written your version.'
          )}
      </TooltipContent>
    </Tooltip>
  )
}

/** The actions a reply row adds after the shared ones; null where it offers neither. */
export function NativeChatReplyRowActions({
  itemId,
  fork,
  edit
}: {
  itemId: string
  fork: NativeChatForkRowAction | undefined
  edit: NativeChatReplyEditSurface | undefined
}) {
  if (!fork && !edit) {
    return null
  }
  return (
    <>
      {fork ? <NativeChatForkAction itemId={itemId} fork={fork} /> : null}
      {edit ? <NativeChatEditReplyAction itemId={itemId} edit={edit} /> : null}
    </>
  )
}

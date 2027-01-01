import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { nativeChatForkInventory } from '#shared/native-chat/transcript/turns/native-chat-fork-offer'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentJournalRenderItem } from '#shared/agent-session/journal/agent-session-journal-types'
import { isRootAgentJournalItem } from '#shared/agent-session/journal/agent-session-journal-producer'
import { isAgentSessionReplyEditTarget } from '#shared/agent-session/lifecycle/rewind/agent-session-rewind'
import {
  agentSessionRewindFailureReason,
  agentSessionRewindReasonNotice
} from '#shared/agent-session/lifecycle/rewind/agent-session-rewind-request-types'
import { useStructuredAgentSessionHostEditsReplies } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import type { StructuredAgentSessionWrite } from '../../session/structured/writes/use-structured-agent-session-mutate'
import { sayNativeChatRewind } from './native-chat-rewind-copy'
import type { NativeChatReplyEditSurface } from './native-chat-reply-edit-context'
import type { NativeChatRewindSurface } from './use-native-chat-rewind-host'

/** Offered wherever the chat's own rewind is: an edit is a rewind that keeps the reply with new words. */
export function useStructuredAgentSessionReplyEdit(args: {
  target: RuntimeClientTarget
  journalItems: readonly AgentJournalRenderItem[]
  epoch: string | null
  contextFloorSequence: number
  rewind: NativeChatRewindSurface | undefined
  write: StructuredAgentSessionWrite
}): NativeChatReplyEditSurface | undefined {
  const { target, journalItems, epoch, contextFloorSequence, rewind, write } = args
  const hostEdits = useStructuredAgentSessionHostEditsReplies(target)
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [savingItemId, setSavingItemId] = useState<string | null>(null)
  const saving = useRef(false)
  const eligibleItemIds = useMemo(() => {
    const ids = new Set<string>()
    // A fork's notice closes what it inherited, which stays as its source chat wrote it.
    const floor = Math.max(
      contextFloorSequence,
      nativeChatForkInventory(journalItems).inheritedThroughSequence
    )
    for (const item of journalItems) {
      if (
        item.sequence > floor &&
        isRootAgentJournalItem(item) &&
        isAgentSessionReplyEditTarget(item)
      ) {
        ids.add(item.itemId)
      }
    }
    return ids
  }, [journalItems, contextFloorSequence])
  const close = useCallback(() => setOpenItemId(null), [])
  const save = useCallback(
    async (itemId: string, text: string) => {
      if (saving.current || epoch === null) {
        return
      }
      saving.current = true
      setSavingItemId(itemId)
      // No try/finally: React Compiler does not compile one without a catch.
      const outcome = await write('agentSession.rewind', 'agentSession.rewind', {
        itemId,
        expectedEpoch: epoch,
        replaceText: text
      }).finally(() => {
        saving.current = false
        setSavingItemId(null)
      })
      if (outcome.kind === 'done') {
        setOpenItemId((current) => (current === itemId ? null : current))
      } else if (outcome.kind === 'not-done') {
        toast.error(
          sayNativeChatRewind(
            agentSessionRewindReasonNotice(agentSessionRewindFailureReason(outcome.failure))
          )
        )
      }
    },
    [epoch, write]
  )
  const disabledReason = rewind?.disabledReason ?? null
  return useMemo(
    () =>
      rewind && hostEdits
        ? {
            eligibleItemIds,
            disabledReason,
            openItemId,
            savingItemId,
            open: setOpenItemId,
            close,
            save
          }
        : undefined,
    [rewind, hostEdits, eligibleItemIds, disabledReason, openItemId, savingItemId, close, save]
  )
}

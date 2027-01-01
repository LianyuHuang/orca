import { agentSessionProviderHandleChainHead } from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import {
  savedRewindKeys,
  type AgentSessionRewindRecord
} from '#shared/agent-session/lifecycle/rewind/agent-session-rewind'
import type { parseAgentJournalItemKey } from '#shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentSessionJournal } from '../../agent-session-journal/store/journal-store'
import type { AgentSessionRewindReason } from '#shared/agent-session/lifecycle/rewind/agent-session-rewind-reasons'
import type { StructuredAgentSessionAdapter } from '../providers/structured-agent-session-adapter'
import type {
  JournalRewindCut,
  JournalRewindSelection
} from '../../agent-session-journal/rewind/journal-domain-rewind-cut'

type StructuredRewindCut = JournalRewindCut

/** The SQL planner returns only the provider boundary; retained history stays on the writer. */
export function structuredRewindCut(journal: AgentSessionJournal, target: JournalRewindSelection) {
  return journal.reads.rewindCut(target)
}

/** Admission only; already-saved rewinds complete even if their target is no longer eligible. */
export async function isStructuredRewindTarget(
  journal: AgentSessionJournal,
  itemId: string,
  edited = false
) {
  const target = await journal.reads.rewindTarget(itemId)
  return edited ? target.editable : target.eligible
}

export async function providerItemIdOf(
  journal: AgentSessionJournal,
  itemId: string
): Promise<string> {
  const { submission } = await journal.reads.input({ kind: 'input-for-item', itemId })
  return savedRewindKeys(submission ? [submission] : []).providerKey(itemId)
}

/** Only records prepared by older builds lack a native predecessor proof. */
export function legacyRewindTurns(
  _journal: AgentSessionJournal,
  cut: StructuredRewindCut,
  _threadId: string
) {
  return 'beforeTurnId' in cut
    ? { beforeTurnId: cut.beforeTurnId, keptTurnId: cut.keptTurnId }
    : null
}

// Only rewind replaces an existing context, so a changed epoch proves replacement committed.
export async function rewindJournalCut(
  record: AgentSessionRecord | null,
  journal: AgentSessionJournal,
  rewind: AgentSessionRewindRecord
): Promise<{ alreadyReplaced: boolean; cut: StructuredRewindCut | null }> {
  const alreadyReplaced = (await journal.reads.cursor()).epoch !== rewind.expectedEpoch
  const head = record && agentSessionProviderHandleChainHead(record.providerHandleChain)?.handle
  const cut =
    alreadyReplaced || !record || (!head && !rewind.portable)
      ? null
      : await structuredRewindCut(journal, {
          itemId: rewind.itemId,
          provider: record.provider,
          nativeId: head?.nativeId ?? '',
          portable: rewind.portable,
          ...(rewind.edit ? { edited: true } : {})
        })
  return { alreadyReplaced, cut }
}

/** A child-thread identity never overrides the source conversation's scoped lifecycle turn. */
export function sourceThreadTurnMembership(
  identity: ReturnType<typeof parseAgentJournalItemKey>,
  threadId: string,
  lifecycleTurn: string | undefined
): string | undefined {
  return identity?.provider === 'codex' && identity.threadId === threadId
    ? identity.turnId
    : lifecycleTurn
}

/** An edit rewrites the agent's own history, which only a provider that rewinds by copying it allows. */
export function structuredReplyEditRefusal(
  edit: { text: string },
  rewind: { portable: boolean; restoreFiles: boolean; forks: boolean }
): AgentSessionRewindReason | null {
  if (rewind.portable || rewind.restoreFiles || !rewind.forks) {
    return 'unsupported'
  }
  return /\S/.test(edit.text) ? null : 'invalid-target'
}

/** The provider's copy for a cut that needs one; an edit without a copy is refused, never half-applied. */
export async function forkForStructuredRewind(
  adapter: Pick<StructuredAgentSessionAdapter, 'forkForRewind'>,
  input: {
    record: AgentSessionRecord
    cut: StructuredRewindCut
    edit: { text: string } | undefined
    rewindOperationId: string
  }
) {
  const { record, cut, edit, rewindOperationId } = input
  if ('beforeMessage' in cut) {
    return adapter.forkForRewind?.({ record, beforeMessage: cut.beforeMessage, rewindOperationId })
  }
  if (!edit) {
    return undefined
  }
  const fork =
    'editedMessage' in cut
      ? await adapter.forkForRewind?.({
          record,
          editedMessage: { ...cut.editedMessage, text: edit.text },
          rewindOperationId
        })
      : undefined
  return fork ?? { ok: false as const, reason: 'unsupported' as const }
}

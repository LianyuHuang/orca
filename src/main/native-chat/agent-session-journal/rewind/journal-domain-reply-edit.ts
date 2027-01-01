import type Database from '../../../sqlite/sync-database'
import type { AgentJournalRenderItem } from '#shared/agent-session/journal/agent-session-journal-types'
import { readJournalDomainDispatchItem } from '../dispatch/journal-domain-dispatch-placement'
import { writeJournalDomainCurrentItem } from '../items/journal-domain-current-item'

/** The kept reply takes its new words in the cut's own transaction, so no reader sees one without the other. */
export function replaceJournalReplyText(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  itemId: string,
  text: string,
  sequence: number
): AgentJournalRenderItem[] {
  const previous = readJournalDomainDispatchItem(db, target, itemId)
  if (!previous || previous.hidden || previous.item.body.kind !== 'message') {
    throw new Error('agent_session_rewind:invalid-target')
  }
  return writeJournalDomainCurrentItem(db, target, {
    item: {
      ...previous.item,
      revision: previous.item.revision + 1,
      body: { ...previous.item.body, blocks: [{ type: 'text', text }] }
    },
    previous,
    ordinal: previous.ordinal,
    hidden: false,
    ownerFence: previous.ownerFence,
    executionOwner: previous.executionOwner,
    recovered: true,
    writtenSequence: sequence
  })
}

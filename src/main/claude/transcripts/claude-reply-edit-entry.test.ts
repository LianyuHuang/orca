import type { SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import { expect, it } from 'vitest'
import { claudeSourceBlockId } from '../structured/journal/claude-streamed-block-identity'
import { claudeRecord } from '../structured/journal/claude-structured-item-translation'
import { stampClaudeForkOrigins } from './claude-fork-lineage'
import { applyClaudeReplyEdit } from './claude-reply-edit-entry'

const entry = (row: SessionStoreEntry): SessionStoreEntry => row
const thinking = { type: 'thinking', thinking: 'why', signature: 'signed' }

function transcript(): SessionStoreEntry[] {
  return [
    entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' } }),
    entry({ type: 'assistant', uuid: 'a1', message: { id: 'msg_1', content: [thinking] } }),
    entry({
      type: 'assistant',
      uuid: 'a2',
      message: { id: 'msg_1', content: [{ type: 'text', text: 'old' }] }
    }),
    entry({
      type: 'assistant',
      uuid: 'a3',
      message: { id: 'msg_2', content: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }] }
    })
  ]
}

/** What the SDK's fork writes: new uuids, and only the session each row was last copied from. */
function copyOf(sessionId: string, source: SessionStoreEntry[], prefix: string) {
  const copied = source.map((row) =>
    entry({
      ...row,
      uuid: `${prefix}-${String(row.uuid)}`,
      forkedFrom: { sessionId, messageUuid: row.uuid }
    })
  )
  return stampClaudeForkOrigins(source, copied)
}

const textOf = (entries: SessionStoreEntry[], at: number) =>
  claudeRecord(entries[at]?.message)?.content

it('replaces only the one text row, by row uuid or by streamed block id', () => {
  for (const uuid of ['a2', claudeSourceBlockId('msg_1', 1)]) {
    const entries = transcript()
    expect(applyClaudeReplyEdit(entries, { sessionId: 's0', uuid, text: 'new' })).toBe('a2')
    expect(textOf(entries, 2)).toEqual([{ type: 'text', text: 'new' }])
    expect(textOf(entries, 1)).toEqual([thinking])
  }
})

it('never rewrites signed thinking, tool calls or an unknown row', () => {
  for (const uuid of ['a1', 'a3', 'u1', 'missing']) {
    const entries = transcript()
    expect(applyClaudeReplyEdit(entries, { sessionId: 's0', uuid, text: 'new' })).toBeNull()
    expect(entries).toEqual(transcript())
  }
})

it('finds a reply by the name it had before any number of copies', () => {
  const first = copyOf('s0', transcript(), 'f1')
  const second = copyOf('s1', first, 'f2')
  const third = copyOf('s2', second, 'f3')
  expect(applyClaudeReplyEdit(third, { sessionId: 's0', uuid: 'a2', text: 'new' })).toBe(
    'f3-f2-f1-a2'
  )
  expect(textOf(third, 2)).toEqual([{ type: 'text', text: 'new' }])
  // The uuid a copy gave the row is not a name the chat ever used for it.
  expect(applyClaudeReplyEdit(third, { sessionId: 's1', uuid: 'f1-a2', text: 'x' })).toBeNull()
  expect(applyClaudeReplyEdit(third, { sessionId: 's0', uuid: 'f1-a2', text: 'x' })).toBeNull()
})

it('keeps the name a session imported from elsewhere gave its rows', () => {
  const imported = transcript().map((row) =>
    entry({ ...row, forkedFrom: { sessionId: 'outside', messageUuid: 'x' } })
  )
  const second = copyOf('s1', copyOf('s0', imported, 'f1'), 'f2')
  expect(applyClaudeReplyEdit(second, { sessionId: 's0', uuid: 'a2', text: 'new' })).toBe(
    'f2-f1-a2'
  )
})

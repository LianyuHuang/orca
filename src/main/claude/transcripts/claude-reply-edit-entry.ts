import type { SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import { claudeSourceBlockId } from '../structured/journal/claude-streamed-block-identity'
import { claudeRecord } from '../structured/journal/claude-structured-item-translation'
import { claudeEntryIsAnchor } from './claude-fork-lineage'

/** `sessionId` is the session the chat first read the reply from, which may be an earlier copy's source. */
export type ClaudeReplyEdit = { sessionId: string; uuid: string; text: string }

/**
 * Give the one transcript row holding a reply's words its new text, and return that row's uuid.
 * Null unless exactly one plain text row matches: signed thinking and tool calls are never rewritten.
 */
export function applyClaudeReplyEdit(
  entries: SessionStoreEntry[],
  edit: ClaudeReplyEdit
): string | null {
  // Claude Code writes one row per content block; builds before `apiBlockIndex` imply it by order.
  const blockPositions = new Map<string, number>()
  const matches: number[] = []
  entries.forEach((entry, at) => {
    const row = claudeRecord(entry)
    if (
      typeof row?.uuid !== 'string' ||
      row.isSidechain === true ||
      row.parent_tool_use_id != null
    ) {
      return
    }
    const message = claudeRecord(row.message)
    let matched = claudeEntryIsAnchor(row, edit)
    if (typeof message?.id === 'string') {
      const position = blockPositions.get(message.id) ?? 0
      blockPositions.set(message.id, position + 1)
      const index = typeof row.apiBlockIndex === 'number' ? row.apiBlockIndex : position
      matched ||= claudeSourceBlockId(message.id, index) === edit.uuid
    }
    if (matched) {
      matches.push(at)
    }
  })
  if (matches.length !== 1) {
    return null
  }
  const row = claudeRecord(entries[matches[0]!])!
  const message = claudeRecord(row.message)
  const content = message?.content
  if (
    row.type !== 'assistant' ||
    row.isApiErrorMessage === true ||
    !Array.isArray(content) ||
    content.length !== 1 ||
    claudeRecord(content[0])?.type !== 'text'
  ) {
    return null
  }
  entries[matches[0]!] = {
    ...entries[matches[0]!]!,
    message: { ...message, content: [{ type: 'text', text: edit.text }] }
  }
  return String(row.uuid)
}

import type { SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import { createReadStream } from 'node:fs'
import { splitTranscriptStreamLines } from '../../native-chat/transcript-streaming/transcript-stream-lines'
import { claudeRecord } from '../structured/journal/claude-structured-item-translation'

export type ClaudeEntryAnchor = { sessionId: string; uuid: string }

function anchorOf(value: unknown, uuidField: 'uuid' | 'messageUuid'): ClaudeEntryAnchor | null {
  const record = claudeRecord(value)
  const sessionId = record?.sessionId
  const uuid = record?.[uuidField]
  return typeof sessionId === 'string' && typeof uuid === 'string' ? { sessionId, uuid } : null
}

function storedOrigins(row: Record<string, unknown>): ClaudeEntryAnchor[] | null {
  return Array.isArray(row.orcaOrigin)
    ? row.orcaOrigin.flatMap((origin) => anchorOf(origin, 'uuid') ?? [])
    : null
}

/** The chat names a row by the session it first read it from; each copy gives the row a new uuid. */
export function claudeEntryIsAnchor(
  row: Record<string, unknown>,
  anchor: ClaudeEntryAnchor
): boolean {
  if (row.uuid === anchor.uuid) {
    return true
  }
  const copiedFrom = anchorOf(row.forkedFrom, 'messageUuid')
  return [...(copiedFrom ? [copiedFrom] : []), ...(storedOrigins(row) ?? [])].some(
    (origin) => origin.sessionId === anchor.sessionId && origin.uuid === anchor.uuid
  )
}

/**
 * The SDK records only the session a row was last copied from. Keep the names a row had before its
 * first copy, so a row stays findable after any number of copies.
 */
export function stampClaudeForkOrigins(
  source: readonly SessionStoreEntry[],
  copied: SessionStoreEntry[]
): SessionStoreEntry[] {
  const sourceRows = new Map<string, Record<string, unknown>>()
  for (const entry of source) {
    const row = claudeRecord(entry)
    if (typeof row?.uuid === 'string') {
      sourceRows.set(row.uuid, row)
    }
  }
  return copied.map((entry) => {
    const row = claudeRecord(entry)
    const copiedFrom = anchorOf(row?.forkedFrom, 'messageUuid')
    if (!row || !copiedFrom || storedOrigins(row)) {
      return entry
    }
    const before = anchorOf(sourceRows.get(copiedFrom.uuid)?.forkedFrom, 'messageUuid')
    return { ...entry, orcaOrigin: [...(before ? [before] : []), copiedFrom] }
  })
}

/** The uuid a row named by an earlier session has in this transcript, if it was copied here. */
export async function findClaudeCopiedEntry(
  transcriptPath: string,
  anchor: ClaudeEntryAnchor
): Promise<string | undefined> {
  for await (const { line } of splitTranscriptStreamLines(createReadStream(transcriptPath))) {
    if (!line.includes(anchor.uuid)) {
      continue
    }
    let row: Record<string, unknown> | null
    try {
      row = claudeRecord(JSON.parse(line))
    } catch {
      continue
    }
    if (
      row &&
      typeof row.uuid === 'string' &&
      row.isSidechain !== true &&
      row.parent_tool_use_id == null &&
      claudeEntryIsAnchor(row, anchor)
    ) {
      return row.uuid
    }
  }
  return undefined
}

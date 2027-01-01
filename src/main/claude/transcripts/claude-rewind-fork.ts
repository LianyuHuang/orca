import { createReadStream } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { requireLegacyAgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  agentSessionProviderHandleChainHead,
  type AgentSessionProviderHandle
} from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { AgentSessionRewindFork } from '#shared/agent-session/lifecycle/rewind/agent-session-rewind'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { StructuredAgentSessionAdapter } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { resolveSessionFilePath } from '../../native-chat/session-file-resolver'
import { splitTranscriptStreamLines } from '../../native-chat/transcript-streaming/transcript-stream-lines'
import { claudeLastLaunchedHome } from '../structured/launch/claude-structured-launch-home'
import { claudeSessionIdForRewind } from '../structured/lifecycle/claude-structured-session-id'
import { materializeClaudeRewindTranscript } from './claude-rewind-transcript'
import type { ClaudeReplyEdit } from './claude-reply-edit-entry'
import { isLocalCommandCaveatRow, LOCAL_COMMAND_CAVEAT_OPEN } from './claude-local-command-caveat'
import { findClaudeCopiedEntry, type ClaudeEntryAnchor } from './claude-fork-lineage'
export { isLocalCommandCaveatRow } from './claude-local-command-caveat'

type TranscriptUserRow = {
  type: 'user'
  uuid: string
  parentUuid?: unknown
  isMeta?: unknown
  message?: unknown
}

function isUserRow(value: unknown): value is TranscriptUserRow {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'user' &&
    'uuid' in value &&
    typeof value.uuid === 'string'
  )
}

/**
 * Rewind cuts at the prompt's parent, skipping a local command's caveat so the next prompt isn't
 * read as that command. Null for the first prompt, undefined if not found.
 */
export async function readClaudePromptParentUuid(input: {
  providerSessionId: string
  promptUuid: string
  claudeConfigDir: string
}): Promise<string | null | undefined> {
  const path = await resolveSessionFilePath('claude', input.providerSessionId, {
    claudeProjectsDir: join(input.claudeConfigDir, 'projects')
  })
  if (!path) {
    return undefined
  }
  // Claude appends a local command's caveat before the command row, so one pass sees it first.
  const caveatParents = new Map<string, string | null>()
  for await (const { line } of splitTranscriptStreamLines(createReadStream(path))) {
    const mayBeCaveat = line.includes(LOCAL_COMMAND_CAVEAT_OPEN)
    if (!mayBeCaveat && !line.includes(input.promptUuid)) {
      continue
    }
    let row: unknown
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (!isUserRow(row)) {
      continue
    }
    const parent = typeof row.parentUuid === 'string' && row.parentUuid ? row.parentUuid : null
    if (row.uuid === input.promptUuid) {
      const caveatParent = parent ? caveatParents.get(parent) : undefined
      return caveatParent === undefined ? parent : caveatParent
    }
    if (mayBeCaveat && isLocalCommandCaveatRow(row)) {
      caveatParents.set(row.uuid, parent)
    }
  }
  return undefined
}

/** Search the prompt's source session so rewinds across earlier forks still find it. */
async function resolveClaudeRewindFork(
  input: {
    orcaSessionId: string
    rewindOperationId: string
    head: AgentSessionProviderHandle
    claudeConfigDirs: readonly string[]
    destinationConfigDir?: string
  } & ({ prompt: ClaudeEntryAnchor } | { editedReply: ClaudeReplyEdit })
): Promise<AgentSessionRewindFork | null> {
  const source = 'prompt' in input ? await promptCopySource(input) : await headCopySource(input)
  if (!source) {
    return null
  }
  return materializeClaudeRewindTranscript(
    source.path,
    {
      sessionId: claudeSessionIdForRewind(input.orcaSessionId, input.rewindOperationId),
      sourceSessionId: source.sessionId,
      ...(source.throughEntryId ? { throughEntryId: source.throughEntryId } : {}),
      replacesSessionId: input.head.nativeId
    },
    input.destinationConfigDir
      ? join(input.destinationConfigDir, 'projects', basename(dirname(source.path)))
      : undefined,
    'editedReply' in input ? input.editedReply : undefined
  )
}

type ClaudeCopySource = { path: string; sessionId: string; throughEntryId?: string }

async function promptCopySource(input: {
  head: AgentSessionProviderHandle
  prompt: ClaudeEntryAnchor
  claudeConfigDirs: readonly string[]
}): Promise<ClaudeCopySource | null> {
  const prompt =
    (await claudeAnchorInHead(input.head.nativeId, input.prompt, input.claudeConfigDirs)) ??
    input.prompt
  for (const claudeConfigDir of new Set(input.claudeConfigDirs)) {
    const parent = await readClaudePromptParentUuid({
      providerSessionId: prompt.sessionId,
      promptUuid: prompt.uuid,
      claudeConfigDir
    })
    if (parent !== undefined) {
      const path = await resolveSessionFilePath('claude', prompt.sessionId, {
        claudeProjectsDir: join(claudeConfigDir, 'projects'),
        strictErrors: true
      })
      return path
        ? { path, sessionId: prompt.sessionId, ...(parent ? { throughEntryId: parent } : {}) }
        : null
    }
  }
  return null
}

/** An edit copies the chat's current session whole; the reply takes the new text in the copy. */
async function headCopySource(input: {
  head: AgentSessionProviderHandle
  claudeConfigDirs: readonly string[]
}): Promise<ClaudeCopySource | null> {
  for (const claudeConfigDir of new Set(input.claudeConfigDirs)) {
    const path = await resolveSessionFilePath('claude', input.head.nativeId, {
      claudeProjectsDir: join(claudeConfigDir, 'projects')
    })
    if (path) {
      return { path, sessionId: input.head.nativeId }
    }
  }
  return null
}

/**
 * An edited reply lives only in the copy its edit made. The chat's current session holds every
 * edit so far, so cut there when it has the prompt, not in the session the prompt was first read from.
 */
async function claudeAnchorInHead(
  headSessionId: string,
  anchor: ClaudeEntryAnchor,
  claudeConfigDirs: readonly string[]
): Promise<ClaudeEntryAnchor | null> {
  if (anchor.sessionId === headSessionId) {
    return null
  }
  for (const claudeConfigDir of new Set(claudeConfigDirs)) {
    const headPath = await resolveSessionFilePath('claude', headSessionId, {
      claudeProjectsDir: join(claudeConfigDir, 'projects')
    })
    if (headPath) {
      const uuid = await findClaudeCopiedEntry(headPath, anchor)
      return uuid ? { sessionId: headSessionId, uuid } : null
    }
  }
  return null
}

/** Search all known account homes because the chat's account may have changed. */
export const claudeForkForRewind: NonNullable<
  StructuredAgentSessionAdapter['forkForRewind']
> = async (input) => {
  const { record, rewindOperationId } = input
  const head = agentSessionProviderHandleChainHead(record.providerHandleChain)?.handle
  if (!head) {
    return { ok: false, reason: 'invalid-target' }
  }
  const router = getClaudeProfileRouter()
  const recordHome = requireLegacyAgentSessionAccountHome(record.accountHome).path
  // The fork goes where the chat continues, which the launch check also searches.
  const chatHome = claudeLastLaunchedHome(record) ?? recordHome
  const claudeConfigDirs = [
    chatHome,
    recordHome,
    ...(router ? [...router.accountHomes(), router.systemDefaultHome()] : [])
  ]
  const fork = await resolveClaudeRewindFork({
    orcaSessionId: record.sessionId,
    rewindOperationId,
    head,
    destinationConfigDir: chatHome,
    claudeConfigDirs,
    ...('beforeMessage' in input
      ? { prompt: input.beforeMessage }
      : { editedReply: input.editedMessage })
  })
  return fork ? { ok: true, fork } : { ok: false, reason: 'invalid-target' }
}

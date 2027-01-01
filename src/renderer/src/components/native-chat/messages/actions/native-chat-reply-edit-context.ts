import { createContext, useContext } from 'react'

/** Editing an agent reply's words; absent where the chat cannot rewrite its agent's history. */
export type NativeChatReplyEditSurface = {
  eligibleItemIds: ReadonlySet<string>
  disabledReason: string | null
  openItemId: string | null
  savingItemId: string | null
  open: (itemId: string) => void
  close: () => void
  save: (itemId: string, text: string) => Promise<void>
}

export const NativeChatReplyEditContext = createContext<NativeChatReplyEditSurface | undefined>(
  undefined
)

/** The edit offered on one reply row, and the same surface again while that row's editor is open. */
export function useNativeChatReplyEdit(itemId: string, offered: boolean) {
  const surface = useContext(NativeChatReplyEditContext)
  const edit = offered && surface?.eligibleItemIds.has(itemId) ? surface : undefined
  return { edit, editor: edit?.openItemId === itemId ? edit : undefined }
}

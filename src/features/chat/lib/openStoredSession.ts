import {
  acpSessionToChatSession,
  mergeAcpSessionInfo,
} from "@/features/chat/lib/acpSessionMapping";
import {
  type ChatSession,
  useChatSessionStore,
} from "@/features/chat/stores/chatSessionStore";
import { acpGetSessionInfo } from "@/shared/api/acp";

/**
 * Get a chat by its id, wherever it is in the list. Startup only knows the
 * newest page of chats, so an older one that somebody kept the id of is not in
 * the store until this has asked goose for it.
 *
 * It brings back what the chat is, not what was said in it: to show it, go on
 * with `activateSession` and `loadSessionMessagesAndPrepare`. Rejects with
 * goose's own error, which has the code -32002 when the chat is gone.
 *
 * With `updateStore: false` it only looks, and the lists stay as they are.
 */
export async function openStoredSession(
  sessionId: string,
  { updateStore = true }: { updateStore?: boolean } = {},
): Promise<ChatSession> {
  const session = await acpGetSessionInfo(sessionId);
  // Reconcile local UI intent without making a targeted read sidebar discovery.
  const merged = mergeAcpSessionInfo(useChatSessionStore.getState(), session);
  if (updateStore) {
    useChatSessionStore.setState(merged);
  }
  return (
    merged.sessions.find((candidate) => candidate.id === sessionId) ??
    acpSessionToChatSession(session)
  );
}

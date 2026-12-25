import { usePendingSessionWorkspaceActivationDrain } from "@/features/berdctl/bridge/usePendingSessionWorkspaceActivationDrain";
import { useSessionWindowTracking } from "@/features/chat/hooks/useSessionWindowTracking";
import { useWorkspaceAttachmentSync } from "@/features/chat/hooks/useWorkspaceAttachmentSync";

/**
 * What a place needs that shows chats without Berd's own shell around them:
 * to know which chats are open in a window of their own, to hear when another
 * window changes a chat's folders, and to carry out folder changes that wait
 * for a chat to be idle. Mount it once, for as long as chats can be shown.
 *
 * With a session id it is the host of that one chat, in the window that is
 * made for it. Without one it is the host of all chats, and keeps its hands off
 * those that have such a window.
 *
 * Berd's shell does not use it: there the berdctl bridge does two of the three.
 */
export function useSessionHost(sessionId?: string): void {
  useSessionWindowTracking();
  useWorkspaceAttachmentSync();
  usePendingSessionWorkspaceActivationDrain({
    allowWindowed: sessionId !== undefined,
    sessionId,
  });
}

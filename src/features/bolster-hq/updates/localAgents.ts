import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { listSessionWindows } from "@/features/chat/lib/sessionWindowCommands";
import { useChatStore } from "@/features/chat/stores/chatStore";

/** Whether a restart of the app may stop agents that work on this computer, in Berd's own
    chats. A chat in a window of its own counts always, because only that window knows
    whether its agent is working. HQ's agents work on the server and go on. */
export async function mayStopAgents() {
  const chats = Object.values(useChatStore.getState().sessionStateById);
  if (chats.some((chat) => isSessionRunning(chat.chatState))) return true;
  return (await listSessionWindows().catch(() => [])).length > 0;
}

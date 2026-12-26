import { useLocalChangesSummary } from "../store/localChangesSummary";
import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { listSessionWindows } from "@/features/chat/lib/sessionWindowCommands";
import { useChatStore } from "@/features/chat/stores/chatStore";

/** Explains which agents on this computer would be cut off by a restart, or null when none
    are working. It used to speak only of "Berd's own chats"; now it names the product
    changes that are actively working here first. */
export async function whatStopsOnRestart(): Promise<string | null> {
  const workingChanges = useLocalChangesSummary
    .getState()
    .items.filter((item) => item.isWorking);
  if (workingChanges.length > 0) {
    const names = workingChanges.map((c) => `“${c.title}”`).join(", ");
    return `Working now: ${names}. You can go on after Bolster HQ restarts.`;
  }
  const chats = Object.values(useChatStore.getState().sessionStateById);
  if (chats.some((chat) => isSessionRunning(chat.chatState))) {
    return "An agent conversation on this computer is still working.";
  }
  if ((await listSessionWindows().catch(() => [])).length > 0) {
    return "Separate chat windows are open and may still be working.";
  }
  return null;
}

export async function mayStopAgents(): Promise<boolean> {
  return Boolean(await whatStopsOnRestart());
}

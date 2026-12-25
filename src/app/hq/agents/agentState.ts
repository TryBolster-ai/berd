import { isSessionRunning } from "@/features/chat/lib/sessionActivity";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";

/** What an agent is doing: at it, waiting for an answer of the person, or done for now. */
export type AgentState = "working" | "waiting" | "idle";

type Chats = Pick<ReturnType<typeof useChatStore.getState>, "sessionStateById">;
type Questions = Pick<
  ReturnType<typeof usePermissionQuestionStore.getState>,
  "questionsBySessionId"
>;

/** null while nothing happened in that conversation since HQ was opened. */
export function agentStateOf(
  sessionId: string,
  { sessionStateById }: Chats = useChatStore.getState(),
  { questionsBySessionId }: Questions = usePermissionQuestionStore.getState(),
): AgentState | null {
  if (questionsBySessionId[sessionId]?.length) return "waiting";
  const chat = sessionStateById[sessionId];
  if (!chat) return null;
  return isSessionRunning(chat.chatState) ? "working" : "idle";
}

export function useAgentState(sessionId: string): AgentState {
  const waits = usePermissionQuestionStore((questions) =>
    Boolean(questions.questionsBySessionId[sessionId]?.length),
  );
  const works = useChatStore(
    (chats) => agentStateOf(sessionId, chats, NO_QUESTIONS) === "working",
  );
  return waits ? "waiting" : works ? "working" : "idle";
}
const NO_QUESTIONS: Questions = { questionsBySessionId: {} };

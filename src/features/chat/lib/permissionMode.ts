import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import {
  asksPerson,
  getChosenPermissionMode,
  keepChosenPermissionMode,
  usePermissionModeStore,
} from "@/features/chat/stores/permissionModeStore";
import {
  applyPermissionMode,
  PermissionModeError,
  permissionModeUnavailable,
} from "./applyPermissionMode";
import {
  permissionModeGiven,
  permissionModesFor,
  type PermissionMode,
} from "./harnessPermissionModes";

export { permissionModesFor, PermissionModeError, type PermissionMode };

function harnessOf(
  sessionId: string,
  sessions = useChatSessionStore.getState().sessions,
): string {
  return (
    sessions.find((session) => session.id === sessionId)?.executionTarget
      ?.harnessId ?? "goose"
  );
}

/**
 * Set how much a session asks. Works in the middle of a turn, too.
 *
 * The session counts as asking before the agent hears of it: a question that
 * comes at once must find the person and not the old yes to everything. When
 * the agent can not be told, this rejects and the more careful of the two
 * choices stays; it is tried again before the next prompt.
 *
 * Rejects with a {@link PermissionModeError}, whose message is for the person,
 * also when the agent has nothing like this mode. Then nothing was changed.
 * {@link permissionModesFor} says what can be offered.
 */
export async function setPermissionMode(
  sessionId: string,
  mode: PermissionMode,
): Promise<void> {
  const harnessId = harnessOf(sessionId);
  if (!permissionModeGiven(harnessId, mode)) {
    throw permissionModeUnavailable(mode);
  }
  const before = getChosenPermissionMode(sessionId);
  keepChosenPermissionMode(sessionId, mode);
  try {
    await applyPermissionMode(sessionId, harnessId, mode);
  } catch (error) {
    if (!asksPerson(sessionId)) keepChosenPermissionMode(sessionId, before);
    throw error;
  }
}

/**
 * How much the session really asks, which can be less than what was chosen:
 * Codex set to "ask" says "edits" here, because that is all it can do.
 */
export function usePermissionMode(sessionId: string): PermissionMode {
  const mode = usePermissionModeStore(
    (state) => state.chosenBySessionId[sessionId] ?? "auto",
  );
  const harnessId = useChatSessionStore((state) =>
    harnessOf(sessionId, state.sessions),
  );
  // An agent that has nothing like the choice gets no prompt at all, so there
  // the choice itself is still the truth.
  return permissionModeGiven(harnessId, mode) ?? mode;
}

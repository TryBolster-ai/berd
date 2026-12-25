import { create } from "zustand";
import {
  PERMISSION_MODES,
  type PermissionMode,
} from "@/features/chat/lib/harnessPermissionModes";

const STORAGE_KEY = "goose:chat-permission-modes";

function isPermissionMode(value: unknown): value is PermissionMode {
  return PERMISSION_MODES.some((mode) => mode === value);
}

function readChosenModes(): Record<string, PermissionMode> {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "{}",
    );
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(stored).filter(
        (entry): entry is [string, PermissionMode] =>
          isPermissionMode(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

/**
 * How much the person wants to be asked, by session. A session that is not in
 * here never asks, as every chat did before there was a choice.
 *
 * Kept on this computer, because goose remembers its own mode too: a session
 * that goes on asking after a restart while nobody here knows about it would
 * have its questions answered with yes.
 *
 * A choice outlives its session being archived or removed. It costs a few
 * bytes, and a chat that comes back must not come back with more rights.
 */
export const usePermissionModeStore = create<{
  chosenBySessionId: Record<string, PermissionMode>;
}>(() => ({ chosenBySessionId: readChosenModes() }));

// A chat can be open in a window of its own, which has its own copy of this.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) {
    usePermissionModeStore.setState({ chosenBySessionId: readChosenModes() });
  }
});

export function getChosenPermissionMode(
  sessionId: string,
): PermissionMode | undefined {
  return usePermissionModeStore.getState().chosenBySessionId[sessionId];
}

/**
 * `undefined` takes the choice back. Throws when it can not be written down:
 * a choice that is lost with the next restart protects nobody.
 */
export function keepChosenPermissionMode(
  sessionId: string,
  mode: PermissionMode | undefined,
): void {
  const { [sessionId]: _before, ...others } = readChosenModes();
  const chosenBySessionId = mode ? { ...others, [sessionId]: mode } : others;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(chosenBySessionId));
  usePermissionModeStore.setState({ chosenBySessionId });
}

/**
 * A chat asks like the chat it was made from. That holds for a copy, and for a
 * chat that goes on in a new session because its agent could not be switched:
 * the person sees one and the same chat there, and must not lose the questions.
 */
export function inheritPermissionMode(
  fromSessionId: string,
  toSessionId: string,
): void {
  const mode = getChosenPermissionMode(fromSessionId);
  if (mode) keepChosenPermissionMode(toSessionId, mode);
}

/** True when what this session's agent wants to do is the person's to decide. */
export function asksPerson(sessionId: string): boolean {
  return (getChosenPermissionMode(sessionId) ?? "auto") !== "auto";
}

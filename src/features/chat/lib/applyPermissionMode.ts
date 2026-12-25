import { getChosenPermissionMode } from "@/features/chat/stores/permissionModeStore";
import { setSessionMode } from "@/shared/api/acpApi";
import { isAuthRequired } from "@/shared/api/acpErrors";
import { isAgentStartRefused } from "@/shared/api/agentStartGuard";
import { i18n } from "@/shared/i18n";
import { gooseModeFor, type PermissionMode } from "./harnessPermissionModes";

/**
 * The agent does not know how much to ask: it has no such mode, or it could
 * not be told. The message is for the person, and says what they can do.
 */
export class PermissionModeError extends Error {
  override name = "PermissionModeError";
}

export function permissionModeUnavailable(
  mode: PermissionMode,
): PermissionModeError {
  return new PermissionModeError(
    mode === "plan"
      ? i18n.t("chat:permissionMode.cannotOnlyPlan")
      : i18n.t("chat:permissionMode.neverAsks"),
  );
}

/** Tell the agent how much to ask, in the words that work with this one. */
export async function applyPermissionMode(
  sessionId: string,
  harnessId: string,
  mode: PermissionMode,
): Promise<void> {
  const gooseMode = gooseModeFor(harnessId, mode);
  if (!gooseMode) throw permissionModeUnavailable(mode);
  try {
    await setSessionMode(sessionId, gooseMode);
  } catch (error) {
    // These two say themselves what the person can do.
    if (isAuthRequired(error) || isAgentStartRefused(error)) throw error;
    throw new PermissionModeError(i18n.t("chat:permissionMode.notReached"), {
      cause: error,
    });
  }
}

/**
 * Runs before every prompt, because what the person chose has to hold for the
 * agent that is about to work: they may have picked another one since, for
 * which the same choice is another mode of goose, or none. When this throws,
 * the prompt must not be sent. Sessions without a choice are left alone.
 */
export async function applyChosenPermissionMode(
  sessionId: string,
  harnessId: string,
): Promise<void> {
  const mode = getChosenPermissionMode(sessionId);
  if (mode) await applyPermissionMode(sessionId, harnessId, mode);
}

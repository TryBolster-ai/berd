import type { PermissionQuestionDetails } from "./permissionQuestionDetails";

/** The keys of `chat:permissionQuestion.always`. */
export type AlwaysAllowNote = "codexCommand" | "claude" | "goose" | "unknown";

/**
 * For how long "Always allow" holds. goose offers it in the same words for
 * every agent and drops what the agent itself says about it, so this is what
 * is known from the agents' own code, and otherwise that it is not known.
 */
export function alwaysAllowNote(
  harnessId: string,
  kind: PermissionQuestionDetails["kind"],
): AlwaysAllowNote {
  if (harnessId === "codex-acp" && kind === "command") return "codexCommand";
  if (harnessId === "claude-acp") return "claude";
  if (harnessId === "goose") return "goose";
  return "unknown";
}

/**
 * Codex takes a "no" as "stop", so its turn is over and it waits for the
 * person. The others go on and look for another way.
 */
export function denyEndsTurn(harnessId: string): boolean {
  return harnessId === "codex-acp";
}

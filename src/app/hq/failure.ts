import { HqServerError } from "@/features/bolster-hq/platform/bridge";
import { agentName } from "@/features/bolster-hq/products/code/agents";
import { PermissionModeError } from "@/features/chat/lib/permissionMode";
import { formatAcpErrorMessage, isAuthRequired } from "@/shared/api/acpErrors";
import type { FileLike } from "@/shared/api/git";

/** What went wrong, for the person: what did not work, why, and whether signing in to the
    agent is the way on. */
export interface Failure {
  title: string;
  detail: string;
  needsSignIn: boolean;
  /** What has to be looked at before it goes on, when that is what it waits for. */
  runs?: FileLike[];
}

/** No agent starts in a folder with files that run commands by themselves, until the person
    looked at them. See runsByItself.ts. */
export class RunsByItself extends Error {
  constructor(readonly files: FileLike[]) {
    super(
      "They came with this change, or something on this computer wrote them. Look at them before the agent starts",
    );
  }
}

/* What the server answers when a computer speaks for a change that is no longer its own. */
const GONE_ON: Record<string, "lost" | "done"> = {
  // Somebody else has it now, or nobody.
  taken_over: "lost",
  dropped: "lost",
  stopped: "lost",
  // It went on its way.
  sent: "done",
  merged: "done",
};

/** What became of a change that the server no longer takes anything for from this computer,
    or null when it failed for another reason and the change is still here. */
export const goneOn = (error: unknown) =>
  (error instanceof HqServerError && GONE_ON[error.code ?? ""]) || null;

/** The server, Git and the agents each fail in their own way: with an error, with a plain
    text, or with an object. All of them come with words that say more than "it failed". */
export const wordsOf = (error: unknown) =>
  formatAcpErrorMessage(error, "Something went wrong");

/** @param title what did not work, in a few words */
export function failureOf(
  error: unknown,
  title: string,
  harness: string,
): Failure {
  if (isAuthRequired(error))
    return {
      title: `Nobody is signed in to ${agentName(harness)} on this computer`,
      detail: "Sign in, then try again. HQ never sees your sign-in.",
      needsSignIn: true,
    };
  if (error instanceof RunsByItself)
    return {
      title: "These files run commands on your computer by themselves",
      detail: error.message,
      needsSignIn: false,
      runs: error.files,
    };
  return {
    title:
      error instanceof PermissionModeError
        ? "Nothing was handed to the agent"
        : title,
    detail: wordsOf(error),
    needsSignIn: false,
  };
}

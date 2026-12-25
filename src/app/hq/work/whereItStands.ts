import type { Change } from "@/features/bolster-hq/products/types";
import type { LocalWork } from "../localWork";

/** How far a change is, seen from the computer it was coded on. */
export type Standing =
  /** It is coded here. */
  | "here"
  /** Somebody else has it, or this person on another computer. */
  | "elsewhere"
  | "stopped"
  /** Sent, and the tests on GitHub run. */
  | "tests"
  /** Sent, and a check found something. */
  | "problems"
  | "ready"
  | "merged"
  | "live"
  | "dropped";

/** Read off what the server says, because the change goes on there once it was sent. Only
    whether this computer still has it is known here. */
export function whereItStands(
  { status, coder, checks }: Change,
  { claim }: LocalWork,
  me: string | null,
): Standing {
  if (status === "merged" || status === "live" || status === "dropped")
    return status;
  if (coder?.personId !== me) return "elsewhere";
  switch (status) {
    case "coding":
      return claim ? "here" : "elsewhere";
    case "building":
      return "tests";
    case "ready":
      return checks.some(({ state }) => state === "problem")
        ? "problems"
        : "ready";
    default:
      return "stopped";
  }
}

/** Nothing more happens to it, so its folder is only in the way. */
export const isOver = (standing: Standing) =>
  ["merged", "live", "dropped"].includes(standing);

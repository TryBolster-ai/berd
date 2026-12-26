import type { AgentState } from "../agents/agentState";
import type { LocalWork } from "../localWork";
import type { useParcels } from "../sendWork";
import type { Preparing } from "../startWork";
import { isOver, type Standing } from "./whereItStands";

/* What the person themselves reads about their work, in the list and in the header. Others
   read less, see agents/whatPeopleRead.ts. */

const WORKING_WORDS: Record<AgentState, string> = {
  working: "Working",
  waiting: "Waits for your answer",
  idle: "Your turn",
};

const STANDING_WORDS: Record<Standing, string> = {
  here: WORKING_WORDS.idle,
  elsewhere: "Goes on somewhere else",
  stopped: "Stopped",
  tests: "Tests are running",
  problems: "The checks found something",
  ready: "Ready to merge",
  merged: "Merged",
  live: "Released",
  dropped: "Dropped",
};

/** How it goes with a change on this computer, in a few words. The list and the page of the
    change both take it from here: each used to work it out by itself, and the list said
    "Your turn" of a change that no agent had ever got.

    What is still missing before an agent has it comes first, then what is happening at the
    moment, and only then how far it is. An agent that puts right why something was not sent
    is working, whatever became of the sending. Once a change is over, nothing that was
    missing or went wrong before matters any more. */
export function statusWords({
  work,
  preparing,
  parcel,
  agent,
  standing,
  unread,
}: {
  work: LocalWork;
  preparing?: Preparing;
  parcel?: ReturnType<typeof useParcels.getState>[string];
  agent: AgentState;
  /** null when HQ does not show the change any more. */
  standing: Standing | null;
  /** Finished while the person was looking elsewhere, and not opened since. */
  unread?: boolean;
}): string {
  if (standing && isOver(standing) && agent === "idle")
    return STANDING_WORDS[standing];
  if (preparing?.failure?.runs) return "Look at its files first";
  if (preparing) return preparing.failure?.title ?? "Getting it ready";
  if (work.unsent !== undefined) return "Not started";
  if (parcel?.step) return "Sending";
  if (agent !== "idle") return WORKING_WORDS[agent];
  if (parcel?.failure && !parcel.isLost) return "It was not sent";
  if (work.wasAtIt && (standing === "here" || standing === null))
    return "It was cut off";
  if (unread && standing === "here") return "Finished";
  return standing
    ? STANDING_WORDS[standing]
    : "HQ does not show this change any more";
}

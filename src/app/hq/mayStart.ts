import { create } from "zustand";
import {
  type AgentStart,
  AgentStartRefusedError,
} from "@/shared/api/agentStartGuard";
import type { FileLike } from "@/shared/api/git";
import { wordsOf } from "./failure";
import { type LocalWork, workAt } from "./localWork";
import { agreeTo, unseenIn } from "./runsByItself";

/* What the desk says when the chat is about to start an agent (agentStartGuard.ts). The
   desk looks itself before it starts one, and shows the files on the page of the change.
   But a person can pick another agent inside the conversation, open it in a window of
   classic Berd, or begin another chat in the same folder. All of those used to start the
   agent without anybody looking. */

/** The files a start waits for, or was refused for. */
export interface Question {
  files: FileLike[];
  /** On the screen. Otherwise the person said "Not now" and the agent waits. */
  isOpen: boolean;
  /** Whether the person said yes to exactly these, or need not say anything any more. Who
      waited for it looks again before it starts. */
  answer: Promise<boolean>;
  give: (agreed: boolean) => Promise<void>;
  /** Nothing in the folder is unseen any more: the person agreed somewhere else, such as on
      the page of the change, or the files are gone. */
  settle: () => void;
}

/** By the id of the change. Gone once the person agreed. */
export const useQuestions = create<Record<string, Question>>(() => ({}));

/** Whether HQ is on the screen of this window, which is where the question can be seen. */
let canAsk = false;

/** From here on a start waits for the person's answer.
    @returns what ends it. Whatever is not answered by then counts as "Not now". */
export function askHere(): () => void {
  canAsk = true;
  return () => {
    canAsk = false;
    for (const question of Object.values(useQuestions.getState()))
      void question.give(false);
  };
}

/** Asks about the files, or again after "Not now". */
export function ask(changeId: string, files: FileLike[]): Promise<boolean> {
  let answered = (_yes: boolean) => {};
  const answer = new Promise<boolean>((resolve) => {
    answered = resolve;
  });
  const settle = () => {
    useQuestions.setState(({ [changeId]: _done, ...others }) => others, true);
    answered(true);
  };
  const give = async (yes: boolean) => {
    if (yes) {
      await agreeTo(changeId, files);
      return settle();
    }
    show(false);
    answered(false);
  };
  const show = (isOpen: boolean) =>
    useQuestions.setState({
      [changeId]: { files, isOpen, answer, give, settle },
    });
  show(true);
  return answer;
}

/** The same question is asked once. A message in the queue is tried several times by
    itself, and "Not now" would come back to the person each time. */
function saysYes(changeId: string, files: FileLike[]): Promise<boolean> {
  const before = useQuestions.getState()[changeId];
  if (before && (before.isOpen || isSame(before.files, files)))
    return before.answer;
  return canAsk ? ask(changeId, files) : Promise.resolve(false);
}

const isSame = (a: FileLike[], b: FileLike[]) =>
  JSON.stringify(a.map(nameOf)) === JSON.stringify(b.map(nameOf));
const nameOf = ({ path, id }: FileLike) => [path, id];

/** Lets an agent start in the folder of a change once the person looked at the files there
    that run commands by themselves, and refuses when they did not. It waits for them as long
    as they need. Where HQ is not on the screen they cannot be shown, so it refuses at once
    and says where they are. */
export async function mayStart(start: AgentStart): Promise<void> {
  for (;;) {
    // Each time as it is now: the answer is kept there, and other files can have come.
    const work = await workAt(start);
    if (!work) return;
    const files = await look(work);
    if (!files.length) {
      // Another start can be waiting for the answer. The question used to be only taken off
      // the screen, and that one waited for ever.
      useQuestions.getState()[work.changeId]?.settle();
      return;
    }
    if (!(await saysYes(work.changeId, files)))
      throw new AgentStartRefusedError(
        "The agent was not started. Files in its folder run commands on your computer by themselves. Look at them first, at this change in HQ",
      );
  }
}

/** When Git cannot say what is in the folder no agent starts, because then nobody knows. */
const look = (work: LocalWork) =>
  unseenIn(work).catch((error) => {
    throw new AgentStartRefusedError(
      `The agent was not started, because nobody knows what is in its folder: ${wordsOf(error)}`,
    );
  });

import { useEffect, useState } from "react";
import { create } from "zustand";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { useChatStore } from "@/features/chat/stores/chatStore";
import { type Failure, failureOf } from "./failure";
import { changeWork, type LocalWork, useLocalWork, workOn } from "./localWork";
import { useQuestions } from "./mayStart";
import { agreeTo } from "./runsByItself";
import { mayBeOpened, usePreparing } from "./startWork";

/** What came of the look at a folder since the page of its change was opened. Missing while
    Git looks, and once the page is closed: the next time it is looked at again. */
const useLooks = create<Record<string, "seen" | Failure>>(() => ({}));

const keep = (changeId: string, look: "seen" | Failure) =>
  useLooks.setState({ [changeId]: look });
const forget = (changeId: string) =>
  useLooks.setState(({ [changeId]: _gone, ...others }) => others, true);

/**
 * Whether the person has seen the files in the folder of a change that run commands by
 * themselves. For everything on the page that runs something from the folder: a word to the
 * agent, trying it out (`.bolster/try.json`), and sending it (the project's own Git hooks).
 * One yes of the person opens all of them. It is false as long as nobody knows.
 *
 * Only the agent used to wait. The two buttons beside it ran the very files that the page
 * was still asking about.
 *
 * What an agent writes after that is seen before the next one starts, and not before it is
 * sent: the hooks of a project run its tests, so they run what the agent wrote in any case.
 */
export function useIsLookedAt(changeId: string): boolean {
  const sessionId = useLocalWork((s) => s.work[changeId]?.sessionId ?? "");
  // Its agent runs already (see `mayBeOpened`).
  const talked = useChatStore((s) =>
    hasConversationMessages(s.messagesBySession[sessionId]),
  );
  const isSeen = useLooks((s) => s[changeId] === "seen");
  // Each of these shows the files in its own place, and waits for the answer.
  const isAsked = useQuestions((s) => changeId in s);
  const isStopped = usePreparing((s) => Boolean(s[changeId]?.failure?.runs));
  return (talked || isSeen) && !isAsked && !isStopped;
}

export interface Look {
  isDone: boolean;
  /** Files to look at (`runs`), or why nobody knows what is in the folder. */
  failure?: Failure;
  /** The person looked, or wants it tried again. */
  again: () => Promise<void>;
}

/** Looks at the folder of a change when its page is opened.
    @param isHeld an agent is being called for the next thing. That looks at the folder
      itself (`startWork`), and shows what it stopped for */
export function useLook(
  changeId: string,
  { folder, harness }: LocalWork,
  baseBranch: string,
  isHeld: boolean,
): Look {
  const look = useLooks((s) => s[changeId]);
  const [tries, setTries] = useState(0);
  // The person can look at the same files somewhere else, such as in the question of an
  // agent that was picked meanwhile. This page went on asking for them then.
  const agreed = useLocalWork((s) => s.work[changeId]?.agreedTo?.length);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another yes looks again
  useEffect(() => {
    const now = useLooks.getState()[changeId];
    if (now !== "seen" && now?.runs) setTries((n) => n + 1);
  }, [changeId, agreed]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another press looks again, and the agent is only named
  useEffect(() => {
    if (isHeld) return;
    let left = false;
    const say = (look: "seen" | Failure) => {
      if (!left) keep(changeId, look);
    };
    // Kept, because every later start is looked at too, and not from this page.
    changeWork(changeId, { baseBranch });
    const work = workOn(changeId);
    if (work)
      mayBeOpened(work).then(
        () => say("seen"),
        (why) => say(failureOf(why, "The conversation did not open", harness)),
      );
    return () => {
      left = true;
      forget(changeId);
    };
  }, [changeId, folder, baseBranch, isHeld, tries]);
  const failure = look === "seen" ? undefined : look;
  return {
    isDone: look === "seen",
    failure,
    again: async () => {
      if (failure?.runs) await agreeTo(changeId, failure.runs);
      setTries((n) => n + 1);
    },
  };
}

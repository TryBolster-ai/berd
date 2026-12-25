import { useEffect, useState } from "react";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { activateSession } from "@/features/chat/lib/sessionActivation";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import type { ChatInputControls } from "@/features/chat/types";
import { ChatView } from "@/features/chat/ui/ChatView";
import { startEngine, useEngine } from "../agents/useEngine";
import { type Failure, failureOf } from "../failure";
import { changeWork, type LocalWork, workOn } from "../localWork";
import { agreeTo } from "../runsByItself";
import { mayBeOpened, reopen } from "../startWork";
import { FailureWords } from "./FailureWords";

/** What the desk decides itself, or what needs settings that only classic Berd has. */
const CONTROLS: ChatInputControls = {
  personaPicker: false,
  projectPicker: false,
  voice: false,
};

/** The conversation with the agent: the whole chat of classic Berd, with what the agent
    does, its questions and the person's next words. Looking at something else only takes it
    off the screen.

    The chat does not show before the conversation may be opened. A word written into it calls
    the agent, and that has to wait for the files that run commands by themselves.

    Once the change is merged or dropped it can only be read. People used to write their next
    wish into it, and the agent then worked on something that nobody could ever send. */
export function Conversation({
  changeId,
  work,
  baseBranch,
  isOver,
  isHeld,
  occupied,
  onGone,
}: {
  changeId: string;
  work: LocalWork;
  baseBranch: string;
  /** Merged, released or dropped. */
  isOver: boolean;
  /** Its agent is being called, or waits until the person looked at files. Both show above
      the conversation, which can only be read meanwhile. */
  isHeld: boolean;
  /** How much of the window's width stands beside it. */
  occupied: number;
  /** Goes on without what was said, which is no longer on this computer. */
  onGone: () => void;
}) {
  const { sessionId } = work;
  const { state, failure, again } = useOpened(
    changeId,
    work,
    baseBranch,
    isHeld,
  );
  const known = useChatSessionStore(
    (s) => s.sessions.find(({ id }) => id === sessionId) ?? null,
  );
  // One that somebody talked in since HQ was opened is on the page at once.
  const talked = useChatStore((s) =>
    hasConversationMessages(s.messagesBySession[sessionId]),
  );
  const session =
    talked || state === "opening" || state === "open" ? known : null;
  const sidebar = useBolsterHqStore((s) =>
    s.sidebarCollapsed ? 0 : s.sidebarWidth,
  );
  useOnScreen(changeId, session ? sessionId : null);

  if (session)
    return (
      <ChatView
        key={sessionId}
        sessionId={sessionId}
        activeSession={session}
        composerControls={CONTROLS}
        readOnlyStatus={
          isOver
            ? "This change is finished. Start a new one for what comes next"
            : isHeld
              ? "The agent is not ready yet"
              : undefined
        }
        leftViewportOcclusionPx={sidebar + occupied}
      />
    );
  return (
    <div className="h-full overflow-y-auto b-scroll p-8 space-y-3">
      {(state === "looking" || state === "opening") && !known && (
        <BusyLine>Opening the conversation</BusyLine>
      )}
      {failure && (
        <div role="alert" className="space-y-3">
          <FailureWords failure={failure} />
          <Button kind="main" onClick={() => void again()}>
            {failure.runs ? "I looked, go on" : "Try again"}
          </Button>
        </div>
      )}
      {state === "gone" && (
        <>
          <p className="text-sm">
            What was said about this is no longer on this computer.
            {!isOver && " The files are, and the agent can go on from them."}
          </p>
          {!isOver && (
            <Button kind="main" onClick={onGone}>
              Go on in a new conversation
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Brings a conversation back after HQ was closed. Not while its agent is called for the
    next thing: that opens it too, once it looked at the files itself. */
function useOpened(
  changeId: string,
  { sessionId, harness }: LocalWork,
  baseBranch: string,
  isHeld: boolean,
) {
  const engine = useEngine();
  const [state, setState] = useState<
    "looking" | "opening" | "open" | "gone" | "failed"
  >("looking");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [tries, setTries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another press tries again, and the agent is only named
  useEffect(() => {
    if (isHeld || engine.state === "starting") return;
    let left = false;
    const failed = (why: unknown) => {
      if (left) return;
      setFailure(failureOf(why, "The conversation did not open", harness));
      setState("failed");
    };
    if (engine.state === "failed") {
      failed(engine.why);
      return;
    }
    const open = async (work: LocalWork) => {
      setFailure(null);
      setState("looking");
      await mayBeOpened(work, baseBranch);
      if (left) return;
      setState("opening");
      const there = await reopen(work);
      if (!left) setState(there ? "open" : "gone");
    };
    const work = workOn(changeId);
    if (work) open(work).catch(failed);
    return () => {
      left = true;
    };
  }, [changeId, sessionId, baseBranch, isHeld, engine.state, tries]);
  return {
    state,
    failure,
    again: async () => {
      if (engine.state === "failed") return startEngine();
      if (failure?.runs) await agreeTo(changeId, failure.runs);
      setTries((n) => n + 1);
    },
  };
}

/** Tells the chat which conversation is on screen, so that it counts as read and nobody is
    called to one they are looking at. Its own column on the right stays shut meanwhile:
    it switches branches and folders, which the desk does.

    The person can pick another agent inside the chat, and one that never got going is given
    a new conversation there. Both are kept, or the next visit would open the old one. */
function useOnScreen(changeId: string, sessionId: string | null) {
  useEffect(() => {
    if (!sessionId) return;
    const { isRightRailOpen } = useChatSessionStore.getState();
    useChatSessionStore.setState({ isRightRailOpen: false });
    activateSession(sessionId);
    useChatStore.getState().setActiveSessionViewing(true);
    const stop = useChatSessionStore.subscribe(({ sessions, ...s }) => {
      const work = workOn(changeId);
      const active = sessions.find(({ id }) => id === s.activeSessionId);
      if (!work || !active || active.workingDir !== work.folder) return;
      const harness = active.executionTarget?.harnessId ?? work.harness;
      if (active.id !== work.sessionId || harness !== work.harness)
        changeWork(changeId, { sessionId: active.id, harness });
    });
    return () => {
      stop();
      useChatSessionStore.setState({ isRightRailOpen });
      if (useChatSessionStore.getState().activeSessionId !== sessionId) return;
      useChatSessionStore.getState().setActiveSession(null);
      useChatStore.getState().setActiveSessionViewing(false);
      useChatStore.setState({ activeSessionId: null });
    };
  }, [changeId, sessionId]);
}

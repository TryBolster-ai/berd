import { type ReactNode, useEffect, useState } from "react";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { activateSession } from "@/features/chat/lib/sessionActivation";
import { hasConversationMessages } from "@/features/chat/lib/sessionReplayReplacement";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { useChatStore } from "@/features/chat/stores/chatStore";
import type { ChatInputControls } from "@/features/chat/types";
import { ChatView } from "@/features/chat/ui/ChatView";
import type { ChatAttachmentDraft } from "@/shared/types/messages";
import { startEngine, useEngine } from "../agents/useEngine";
import { type Failure, failureOf } from "../failure";
import { changeWork, type LocalWork, workOn } from "../localWork";
import { reopen } from "../startWork";
import type { Look } from "../useLook";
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

    The chat does not show before the folder was looked at. A word written into it calls the
    agent, and that has to wait for the files that run commands by themselves. They show here
    in its place.

    Once the change is merged or dropped its own branch can only be read. On a merged change,
    sending in the message box begins a fresh follow-up change automatically so people are
    never stuck on a disabled field. */
export function Conversation({
  changeId,
  work,
  look,
  isOver,
  isHeld,
  occupied,
  toolbarAccessory,
  onToggleTerminal,
  onRunShellCommand,
  onFollowUpSend,
  onGone,
}: {
  changeId: string;
  work: LocalWork;
  look: Look;
  /** Merged, released or dropped. */
  isOver: boolean;
  /** Its agent is being called, or waits until the person looked at files. Both show above
      the conversation, which can only be read meanwhile. */
  isHeld: boolean;
  /** How much of the window's width stands beside it. */
  occupied: number;
  /** Permissions control rendered inside the composer toolbar. */
  toolbarAccessory?: ReactNode;
  /** Toggles the terminal tab in the side panel on ⌘J. */
  onToggleTerminal?: () => void;
  /** Runs a shell command from the transcript in the side panel's terminal. */
  onRunShellCommand?: (command: string) => void;
  /** Starts a fresh follow-up change when the person writes into a merged conversation. */
  onFollowUpSend?: (
    words: string,
    attachments?: ChatAttachmentDraft[],
  ) => boolean | Promise<boolean>;
  /** Goes on without what was said, which is no longer on this computer. */
  onGone: () => void;
}) {
  const { sessionId } = work;
  const { state, failure, again } = useOpened(changeId, work, look);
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
        composerToolbarAccessory={toolbarAccessory}
        hideBuiltInTerminal
        onExternalTerminalToggle={onToggleTerminal}
        onExternalRunShellCommand={onRunShellCommand}
        onFollowUpSend={
          isOver && onFollowUpSend
            ? (words, _personaId, attachments) =>
                onFollowUpSend(words, attachments)
            : undefined
        }
        readOnlyStatus={
          isOver
            ? onFollowUpSend
              ? "This change is finished — send a message below or click Continue to keep going"
              : "This change is finished. Start a new one for what comes next"
            : isHeld
              ? "The agent is not ready yet"
              : undefined
        }
        leftViewportOcclusionPx={sidebar + occupied}
      />
    );
  return (
    <div className="h-full overflow-y-auto b-scroll p-8 space-y-3">
      {(state === "waiting" || state === "opening") && (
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

/** Brings a conversation back after HQ was closed, once its folder was looked at. */
function useOpened(
  changeId: string,
  { sessionId, harness }: LocalWork,
  look: Look,
) {
  const engine = useEngine();
  const [state, setState] = useState<
    "waiting" | "opening" | "open" | "gone" | "failed"
  >("waiting");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [tries, setTries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another press tries again, and the agent is only named
  useEffect(() => {
    if (!look.isDone || engine.state === "starting") return;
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
      setState("opening");
      const there = await reopen(work);
      if (!left) setState(there ? "open" : "gone");
    };
    const work = workOn(changeId);
    if (work) open(work).catch(failed);
    return () => {
      left = true;
    };
  }, [changeId, sessionId, look.isDone, engine.state, tries]);
  if (look.failure)
    return {
      state: "failed" as const,
      failure: look.failure,
      again: look.again,
    };
  return {
    state,
    failure,
    again: async () => {
      if (engine.state === "failed") return startEngine();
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

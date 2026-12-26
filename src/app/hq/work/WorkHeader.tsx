import { type ReactNode, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { Muted } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Change } from "@/features/bolster-hq/products/types";
import { openChange } from "@/features/bolster-hq/products/work/changes";
import {
  setPermissionMode,
  usePermissionMode,
} from "@/features/chat/lib/permissionMode";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { AsksPick } from "../agents/AsksPick";
import { modeFor } from "../agents/howItWorks";
import { wordsOf } from "../failure";
import { keepHow, type LocalWork } from "../localWork";
import { BackToStart } from "../start/BackToStart";

/** One line above the conversation: what it is, how it goes, and what can be done with it.
    It stays one line, so that nothing below it moves. The narrower it gets, the more of its
    words go, those first that an icon or a place below says too. The buttons stay: "Stop the
    agent" used to be pushed out of the window. */
export function WorkHeader({
  change,
  work,
  status,
  children,
  onTerminal,
  onDrop,
  onCleanUp,
  onError,
}: {
  change: Change;
  work: LocalWork;
  status: string;
  /** The buttons for this moment. */
  children: ReactNode;
  /** Opens or closes the terminal in this change's folder. */
  onTerminal?: () => void;
  /** Missing where it cannot be dropped any more. */
  onDrop?: () => void;
  onCleanUp: () => void;
  onError: (words: string) => void;
}) {
  return (
    <header
      className="@container/work shrink-0 h-12 flex items-center gap-2 pl-4 pr-3"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <BackToStart productId={work.productId} />
      <h2
        className="text-sm font-medium truncate min-w-24"
        style={{ color: "var(--b-pitch)" }}
        title={change.title}
      >
        {change.title}
      </h2>
      {/* Why it did not start can be a whole sentence. It stands below in full. */}
      <Muted className="min-w-0 max-w-1/2 truncate">
        <span title={status}>{status}</span>
      </Muted>
      <div className="ml-auto flex items-center gap-1.5 shrink-0">
        <Asks work={work} onError={onError} />
        {onTerminal && (
          <Button
            kind="quiet"
            icon="terminal"
            title="Terminal (⌘J)"
            onClick={onTerminal}
          >
            <span className="@max-4xl/work:sr-only">Terminal</span>
          </Button>
        )}
        {children}
        <More {...{ change, onDrop, onCleanUp }} />
      </div>
    </header>
  );
}

/** Can be changed at any moment, also while the agent is at it. */
function Asks({
  work: { sessionId, harness },
  onError,
}: {
  work: LocalWork;
  onError: (words: string) => void;
}) {
  const isThere = useChatSessionStore((s) =>
    s.sessions.some(({ id }) => id === sessionId),
  );
  const mode = usePermissionMode(sessionId);
  if (!isThere) return null;
  return (
    <AsksPick
      harness={harness}
      mode={mode}
      onPick={(picked) => {
        onError("");
        setPermissionMode(sessionId, picked).then(
          () => keepHow({ harness, mode: modeFor(harness, picked) }),
          (error) => onError(wordsOf(error)),
        );
      }}
    />
  );
}

function More({
  change,
  onDrop,
  onCleanUp,
}: {
  change: Change;
  onDrop?: () => void;
  onCleanUp: () => void;
}) {
  const { prUrl } = change;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          className="b-icon-btn b-hover-btn"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="ellipsis" className="w-4 h-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => openChange(change)}>
          See the change
        </DropdownMenuItem>
        {prUrl && (
          <DropdownMenuItem onSelect={() => void openExternalUrl(prUrl)}>
            Open in GitHub
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {onDrop && (
          <DropdownMenuItem onSelect={onDrop}>Drop it</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onCleanUp}>
          Take it off this computer
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Ends what the agent does. It can go on afterwards, with everything that was said. It names
    the agent, because the app that runs beside the conversation can be stopped too. */
export function StopButton({ onStop }: { onStop: () => Promise<unknown> }) {
  const [stopping, setStopping] = useState(false);
  return (
    <Button
      kind="main"
      icon="stop"
      title="Stop the agent"
      disabled={stopping}
      onClick={() => {
        setStopping(true);
        void onStop().finally(() => setStopping(false));
      }}
    >
      <span className="@max-3xl/work:sr-only">Stop the agent</span>
    </Button>
  );
}

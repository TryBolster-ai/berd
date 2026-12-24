import { type ReactNode, useState } from "react";
import { PageNeeds } from "../../../apps/AppNeeds";
import { MessageText } from "../../../chat/MessageText";
import { FaIcon, type FaIconName } from "../../../components/FaIcon";
import { keyName } from "../../drive/keyNames";
import { usePageSuggestions } from "../../editors/page/features/together/suggesting/pageSuggestions";
import type { FileChatMessage, HqFile } from "../../types";
import { undoAgent } from "./agentChat";
import { runSteps, useStepsEditor, waitsForSteps } from "./steps";
import { uncoverFile } from "./uncoverFile";
import { WhoAnswers } from "./WhoAnswers";

/** An answer, with what it did to the file and how to take that back. */
export function Reply({
  file,
  message: m,
  agentId,
  onAgain,
}: {
  file: HqFile;
  message: FileChatMessage;
  agentId?: string;
  onAgain?: () => void;
}) {
  if (m.failed || m.stopped)
    return (
      <div className="space-y-1.5">
        <p
          className="flex gap-1.5 text-sm"
          style={{
            color: m.failed ? "var(--b-danger-ink)" : "var(--b-pitch-600)",
          }}
        >
          <FaIcon
            name={m.failed ? "warning" : "stop"}
            className="w-3.5 h-3.5 mt-[3px] shrink-0"
          />
          {m.failed ? m.text : "You stopped this. Nothing was changed."}
        </p>
        {/* Only below the last one that failed, and never above the file: that works
            without an AI account. */}
        {m.failed && onAgain && <PageNeeds page="writing" />}
        {onAgain && (
          <button
            type="button"
            className="b-btn b-btn-secondary"
            onClick={onAgain}
          >
            <FaIcon name="refresh" className="w-3 h-3" />
            Try again
          </button>
        )}
      </div>
    );
  return (
    <div className="space-y-1.5">
      <WhoAnswers agentId={agentId} />
      <MessageText text={m.text} />
      {m.suggestion ? (
        <Suggested file={file} id={m.suggestion} />
      ) : m.canUndo ? (
        <Changed file={file} message={m} />
      ) : m.operations?.length ? (
        <Steps file={file} message={m} />
      ) : null}
    </div>
  );
}

/** One line under an answer: what happened, and what can be done about it. */
function Deed({
  icon,
  text,
  children,
  problem,
}: {
  icon: FaIconName;
  text: ReactNode;
  children?: ReactNode;
  problem?: string | null;
}) {
  return (
    <div className="b-agent-deed">
      <div className="b-agent-deed-line">
        <FaIcon name={icon} className="w-3 h-3 shrink-0" />
        <span className="flex-1 min-w-0">{text}</span>
        {children}
      </div>
      {problem && (
        <p
          role="alert"
          className="pl-5 pb-1"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {problem}
        </p>
      )}
    </div>
  );
}

function Changed({
  file,
  message,
}: {
  file: HqFile;
  message: FileChatMessage;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (message.undone) return <Deed icon="undo" text="Undone" />;
  return (
    <Deed icon="check" text="Changed the file" problem={problem}>
      <button
        type="button"
        className="b-btn b-btn-ghost px-2"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setProblem(null);
          undoAgent(file.id, message.id)
            .catch((err: Error) => setProblem(err.message))
            .finally(() => setBusy(false));
        }}
      >
        Undo
      </button>
    </Deed>
  );
}

/** Suggestions are decided in the page. This says how many are left, and has the
    short way for someone who trusts all of them, or none. */
function Suggested({ file, id }: { file: HqFile; id: string }) {
  const page = usePageSuggestions((s) => s[file.id]);
  // The page is still opening, or an earlier version is on screen.
  if (!page) return <Deed icon="pencil" text="Suggested in the page" />;
  const left = page.changes.filter((c) => c.id === id);
  if (left.length === 0)
    return <Deed icon="check" text="Every suggestion was decided" />;
  return (
    <div className="b-agent-deed">
      <Deed
        icon="pencil"
        text={`${left.length} ${left.length === 1 ? "suggestion" : "suggestions"} in the page`}
      >
        <button
          type="button"
          className="b-btn b-btn-ghost px-2"
          onClick={() => {
            uncoverFile();
            page.show(left[0]);
          }}
        >
          Look
        </button>
      </Deed>
      <span className="b-agent-decide">
        <button
          type="button"
          className="b-btn b-btn-secondary flex-1"
          onClick={() => page.settle(true, { id })}
        >
          Accept all
        </button>
        <button
          type="button"
          className="b-btn b-btn-secondary flex-1"
          onClick={() => page.settle(false, { id })}
        >
          Reject all
        </button>
      </span>
    </div>
  );
}

/** For files that only their open editor can change, see steps.ts. */
function Steps({ file, message }: { file: HqFile; message: FileChatMessage }) {
  const editor = useStepsEditor(file.id);
  if (waitsForSteps(message))
    return (
      <Deed icon="pencil" text="Not in the file yet">
        {editor && (
          <button
            type="button"
            className="b-btn b-btn-ghost px-2"
            onClick={() =>
              void runSteps(file.id, message, editor).catch(() => {})
            }
          >
            Do it now
          </button>
        )}
      </Deed>
    );
  return message.applied ? (
    <Deed icon="check" text={<Results said={message.result} />} />
  ) : (
    <Deed
      icon="warning"
      text={
        message.corrected ? "This did not work at first" : "This did not work"
      }
      problem={message.result || null}
    />
  );
}

const MOST_LINES = 4;

/** What the editor did, one line for each step. It also says what it could not do, as
    with words to highlight that are not in the file. The first few are enough for most
    people, and the others open for someone who wants to check every step. */
function Results({ said = "" }: { said?: string }) {
  const [open, setOpen] = useState(false);
  const lines = said.split("\n").filter((line) => line.trim());
  const rest = lines.length - MOST_LINES;
  return (
    <span className="block py-2 space-y-0.5">
      <span className="block whitespace-pre-line">
        {lines.slice(0, open ? undefined : MOST_LINES).join("\n") ||
          "Changed the file"}
      </span>
      {rest > 0 && (
        <button
          type="button"
          aria-expanded={open}
          className="b-agent-more"
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : `and ${rest} more`}
        </button>
      )}
      <span className="block" style={{ color: "var(--b-pitch-500)" }}>
        {keyName("Mod+Z")} in the file takes it back
      </span>
    </span>
  );
}

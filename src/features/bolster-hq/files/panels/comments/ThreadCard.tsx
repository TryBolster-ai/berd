import { useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { openFileActions } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import { useNames } from "../people";
import { momentOf } from "../when";
import { CommentBox } from "./CommentBox";
import { CommentEntry } from "./CommentEntry";
import { answerKey, useDraft } from "./drafts";
import { isSent, type Thread } from "./threads";
import { commentActions } from "./useComments";

/* A long thread that nobody is reading shows its question and its last answers. */
const ENDS = 1;

/* Where FileScreen shows the panel over the file and not beside it. */
const NARROW = "(max-width: 767px)";

const CONTROLS = "button, a, textarea, [role=menu]";

export interface ThreadHandlers {
  /** Lights it up here and in the file. */
  onOpen: () => void;
  onResolve: () => void;
  /** To the next one, or with -1 to the one before. */
  onStep: (by: number) => void;
  /** It was deleted, so the keyboard needs another place. */
  onGone: () => void;
}

/** A thread. With the keyboard on it: R answers, E settles it, J and K go to the
    next and the one before, Enter shows its place in the file. */
export function ThreadCard({
  file,
  thread,
  active,
  canWrite,
  onOpen,
  onResolve,
  onStep,
  onGone,
}: ThreadHandlers & {
  file: HqFile;
  thread: Thread;
  active: boolean;
  canWrite: boolean;
}) {
  const { nameOf } = useNames();
  const draftKey = answerKey(file.id, thread.id);
  const draft = useDraft(draftKey);
  const [replying, setReplying] = useState(false);
  const { first, replies, quote, resolved } = thread;
  const folded = !active && replies.length > ENDS + 1;
  const shown = folded ? replies.slice(-ENDS) : replies;

  // The server does not know it yet, so there is nothing to answer or settle.
  const canAnswer = canWrite && isSent(first);
  const card = useRef<HTMLElement>(null);
  const endReply = () => {
    setReplying(false);
    card.current?.focus();
  };
  const keys: Record<string, () => void> = {
    r: () => canAnswer && setReplying(true),
    e: () => canAnswer && onResolve(),
    j: () => onStep(1),
    k: () => onStep(-1),
  };

  return (
    <article
      ref={card}
      data-thread={thread.id}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: so that its keys can be used, as in an inbox
      tabIndex={0}
      aria-label={`Comment by ${nameOf(first.authorId)}${resolved ? ", resolved" : ""}`}
      aria-current={active || undefined}
      onClick={(e) => {
        // What is in an open thread has work of its own.
        if (!active || !(e.target as HTMLElement).closest(CONTROLS)) onOpen();
      }}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (/^(TEXTAREA|INPUT)$/.test(target.tagName)) return;
        const self = target === e.currentTarget;
        if (self && e.key === "Enter") return onOpen();
        const act = keys[e.key.toLowerCase()];
        if (!act || !e.currentTarget.contains(target)) return;
        e.preventDefault();
        act();
      }}
      className="p-3 space-y-3 rounded-(--b-radius) outline-none focus-visible:outline-2 focus-visible:outline-(--b-focus) cursor-default scroll-my-3"
      style={{
        border: `1px solid ${active ? "var(--b-focus)" : "var(--b-line-card)"}`,
        background: active ? "var(--b-white)" : undefined,
        boxShadow: active ? "var(--b-shadow-md)" : undefined,
      }}
    >
      {quote && (
        <button
          type="button"
          title="Show it in the file"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
            // The panel lies over the file there.
            if (window.matchMedia(NARROW).matches)
              openFileActions.setPanel(null);
          }}
          className="block w-full pl-2.5 text-left text-xs line-clamp-3 break-words whitespace-pre-line"
          style={{
            borderLeft: "2px solid var(--b-orange)",
            color: "var(--b-pitch-600)",
          }}
        >
          {quote}
        </button>
      )}
      <CommentEntry
        file={file}
        comment={first}
        answers={replies.length}
        canWrite={canWrite}
        onGone={onGone}
      >
        {canAnswer && (
          <button
            type="button"
            title={resolved ? "Open again" : "Resolve (E)"}
            aria-label={resolved ? "Open again" : "Resolve"}
            onClick={(e) => {
              e.stopPropagation();
              onResolve();
            }}
            className="p-1.5 -my-1 rounded-(--b-radius) b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon
              name={resolved ? "undo" : "check"}
              className="w-3.5 h-3.5"
            />
          </button>
        )}
      </CommentEntry>
      {folded && (
        <button
          type="button"
          className="ml-8.5 text-xs font-medium"
          style={{ color: "var(--b-blueprint)" }}
        >
          {replies.length - ENDS} more answers
        </button>
      )}
      {shown.map((c) => (
        <CommentEntry
          key={c.id}
          file={file}
          comment={c}
          answers={0}
          canWrite={canWrite}
          onGone={() => card.current?.focus()}
        />
      ))}
      {resolved && first.resolvedAt && (
        <p className="text-xs" style={{ color: "var(--b-pitch-500)" }}>
          Resolved
          {first.resolvedBy && ` by ${nameOf(first.resolvedBy)}`},{" "}
          {momentOf(first.resolvedAt)}
        </p>
      )}
      {canAnswer &&
        // Also open with an answer that was begun before, or did not arrive.
        (replying || draft ? (
          <CommentBox
            file={file}
            label="Your answer"
            send="Reply"
            draftKey={draftKey}
            focusFor={replying}
            onLeave={endReply}
            onCancel={endReply}
            onSend={(text) => {
              endReply();
              return commentActions.add(file.id, text, { threadId: thread.id });
            }}
          />
        ) : (
          active && (
            <button
              type="button"
              onClick={() => setReplying(true)}
              className="b-input block w-full px-3 py-2 text-left"
              style={{ color: "var(--b-pitch-500)" }}
            >
              Reply
            </button>
          )
        ))}
    </article>
  );
}

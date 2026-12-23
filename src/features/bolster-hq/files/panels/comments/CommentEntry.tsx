import { useRef, useState } from "react";
import { toast } from "sonner";
import { MessageText } from "../../../chat/MessageText";
import { FaIcon } from "../../../components/FaIcon";
import { canDo, type FileComment, type HqFile } from "../../types";
import { DropMenu, type MenuEntry } from "../../ui/Menu";
import { Face, useNames } from "../people";
import { agoOf, exactly, useNow } from "../when";
import { CommentBox } from "./CommentBox";
import { useDraft } from "./drafts";
import { isSent } from "./threads";
import { commentActions } from "./useComments";

/** One comment, with what its author can do with it. */
export function CommentEntry({
  file,
  comment,
  answers,
  canWrite,
  onGone,
  children,
}: {
  file: HqFile;
  comment: FileComment;
  /** How many go with it when it is deleted. */
  answers: number;
  canWrite: boolean;
  /** Called as it is deleted, to move the focus on. */
  onGone: () => void;
  /** Buttons after the menu, which only shows when it is needed. */
  children?: React.ReactNode;
}) {
  const { me, nameOf } = useNames();
  const now = useNow();
  const [doing, setDoing] = useState<"edit" | "delete" | null>(null);
  const draftKey = `edit/${comment.id}`;
  const draft = useDraft(draftKey);
  const root = useRef<HTMLDivElement>(null);
  const endEdit = () => {
    setDoing(null);
    root.current?.closest("article")?.focus();
  };
  const mine = comment.authorId === me;

  const remove = () => {
    setDoing(null);
    onGone();
    commentActions.remove(file.id, comment).then(
      () => {
        // The answers were other people's, and cannot be written again for them.
        if (answers > 0) return;
        const isFirst = comment.id === comment.threadId;
        toast("Comment deleted", {
          action: {
            label: "Undo",
            onClick: () =>
              void commentActions
                .add(file.id, comment.body, {
                  threadId: isFirst ? undefined : comment.threadId,
                  anchor: isFirst ? comment.anchor : undefined,
                })
                .catch((err: Error) => toast.error(err.message)),
          },
        });
      },
      (err: Error) => toast.error(err.message),
    );
  };

  const entries: MenuEntry[] = [
    ...(mine
      ? [
          {
            label: "Edit",
            icon: "pencil" as const,
            onSelect: () => setDoing("edit"),
          },
        ]
      : []),
    {
      label: "Delete",
      icon: "trash",
      danger: true,
      onSelect: () => (answers > 0 ? setDoing("delete") : remove()),
    },
  ];

  return (
    <div ref={root} className="group/comment flex gap-2.5">
      <Face id={comment.authorId} size={24} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 min-h-6">
          <span
            className="text-sm font-medium truncate"
            style={{ color: "var(--b-pitch)" }}
          >
            {nameOf(comment.authorId)}
          </span>
          <time
            dateTime={comment.createdAt}
            title={exactly(comment.createdAt)}
            className="ml-1 mr-auto shrink-0 text-xs"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {agoOf(comment.createdAt, now)}
            {comment.editedAt && " · edited"}
          </time>
          {canWrite && isSent(comment) && (mine || canDo(file, "owner")) && (
            <DropMenu entries={entries}>
              <button
                type="button"
                aria-label="More for this comment"
                className="p-1.5 -my-1 rounded-(--b-radius) b-hover-btn opacity-0 group-hover/comment:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                style={{ color: "var(--b-pitch-600)" }}
              >
                <FaIcon name="ellipsis" className="w-3.5 h-3.5" />
              </button>
            </DropMenu>
          )}
          {children}
        </div>
        {canWrite && (doing === "edit" || draft) ? (
          <CommentBox
            file={file}
            label="Your comment"
            send="Save"
            draftKey={draftKey}
            initial={comment.body}
            focusFor={doing === "edit"}
            onLeave={endEdit}
            onCancel={endEdit}
            onSend={(text) => {
              endEdit();
              return text === comment.body
                ? Promise.resolve()
                : commentActions.edit(file.id, comment, text);
            }}
          />
        ) : (
          <MessageText text={comment.body} />
        )}
        {doing === "delete" && (
          <div
            role="alertdialog"
            aria-label="Delete the thread"
            className="mt-2 text-sm space-y-2"
          >
            <p>
              {answers === 1
                ? "The answer to it goes too."
                : `The ${answers} answers to it go too.`}{" "}
              This cannot be undone.
            </p>
            <div className="flex gap-1.5">
              <button
                type="button"
                className="b-btn b-btn-secondary"
                style={{ color: "var(--b-danger-ink)" }}
                onClick={remove}
              >
                Delete all
              </button>
              <button
                type="button"
                // biome-ignore lint/a11y/noAutofocus: the safe answer to a question that was asked for
                autoFocus
                className="b-btn b-btn-ghost"
                onClick={endEdit}
              >
                Keep
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

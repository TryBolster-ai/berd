import { FaIcon } from "../../../components/FaIcon";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import type { HqFile } from "../../types";
import { CommentBox } from "./CommentBox";
import { keepDraft, useDraft } from "./drafts";
import { anchorFor } from "./threads";
import { commentActions } from "./useComments";

/** Starts a thread: about the text someone selected, or else about the file. */
export function NewComment({ file }: { file: HqFile }) {
  const draft = useDraft(file.id);
  const commentOn = useOpenFile((s) => s.commentOn);
  const asked = useOpenFile((s) => s.askedToComment);
  // What they had begun to write about, when they come back to this file later or
  // it did not arrive.
  const on = commentOn ?? draft?.on ?? null;
  const send = async (text: string, key: string) => {
    openFileActions.dropCommentOn();
    openFileActions.showThread(null);
    const id = await commentActions.add(file.id, text, {
      anchor: on ? anchorFor(on) : undefined,
      key,
    });
    // Unless they went on to another file or thread while it was on its way.
    const { fileId, activeThread } = useOpenFile.getState();
    if (fileId === file.id && !activeThread) openFileActions.showThread(id);
  };
  const aboutAll = () => {
    openFileActions.dropCommentOn();
    if (draft) keepDraft(file.id, { ...draft, on: null, sentAs: undefined });
  };
  return (
    <div
      className="shrink-0 p-3 space-y-2"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      {on && (
        <div className="flex items-start gap-1">
          <blockquote
            className="flex-1 min-w-0 pl-2.5 text-xs line-clamp-3 break-words whitespace-pre-line"
            style={{
              borderLeft: "2px solid var(--b-orange)",
              color: "var(--b-pitch-600)",
            }}
          >
            {on.text}
          </blockquote>
          <button
            type="button"
            title="Comment on the whole file instead"
            aria-label="Comment on the whole file instead"
            onClick={aboutAll}
            className="p-1 rounded-(--b-radius) b-hover-btn"
            style={{ color: "var(--b-pitch-600)" }}
          >
            <FaIcon name="x" className="w-3 h-3" />
          </button>
        </div>
      )}
      <CommentBox
        file={file}
        label={on ? "Comment on this text" : "Comment on the whole file"}
        send="Comment"
        draftKey={file.id}
        on={on}
        focusFor={asked}
        onSend={send}
        onLeave={() => useOpenFile.getState().editor.focus?.()}
      />
    </div>
  );
}

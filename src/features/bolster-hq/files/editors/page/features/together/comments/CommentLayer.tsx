import type { Editor } from "@tiptap/core";
import { useEffect, useMemo } from "react";
import { placeIn } from "../../../../../panels/comments/threads";
import { useComments } from "../../../../../panels/comments/useComments";
import { useOpenFile } from "../../../../../screen/useOpenFile";
import type { OpenPage } from "../../types";
import { CommentMargin } from "./CommentMargin";
import { markComments } from "./commentMarks";
import { useBackToText } from "./useBackToText";

/** Keeps the marks in the text the same as the threads in the panel, and brings one
    back to the text after a comment on it. */
export function CommentLayer({
  editor,
  page,
}: {
  editor: Editor;
  page: OpenPage;
}) {
  const { threads } = useComments(page.id);
  const active = useOpenFile((s) => s.activeThread);
  const writing = useOpenFile((s) => s.commentOn);
  // What is resolved is dealt with, and shows only in the panel.
  const open = useMemo(
    () => (threads ?? []).filter((t) => !t.resolved && t.first.anchor),
    [threads],
  );

  useEffect(() => {
    if (editor.isDestroyed) return;
    markComments(editor, {
      threads: open.map((t) => ({ id: t.id, anchor: placeIn(t.first.anchor) })),
      active,
      writing: writing?.anchor ?? null,
    });
  }, [editor, open, active, writing]);

  useBackToText(editor, open, writing);

  return <CommentMargin editor={editor} threads={open} active={active} />;
}

import type { Editor } from "@tiptap/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/cn";
import type { Thread } from "../../../../../panels/comments/threads";
import { Faces, listOf, useNames } from "../../../../../panels/people";
import { commentedIn, openThread } from "./commentMarks";
import { inRows, type Row } from "./rows";

/** Beside the text on a wide screen: who said something about this line, and how many
    comments there are. On a phone the marks in the text have to be enough. */
export function CommentMargin({
  editor,
  threads,
  active,
}: {
  editor: Editor;
  threads: Thread[];
  active: string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const { nameOf } = useNames();

  const place = useCallback(() => {
    const top = box.current?.getBoundingClientRect().top;
    if (top === undefined || editor.isDestroyed) return;
    const next = inRows(
      commentedIn(editor).map(({ id, from }) => ({
        id,
        top: Math.round(topOf(editor, from) - top),
      })),
    );
    setRows((now) =>
      JSON.stringify(now) === JSON.stringify(next) ? now : next,
    );
  }, [editor]);

  useEffect(() => {
    let frame = 0;
    // Once for each time the screen is drawn, however much is typed.
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    // Pictures that arrive and toggles that open move the text without changing it.
    const watch = new ResizeObserver(soon);
    watch.observe(editor.view.dom);
    editor.on("transaction", soon);
    soon();
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      editor.off("transaction", soon);
    };
  }, [editor, place]);

  return (
    <div ref={box} className="b-comment-margin">
      {rows.map(({ top, ids }) => {
        const here = threads.filter((t) => ids.includes(t.id));
        const said = here.flatMap((t) => [t.first, ...t.replies]);
        const people = [...new Set(said.map((c) => c.authorId))];
        if (said.length === 0) return null;
        return (
          <button
            key={ids[0]}
            type="button"
            className={cn(
              "b-comment-spot",
              ids.includes(active ?? "") && "is-active",
            )}
            style={{ top }}
            aria-label={`${said.length === 1 ? "Comment" : `${said.length} comments`} by ${listOf(people.map(nameOf))}`}
            onClick={() => openThread(nextOf(ids, active))}
          >
            <Faces ids={people.slice(0, 2)} size={18} />
            {said.length > 1 && said.length}
          </button>
        );
      })}
    </div>
  );
}

/** Another click goes on to the next thread on the same line. */
const nextOf = (ids: string[], active: string | null) =>
  ids[(ids.indexOf(active ?? "") + 1) % ids.length];

const isShown = (el: Element) => el.getClientRects().length > 0;

/** Where the text begins on the screen. For text that cannot be seen, as in a toggle
    that is closed, the first thing around it that can. */
function topOf(editor: Editor, pos: number) {
  const { node } = editor.view.domAtPos(pos);
  let el = node instanceof Element ? node : node.parentElement;
  if (el && isShown(el)) return editor.view.coordsAtPos(pos, 1).top;
  while (el && !isShown(el)) el = el.parentElement;
  return el?.getBoundingClientRect().top ?? 0;
}

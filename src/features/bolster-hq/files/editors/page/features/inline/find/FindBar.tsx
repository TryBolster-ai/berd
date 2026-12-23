import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import { MOST_FOUND } from "@/features/bolster-hq/files/editors/text/finding";
import { IconButton } from "@/features/bolster-hq/files/screen/FileHeader";
import { AlongThePage } from "../common/AlongThePage";
import {
  closeFind,
  findBar,
  findingIn,
  lookFor,
  openFind,
  replaceEach,
  replaceOne,
  step,
} from "./finding";

const isFindKey = (e: globalThis.KeyboardEvent) =>
  (e.metaKey || e.ctrlKey) &&
  !e.altKey &&
  !e.shiftKey &&
  e.key.toLowerCase() === "f";

/** Mod+F anywhere on the page. Pressed again in the field, it is the browser's own
    search, for whoever wants that. */
export function FindInPage({ editor }: { editor: Editor }) {
  const open = findBar.use(editor, (s) => s.open);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !isFindKey(e)) return;
      const inField = (e.target as Element).closest?.(".b-page-find");
      if (inField) return;
      e.preventDefault();
      openFind(editor);
      document.querySelector<HTMLInputElement>(".b-page-find input")?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);
  return open ? <Bar editor={editor} /> : null;
}

function Bar({ editor }: { editor: Editor }) {
  const field = useRef<HTMLInputElement>(null);
  const [other, setOther] = useState("");
  // The words are the editor's and not this field's own: Mod+F with other words selected
  // changes them while the bar is open.
  const { words, count, at, mayChange } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const now = findingIn(e);
      return {
        words: now.words,
        count: now.found.length,
        at: now.at,
        // Not while someone only looks at the page.
        mayChange: e.isEditable,
      };
    },
  });
  useEffect(() => field.current?.select(), []);

  const none = words !== "" && count === 0;
  const onEnter = (work: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || isComposing(e)) return;
    e.preventDefault();
    work(e);
  };

  return (
    <AlongThePage className="b-page-find-place">
      <search
        className="b-card b-page-find"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          closeFind(editor);
        }}
      >
        <div className="flex items-center gap-0.5">
          <input
            ref={field}
            value={words}
            onChange={(e) => lookFor(editor, e.target.value)}
            onKeyDown={onEnter((e) => step(editor, e.shiftKey ? -1 : 1))}
            placeholder="Find in this page"
            aria-label="Find in this page"
            className="b-input min-w-0 flex-1 px-2.5 py-1"
          />
          <span
            role="status"
            className="min-w-16 px-1.5 text-xs whitespace-nowrap tabular-nums"
            style={{
              color: none ? "var(--b-danger-ink)" : "var(--b-pitch-600)",
            }}
          >
            {none
              ? "Not found"
              : words
                ? `${at + 1} of ${count}${count >= MOST_FOUND ? "+" : ""}`
                : ""}
          </span>
          <IconButton
            icon="arrowUp"
            label="Previous"
            onClick={() => step(editor, -1)}
          />
          <IconButton
            icon="arrowDown"
            label="Next"
            onClick={() => step(editor, 1)}
          />
          <IconButton
            icon="x"
            label="Close find"
            onClick={() => closeFind(editor)}
          />
        </div>
        {mayChange && (
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onKeyDown={onEnter(() => replaceOne(editor, other))}
              placeholder="Replace with"
              aria-label="Replace with"
              className="b-input min-w-0 flex-1 px-2.5 py-1"
            />
            <button
              type="button"
              className="b-btn b-btn-secondary"
              disabled={count === 0}
              onClick={() => replaceOne(editor, other)}
            >
              Replace
            </button>
            <button
              type="button"
              className="b-btn b-btn-secondary"
              disabled={count === 0}
              onClick={() => {
                replaceEach(editor, other);
                // There is nothing left to replace, and a button that is off loses
                // the focus, after which Escape would do nothing.
                field.current?.focus();
              }}
            >
              All
            </button>
          </div>
        )}
      </search>
    </AlongThePage>
  );
}

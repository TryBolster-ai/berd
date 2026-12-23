import type { Editor } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { useEffect, useLayoutEffect, useRef } from "react";
import { isComposing } from "@/features/bolster-hq/chat/composing";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { fitHeight } from "../../features/inline/common/fitHeight";
import { caretAfter } from "../../features/inline/common/mergeText";
import { blocksOf } from "../../features/inline/paste/paste";
import { goToStart, putAtStart } from "./textStart";
import { titleHandle } from "./titleHandle";
import { changeWithName, isUndoneByPage } from "./titleUndo";
import { useTitle } from "./useTitle";

/** Which of the two a key asks for, as browsers have them on each system. */
function undoKey(e: React.KeyboardEvent): "undo" | "redo" | null {
  if (e.altKey || !(e.metaKey || e.ctrlKey)) return null;
  const key = e.key.toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  return key === "y" && e.ctrlKey ? "redo" : null;
}

/** The page's name, typed like the first line of its text. */
export function Title({
  file,
  readOnly,
  editor,
}: {
  file: HqFile;
  readOnly: boolean;
  editor: Editor | null;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { text, read, type, save } = useTitle(file);
  const shown = useRef(text);
  /** What they typed themselves, after which the caret is right already. */
  const typed = useRef<string | null>(null);
  const caret = useRef(0);

  // The browser puts the caret at the end when the text changes under it.
  useLayoutEffect(() => {
    const el = field.current;
    const before = shown.current;
    shown.current = text;
    fitHeight(el);
    if (!el || document.activeElement !== el || text === typed.current) return;
    const at = caretAfter(before, text, caret.current);
    el.setSelectionRange(at, at);
  }, [text]);

  const typeRef = useRef(type);
  typeRef.current = type;
  useEffect(() => {
    if (!editor || readOnly) return;
    titleHandle.set(editor, {
      title: {
        read,
        write(name) {
          typed.current = null;
          typeRef.current(name);
        },
        focus(at = read().length) {
          // Again once it shows a name that was just written.
          caret.current = at;
          field.current?.focus();
          field.current?.setSelectionRange(at, at);
        },
      },
    });
    return () => titleHandle.set(editor, { title: null });
  }, [editor, readOnly, read]);

  if (readOnly)
    return (
      <h1 className="b-page-title" data-empty={!text || undefined}>
        {text || "Untitled"}
      </h1>
    );
  return (
    <textarea
      ref={field}
      className="b-page-title"
      aria-label="Name"
      placeholder="Untitled"
      rows={1}
      value={text}
      // A new page starts with its name.
      // biome-ignore lint/a11y/noAutofocus: it was opened to write in it
      autoFocus={!file.title}
      onChange={(e) => {
        typed.current = e.target.value.replace(/\n/g, " ");
        type(typed.current);
      }}
      onSelect={(e) => {
        caret.current = e.currentTarget.selectionStart;
      }}
      onBlur={() => void save()}
      onPaste={(e) => {
        const [first, ...rest] = e.clipboardData
          .getData("text/plain")
          .replace(/^[\r\n]+|\s+$/g, "")
          .split(/\r?\n/);
        if (!editor || rest.length === 0) return;
        // The first line is the name, and the others are the text.
        e.preventDefault();
        const { selectionStart: from, selectionEnd: to } = e.currentTarget;
        const name = text.slice(0, from) + first + text.slice(to);
        const others = rest.join("\n").replace(/^\n+/, "");
        changeWithName(editor, { before: text, after: name }, () =>
          putAtStart(editor, blocksOf(others, editor.state.doc), true),
        );
        type(name);
        editor.view.focus();
      }}
      onKeyDown={(e) => {
        if (isComposing(e)) return;
        const undo = undoKey(e);
        if (undo && editor && isUndoneByPage(editor, undo, text)) {
          e.preventDefault();
          editor.commands[undo]();
        }
        if (e.altKey || e.metaKey || e.ctrlKey) return;
        const { selectionStart: from, selectionEnd: to } = e.currentTarget;
        const isEnd = from === to && to === text.length;
        if (e.key === "Enter") {
          e.preventDefault();
          // Not before there is a text for the words to go to.
          if (!editor) return;
          const name = text.slice(0, from);
          changeWithName(editor, { before: text, after: name }, () =>
            // With the space between them, for when they are joined again.
            putAtStart(editor, lineOf(editor, text.slice(to))),
          );
          if (name !== text) type(name);
          goToStart(editor);
        } else if (
          (e.key === "ArrowRight" && isEnd && !e.shiftKey) ||
          (e.key === "ArrowDown" && !e.shiftKey && (isEnd || isOneLine(e)))
        ) {
          e.preventDefault();
          if (editor) goToStart(editor);
        }
      }}
    />
  );
}

const lineOf = ({ schema }: Editor, words: string) =>
  Fragment.from(
    schema.nodes.paragraph.create(null, words ? schema.text(words) : null),
  );

const isOneLine = ({ currentTarget }: { currentTarget: HTMLElement }) =>
  currentTarget.scrollHeight <
  1.8 * Number.parseFloat(getComputedStyle(currentTarget).lineHeight);

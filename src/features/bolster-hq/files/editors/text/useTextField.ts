import { useCallback, useRef, useState } from "react";
import { type Edit, placeIn } from "./editing";

/**
 * The text field of the editor. It holds the text itself, and `text` follows it: when
 * React wrote it back after every letter, long files became slow and undo was lost.
 */
export function useTextField(onChange: () => void) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [selection, setSelection] = useState<[number, number]>([0, 0]);
  /** Also there when the field no longer is, for the last save. */
  const latest = useRef("");

  const select = useCallback(([start, end]: [number, number]) => {
    field.current?.setSelectionRange(start, end);
    setSelection([start, end]);
  }, []);

  /** Shows what was loaded. The caret stays with the words around it. */
  const show = useCallback(
    (next: string) => {
      const before = latest.current;
      latest.current = next;
      setText(next);
      if (!field.current) return;
      const { selectionStart, selectionEnd } = field.current;
      field.current.value = next;
      select([
        placeIn(before, next, selectionStart),
        placeIn(before, next, selectionEnd),
      ]);
    },
    [select],
  );

  /** The field appears once there is text to show. */
  const attach = useCallback((element: HTMLTextAreaElement | null) => {
    field.current = element;
    if (!element) return;
    element.value = latest.current;
    element.setSelectionRange(0, 0);
  }, []);

  const typed = useCallback(() => {
    if (!field.current) return;
    latest.current = field.current.value;
    setText(latest.current);
    onChange();
  }, [onChange]);

  /** What is selected at this moment. `selection` is there a little later. */
  const now = useCallback((): [number, number] => {
    const { selectionStart = 0, selectionEnd = 0 } = field.current ?? {};
    return [selectionStart, selectionEnd];
  }, []);

  const selected = useCallback(() => {
    const [start, end] = now();
    setSelection((was) =>
      was[0] === start && was[1] === end ? was : [start, end],
    );
  }, [now]);

  /** Does what a key or a button asks for, as if it was typed. */
  const apply = useCallback(
    ({ from, to, insert, select: after }: Edit) => {
      const element = field.current;
      if (!element || latest.current.slice(from, to) === insert) return;
      element.focus({ preventScroll: true });
      element.setSelectionRange(from, to);
      // Old, but the only way to change a field so that undo still works.
      const done = insert
        ? document.execCommand("insertText", false, insert)
        : document.execCommand("delete");
      if (!done) {
        element.setRangeText(insert, from, to, "end");
        typed();
      }
      select(after);
    },
    [select, typed],
  );

  const focus = useCallback(
    () => field.current?.focus({ preventScroll: true }),
    [],
  );

  return {
    focus,
    attach,
    text,
    latest,
    selection,
    now,
    select,
    show,
    typed,
    selected,
    apply,
  };
}

export type TextField = ReturnType<typeof useTextField>;

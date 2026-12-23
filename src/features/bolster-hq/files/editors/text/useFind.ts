import { useMemo, useState } from "react";
import { type Found, findAll, nextFrom } from "./finding";
import type { TextField } from "./useTextField";

const NONE: Found[] = [];

/** Looking for words in the text, and putting others in their place. The one they
    are at is kept as a place in the text, so it stays right when the text changes. */
export function useFind(field: TextField, goTo: (found: Found) => void) {
  const { latest, selection, select, apply, focus } = field;
  /** Null while nobody is looking. */
  const [words, setWords] = useState<string | null>(null);
  const [near, setNear] = useState(0);
  const text = field.text ?? "";
  const found = useMemo(
    () => (words ? findAll(text, words) : NONE),
    [text, words],
  );
  const index = nextFrom(found, near);

  return {
    words,
    found,
    index,

    /** Starts from the caret, with the selected words when there are some. */
    open() {
      const chosen = latest.current.slice(...selection);
      setNear(selection[0]);
      setWords(chosen.includes("\n") ? "" : chosen);
    },
    /** Goes along while they type what they look for. */
    look(next: string) {
      setWords(next);
      const all = findAll(latest.current, next);
      const first = all[nextFrom(all, near)];
      if (first) goTo(first);
    },
    /** To the next one, or the one before with -1, round and round. */
    step(by: 1 | -1) {
      if (found.length === 0) return;
      const next = found[(index + by + found.length) % found.length];
      setNear(next.from);
      goTo(next);
    },
    /** What was found stays selected, ready to type over. */
    close() {
      setWords(null);
      focus();
      const at = found[index];
      if (at) select([at.from, at.to]);
    },

    replace(other: string) {
      const at = found[index];
      if (!at) return;
      const end = at.from + other.length;
      apply({ ...at, insert: other, select: [end, end] });
      setNear(end);
    },
    /** All of them in one step, so that one undo takes it back. */
    replaceAll(other: string) {
      if (found.length === 0) return;
      const start = found[0].from;
      let from = start;
      let insert = "";
      for (const f of found) {
        insert += latest.current.slice(from, f.from) + other;
        from = f.to;
      }
      apply({ from: start, to: from, insert, select: [start, start] });
    },
  };
}

export type Find = ReturnType<typeof useFind>;

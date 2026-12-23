import type { Node, ResolvedPos } from "@tiptap/pm/model";
import { Selection, type Transaction } from "@tiptap/pm/state";
import { caretAt } from "../model/lines";
import { findSpot, spotOf } from "./keep";

/* The last letters someone types take a moment to reach the others. When one of those
   changes the block in that moment, it is made anew without them, or they stay behind
   in the wrong half of a line that was cut in two. This puts them back where they were
   typed.

   Only what this person typed right before the caret and only a moment ago. Anything
   else that is gone was taken away by someone who had seen it. */

/** After this long without typing it has reached the others. While the connection is
    cut it can go on for longer, which is why the whole run of letters counts. */
const FRESH_MS = 60_000;

/** What someone typed without moving the caret in between. */
export interface Typed {
  text: string;
  at: number;
}
export const NOTHING: Typed = { text: "", at: 0 };

/** One letter for everything in a line, so that places in it count the same. */
export const textOf = (line: Node) =>
  line.textBetween(0, line.content.size, undefined, "\ufffc");

/** Everything a line is in, and where in there. Another path is another block to Yjs. */
const pathOf = ($pos: ResolvedPos) =>
  Array.from(
    { length: $pos.depth },
    (_, d) => `${$pos.node(d).type.name}:${$pos.index(d)}`,
  )
    .concat($pos.parent.type.name)
    .join();

/** What this person typed up to the caret, after a change of their own. */
export function typedAfter(
  { text }: Typed,
  $was: ResolvedPos,
  $now: ResolvedPos,
): Typed {
  if ($was.start() !== $now.start()) return NOTHING;
  const was = textOf($was.parent).slice(0, $was.parentOffset);
  const now = textOf($now.parent).slice(0, $now.parentOffset);
  let same = 0;
  while (same < was.length && was[same] === now[same]) same++;
  // Backspace takes letters off again, and a letter with an accent replaces one.
  const left = text.slice(0, Math.max(0, text.length - (was.length - same)));
  return { text: left + now.slice(same), at: Date.now() };
}

/** Whether letters were put back, with the caret behind them. */
export function putLettersBack(
  tr: Transaction,
  $was: ResolvedPos,
  { text, at }: Typed,
): boolean {
  if (Date.now() - at > FRESH_MS) return false;
  const { parentOffset: caret, parent } = $was;
  const words = textOf(parent);
  const start = findSpot(tr.doc, { ...spotOf($was), offset: 0 });
  if (start === null) return false;
  const $line = tr.doc.resolve(start);
  const now = textOf($line.parent);
  if (now.length >= words.length) return false;
  const isAnew = pathOf($line) !== pathOf($was);
  const next = Selection.findFrom(tr.doc.resolve($line.after()), 1, true);
  const below = next ? textOf(next.$from.parent) : "";

  for (let count = 1; count <= Math.min(caret, text.length); count++) {
    const from = caret - count;
    const typed = words.slice(from, caret);
    if (!text.endsWith(typed)) return false;
    /** The line as the others knew it. */
    const known = words.slice(0, from) + words.slice(caret);
    const put = (at: number) => {
      tr.insert(at, parent.content.cut(from, caret));
      tr.setSelection(caretAt(tr.doc, at + count));
      return true;
    };
    if (isAnew && now === known) return put(start + from);
    const cut = now.length - count;
    const isCut =
      cut < from &&
      now === known.slice(0, cut) + typed &&
      below.startsWith(known.slice(cut));
    if (!isCut || !next) continue;
    tr.delete(start + cut, start + now.length);
    return put(next.from - count + from - cut);
  }
  return false;
}

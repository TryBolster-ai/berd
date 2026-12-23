import { getChangedRanges } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { Transform } from "@tiptap/pm/transform";
import { blend } from "./blend";
import type { By } from "./piece";
import { Track } from "./track";

/**
 * Turns what someone did into a suggestion of it. The page keeps everything it had:
 * what they deleted is struck out and what they added is marked as theirs.
 *
 * Works from the page before and after, and not from the steps between, so that it
 * holds for every action there is, also those of blocks that are added later.
 * Something that cannot be marked by itself, such as another size for a picture, is
 * the old block struck out and a new one after it.
 *
 * Not @handlewithcare/prosemirror-suggest-changes: it marks whole blocks with marks,
 * which Yjs drops, and leaves invisible letters in the text.
 *
 * @param mayReject see Proposing
 */
export function asSuggestion(
  wanted: Transaction,
  state: EditorState,
  by: By,
  mayReject: boolean,
): Transaction {
  const { doc: before, selection } = state;
  const after = wanted.doc;
  const ranges = getChangedRanges(wanted);
  const track = new Track();
  const doc = blend(
    before,
    after,
    { before: 0, after: 0, out: 0 },
    { by, mayReject, ranges, track },
  );
  // A page can hold any number of blocks, so there always is one.
  if (!doc) return wanted;

  const tr = replaceDifference(state.tr, doc);
  // After Backspace the cursor is before what was struck out, and after Delete it is
  // behind it, so that pressing the key again goes on to the next letter.
  const forward =
    selection.empty && ranges.some((r) => r.oldRange.from === selection.from);
  const shrank = after.content.size < before.content.size;
  tr.setSelection(
    wanted.selection.map(tr.doc, track.mapping(shrank && !forward ? -1 : 1)),
  );
  if (wanted.storedMarksSet) tr.setStoredMarks(wanted.storedMarks);
  if (wanted.scrolledIntoView) tr.scrollIntoView();
  for (const [key, value] of Object.entries(metaOf(wanted)))
    tr.setMeta(key, value);
  return tr;
}

/* Others read it, such as the plugin that watches for a paste. ProseMirror has no
   way to list it. */
const metaOf = (tr: Transaction) =>
  (tr as unknown as { meta: Record<string, unknown> }).meta;

/** One step over what differs and nothing else, so everything around it, such as
    where the others are, stays in place. */
export function replaceDifference<T extends Transform>(tr: T, doc: Node): T {
  const from = tr.doc.content.findDiffStart(doc.content);
  const end = tr.doc.content.findDiffEnd(doc.content);
  if (from === null || !end) return tr;
  const twice = Math.max(0, from - Math.min(end.a, end.b));
  tr.replace(from, end.a + twice, doc.slice(from, end.b + twice));
  if (!tr.doc.eq(doc)) tr.replaceWith(0, tr.doc.content.size, doc.content);
  return tr;
}

import type { ChangedRange } from "@tiptap/core";
import type { Fragment, Node } from "@tiptap/pm/model";
import {
  align,
  alignMiddle,
  type Step,
} from "../../../../../panels/history/align";

/* Where the text of one block changed, as places in it before and after. */

export interface Span {
  from: number;
  to: number;
  newFrom: number;
  newTo: number;
}

interface Word {
  node: Node;
  from: number;
  to: number;
}

const hasWord = ({ node }: Word) =>
  !node.isText || /[\p{L}\p{N}]/u.test(node.text ?? "");

function wordsOf(content: Fragment, start: number): Word[] {
  const out: Word[] = [];
  content.forEach((node, offset) => {
    let from = start + offset;
    const parts = node.isText
      ? (node.text?.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [])
      : [null];
    for (const part of parts) {
      const size = part?.length ?? node.nodeSize;
      const at = from - start - offset;
      out.push({
        node: part === null ? node : node.cut(at, at + size),
        from,
        to: from + size,
      });
      from += size;
    }
  });
  return out;
}

const same = (a: Word, b: Word) => a.node.eq(b.node);

/** Text that was replaced by other text, word by word, so that a corrected word in a
    long sentence is all that shows. Text that has little in common is one change. */
function byWord(before: Fragment, after: Fragment, span: Span): Span[] {
  const old = wordsOf(before.cut(span.from, span.to), span.from);
  const fresh = wordsOf(after.cut(span.newFrom, span.newTo), span.newFrom);
  if (!old.some(hasWord) || !fresh.some(hasWord)) return [span];
  const steps = alignMiddle(old, fresh, same, (x, y) =>
    align(x, y, (a, b) => (!same(a, b) ? 0 : hasWord(a) ? 1 : 0.1)),
  );
  const kept = steps.filter(([a, b]) => a && b && hasWord(a)).length;
  const most = Math.max(
    old.filter(hasWord).length,
    fresh.filter(hasWord).length,
  );
  if (kept < most * 0.3) return [span];
  return spansOf(joinGaps(steps), span);
}

/** What is only a space or a comma between two changes is part of the change. */
function joinGaps(steps: Step<Word>[]) {
  const keeps = steps.map(([a, b]) => Boolean(a && b));
  return steps.flatMap(([a, b], i): Step<Word>[] => {
    if (!a || !b || hasWord(a)) return [steps[i]];
    const before = i > 0 && !keeps[i - 1];
    const after = i < steps.length - 1 && !keeps[i + 1];
    return before && after
      ? [
          [a, null],
          [null, b],
        ]
      : [steps[i]];
  });
}

function spansOf(steps: Step<Word>[], { from, newFrom }: Span): Span[] {
  const spans: Span[] = [];
  let at = from;
  let newAt = newFrom;
  let open: Span | null = null;
  for (const [a, b] of steps) {
    if (a && b) open = null;
    else if (!open) {
      open = { from: at, to: at, newFrom: newAt, newTo: newAt };
      spans.push(open);
    }
    if (a) at = a.to;
    if (b) newAt = b.to;
    if (open) {
      open.to = at;
      open.newTo = newAt;
    }
  }
  return spans;
}

/** The one stretch outside of which nothing differs. */
function wholeSpan(before: Fragment, after: Fragment): Span | null {
  const from = before.findDiffStart(after);
  const end = before.findDiffEnd(after);
  if (from === null || !end) return null;
  // The same letters can count for both ends, as in "aa" that became "aaa".
  const twice = Math.max(0, from - Math.min(end.a, end.b));
  return { from, to: end.a + twice, newFrom: from, newTo: end.b + twice };
}

/** All of the text, when the block itself was put in anew, as an answer of an agent
    is. It is then compared by whole words. The first and the last letter that differ
    would cut a word where two of them begin or end the same. */
const allOf = (before: Fragment, after: Fragment): Span[] =>
  before.eq(after)
    ? []
    : [{ from: 0, to: before.size, newFrom: 0, newTo: after.size }];

/**
 * @param ranges what the person's own action touched. "hel|lo" with another l typed
 *   in it could have got that letter in three places, and only this says which.
 * @param start where the text of the block starts in the page, before
 * @param newStart and after
 */
export function textChanges(
  before: Fragment,
  after: Fragment,
  ranges: ChangedRange[],
  start: number,
  newStart: number,
): Span[] {
  const touched = ranges
    .map(({ oldRange, newRange }) => ({
      from: oldRange.from - start,
      to: oldRange.to - start,
      newFrom: newRange.from - newStart,
      newTo: newRange.to - newStart,
    }))
    .filter(
      (s) =>
        s.from >= 0 &&
        s.newFrom >= 0 &&
        s.from <= s.to &&
        s.newFrom <= s.newTo &&
        s.to <= before.size &&
        s.newTo <= after.size,
    )
    .sort((a, b) => a.from - b.from);
  const isNew = ranges.some(
    ({ oldRange, newRange }) =>
      oldRange.from < start &&
      oldRange.to > start + before.size &&
      newRange.from < newStart &&
      newRange.to > newStart + after.size,
  );
  const spans = isNew
    ? allOf(before, after)
    : explains(before, after, touched)
      ? touched
      : [wholeSpan(before, after)].filter((s) => s !== null);
  return spans.flatMap((span) => byWord(before, after, span));
}

/** Whether nothing but these stretches differs. */
function explains(before: Fragment, after: Fragment, spans: Span[]) {
  if (spans.length === 0) return false;
  let at = 0;
  let newAt = 0;
  const end = {
    from: before.size,
    to: before.size,
    newFrom: after.size,
    newTo: after.size,
  };
  for (const s of [...spans, end]) {
    if (s.from < at || s.newFrom < newAt) return false;
    if (!before.cut(at, s.from).eq(after.cut(newAt, s.newFrom))) return false;
    at = s.to;
    newAt = s.newTo;
  }
  return true;
}

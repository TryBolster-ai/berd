import { align, alignMiddle, type Step } from "./align";
import type { Block } from "./pageTree";

/* Which block of the old page became which block of the new one. */

/* What of the words has to be the same to call it the same block, changed. */
const SAME_KIND = 0.4;
const OTHER_KIND = 0.55;
const GROWN = 0.7;
/* Comparing every block with every other gets slow past this. */
const MOST_PAIRS = 60_000;

/** Turning one into another keeps the text, as from bullets to numbers. */
const FAMILY: Record<string, string> = {
  paragraph: "text",
  heading: "text",
  bulletList: "list",
  orderedList: "list",
  taskList: "list",
  listItem: "item",
  taskItem: "item",
  tableCell: "cell",
  tableHeader: "cell",
};
const familyOf = (block: Block) => FAMILY[block.type] ?? block.type;
/** They stay where they are in their table, so a new value is a change to one. */
const IN_PLACE = new Set(["cell", "tableRow", "table"]);

const bags = new WeakMap<Block, Map<string, number>>();
/** The words of a block and how often each is there. Of a short text its pairs of
    letters, or putting right its only word would make it another block. */
function bagOf(block: Block) {
  const had = bags.get(block);
  if (had) return had;
  const words = block.text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
  const parts =
    words.length > 5
      ? words
      : [...block.text].map((c, i, all) => c + (all[i + 1] ?? ""));
  const bag = new Map<string, number>();
  for (const part of parts) bag.set(part, (bag.get(part) ?? 0) + 1);
  bags.set(block, bag);
  return bag;
}

/** From 0 for nothing in common to 1 for the same words. */
function likeness(a: Block, b: Block) {
  const [x, y] = [bagOf(a), bagOf(b)];
  let common = 0;
  let all = 0;
  for (const [word, count] of x) {
    all += count;
    common += Math.min(count, y.get(word) ?? 0);
  }
  for (const count of y.values()) all += count;
  const like = all === 0 ? 0 : (2 * common) / all;
  return grewFrom(a.text, b.text) ? Math.max(like, GROWN) : like;
}

/** Someone wrote on at the end or the start of a line, or took that off again. */
function grewFrom(a: string, b: string) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  const kept = short.trim();
  return kept.length > 2 && (long.startsWith(kept) || long.endsWith(kept));
}

function score(a: Block, b: Block) {
  if (a.id && a.id === b.id) return 1;
  if (a.print === b.print) return a.text.trim() ? 1 : 0.15;
  const family = familyOf(a);
  if (family !== familyOf(b)) return 0;
  const like = likeness(a, b);
  if (IN_PLACE.has(family)) return Math.max(0.1, like * 0.95);
  return like >= (a.type === b.type ? SAME_KIND : OTHER_KIND) ? like * 0.95 : 0;
}

const same = (a: Block, b: Block) => a.print === b.print;

/** Pairs up blocks beside each other. A block that moved is left without. */
export function pairBlocks(before: Block[], after: Block[]): Step<Block>[] {
  // The only line of a cell or a list item is that line, whatever it says now.
  if (
    before.length === 1 &&
    after.length === 1 &&
    familyOf(before[0]) === familyOf(after[0])
  )
    return [[before[0], after[0]]];
  return alignMiddle(before, after, same, (b, a) =>
    // A long page is first cut where it did not change.
    b.length * a.length > MOST_PAIRS
      ? betweenAnchors(b, a)
      : align(b, a, score),
  );
}

function betweenAnchors(before: Block[], after: Block[]): Step<Block>[] {
  const steps: Step<Block>[] = [];
  let i = 0;
  let j = 0;
  const upTo = (toI: number, toJ: number) => {
    const b = before.slice(i, toI);
    const a = after.slice(j, toJ);
    steps.push(
      ...align(b, a, b.length * a.length > MOST_PAIRS ? sameOnly : score),
    );
  };
  for (const [b, a] of anchors(before, after)) {
    upTo(b, a);
    steps.push([before[b], after[a]]);
    i = b + 1;
    j = a + 1;
  }
  upTo(before.length, after.length);
  return steps;
}

const sameOnly = (a: Block, b: Block) => (same(a, b) ? 1 : 0);

/** Places of blocks that are once in both pages and in the same order. */
function anchors(before: Block[], after: Block[]): [number, number][] {
  const once = (blocks: Block[]) => {
    const places = new Map<string, number>();
    blocks.forEach((b, i) => {
      places.set(b.print, places.has(b.print) ? -1 : i);
    });
    return places;
  };
  const there = once(after);
  const pairs = [...once(before)].flatMap(([print, b]): [number, number][] => {
    const a = there.get(print) ?? -1;
    return b >= 0 && a >= 0 ? [[b, a]] : [];
  });
  return longestRising(pairs);
}

/** The most pairs that keep their order. The rest moved. */
function longestRising(pairs: [number, number][]) {
  const ends: number[] = [];
  const from: number[] = [];
  pairs.forEach(([, a], p) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (pairs[ends[mid]][1] < a) low = mid + 1;
      else high = mid;
    }
    from[p] = low > 0 ? ends[low - 1] : -1;
    ends[low] = p;
  });
  const out: [number, number][] = [];
  for (let p = ends.at(-1) ?? -1; p >= 0; p = from[p]) out.unshift(pairs[p]);
  return out;
}

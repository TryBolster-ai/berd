import type { Node } from "@tiptap/pm/model";
import {
  align,
  alignMiddle,
  type Step,
} from "../../../../../panels/history/align";
import { looksSame } from "./proposing";

/* Above this many comparisons, blocks are paired by their id alone. */
const MOST = 40_000;

const sameId = (a: Node, b: Node) => a.attrs.blockId === b.attrs.blockId;

const textOf = (node: Node) =>
  node.textBetween(0, node.content.size, " ", "\u00a4");

/** How likely one block became the other. Zero for blocks of different kinds: one
    goes and the other comes. */
function likeness(a: Node, b: Node) {
  if (a.eq(b)) return 2;
  if (!looksSame(a, b) || a.isLeaf) return 0;
  const x = textOf(a);
  const y = textOf(b);
  const most = Math.min(x.length, y.length);
  let start = 0;
  while (start < most && x[start] === y[start]) start++;
  let end = 0;
  while (end < most - start && x[x.length - 1 - end] === y[y.length - 1 - end])
    end++;
  // Two empty blocks have nothing in common but the id.
  const known = a.attrs.blockId != null && sameId(a, b) ? 0.1 : 0;
  return (start + end) / Math.max(1, x.length, y.length) + known;
}

/** Which block became which, in order. What went comes before what took its place. */
export const pairBlocks = (before: Node[], after: Node[]): Step<Node>[] =>
  alignMiddle(
    before,
    after,
    (a, b) => a === b || a.eq(b),
    (old, fresh) => {
      // Making a whole page bold leaves every block where it is.
      if (
        old.length === fresh.length &&
        old.every((b, i) => looksSame(b, fresh[i]) && sameId(b, fresh[i]))
      )
        return old.map((b, i) => [b, fresh[i]]);
      return align(
        old,
        fresh,
        old.length * fresh.length > MOST
          ? (a, b) => (sameId(a, b) && looksSame(a, b) ? 1 : 0)
          : likeness,
      );
    },
  );

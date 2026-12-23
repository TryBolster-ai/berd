import { Fragment, type Node } from "@tiptap/pm/model";
import type { Step } from "../../../../../panels/history/align";
import { blend } from "./blend";
import type { At } from "./blendText";
import { pairBlocks } from "./pairBlocks";
import { pieceOf } from "./piece";
import {
  beside,
  looksSame,
  propose,
  type Proposing,
  strike,
} from "./proposing";
import { textChanges } from "./textChanges";

const childrenOf = (node: Node): Node[] => [...node.content.content];

/**
 * The blocks in a block, or in the page, with what changed proposed: blocks that went
 * are struck out, new ones come after them, and the rest is changed inside.
 *
 * Null when that would not be a valid block, such as a toggle with two titles.
 */
export function blendBlocks(
  before: Node,
  after: Node,
  at: At,
  how: Proposing,
  own: boolean,
): Fragment | null {
  const out = new Blending(before, at, how, own);
  const old = childrenOf(before);
  const fresh = childrenOf(after);
  if (before.type.name === "tableRow") {
    // Rows that differ in length are not a table any more.
    if (
      old.length !== fresh.length ||
      !old.every((cell, i) => looksSame(cell, fresh[i]))
    )
      return null;
    return out.all(old.map((cell, i) => [cell, fresh[i]]));
  }
  return out.all(pairBlocks(old, fresh));
}

/** Puts the result together from left to right. */
class Blending {
  private readonly nodes: Node[] = [];
  private readonly pos: At;

  constructor(
    before: Node,
    at: At,
    private readonly how: Proposing,
    private readonly own: boolean,
  ) {
    // Inside the block. The page itself has no start of its own.
    const inside = before.type.name === "doc" ? 0 : 1;
    this.pos = {
      before: at.before + inside,
      after: at.after + inside,
      out: at.out + inside,
    };
  }

  all(steps: Step<Node>[]): Fragment | null {
    for (const [i, [was, is]] of steps.entries()) {
      const next = steps[i + 1]?.[0];
      if (was && is && this.change(was, is)) continue;
      if (was && !this.go(was, next)) return null;
      if (is && !this.come(is, [was, this.nodes.at(-1), next])) return null;
    }
    return Fragment.fromArray(this.nodes);
  }

  private push(node: Node) {
    this.nodes.push(node);
    this.pos.out += node.nodeSize;
  }

  private change(was: Node, is: Node) {
    if (was !== is && pieceOf(was)?.kind === "deletion" && !this.own)
      return this.inStruck(was, is);
    const made = blend(was, is, { ...this.pos }, this.how, this.own);
    if (!made) return false;
    this.push(made);
    this.pos.before += was.nodeSize;
    this.pos.after += is.nodeSize;
    return true;
  }

  /** Typing in a block that is struck out would be lost with it, so what was typed
      goes in a new block below. Deleting in it changes nothing. */
  private inStruck(was: Node, is: Node) {
    if (was.eq(is) || is.content.size <= was.content.size) {
      this.how.track.add(this.pos.after, is.nodeSize, this.pos.out);
      this.push(was);
      this.pos.before += was.nodeSize;
      this.pos.after += is.nodeSize;
      return true;
    }
    if (!was.isTextblock) return false;
    const typed = textChanges(
      was.content,
      is.content,
      this.how.ranges,
      this.pos.before + 1,
      this.pos.after + 1,
    );
    this.push(was);
    this.pos.before += was.nodeSize;
    const made = propose(
      is.copy(
        Fragment.fromArray(
          typed.flatMap((s) => is.content.cut(s.newFrom, s.newTo).content),
        ),
      ),
      beside(this.how, [was]),
      this.own,
    );
    if (made) {
      const last = typed.at(-1);
      this.how.track.add(
        this.pos.after + 1 + (last?.newTo ?? 0),
        0,
        this.pos.out + 1 + made.content.size,
      );
      this.push(made);
    }
    this.pos.after += is.nodeSize;
    return true;
  }

  private go(node: Node, next: Node | null | undefined) {
    const near = [node, this.nodes.at(-1), next];
    const left = strike(node, beside(this.how, near), this.how, this.own);
    if (left) this.push(left);
    this.pos.before += node.nodeSize;
    return left !== undefined;
  }

  private come(node: Node, near: (Node | null | undefined)[]) {
    const made = propose(node, beside(this.how, near), this.own);
    if (made) {
      this.how.track.add(this.pos.after, node.nodeSize, this.pos.out);
      this.push(made);
    }
    this.pos.after += node.nodeSize;
    return made !== undefined;
  }
}

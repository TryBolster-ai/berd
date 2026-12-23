import { Fragment, type Node } from "@tiptap/pm/model";
import { beside, propose, type Proposing, strike } from "./proposing";
import { textChanges } from "./textChanges";

/** Where a block starts: in the page before, in the page wanted, and in the result. */
export interface At {
  before: number;
  after: number;
  out: number;
}

/**
 * The text of a block with the changes to it proposed: what was deleted is struck out
 * and what was typed comes after it.
 */
export function blendText(
  before: Node,
  after: Node,
  at: At,
  how: Proposing,
  own: boolean,
): Fragment {
  const nodes: Node[] = [];
  let size = 0;
  const push = (node: Node) => {
    nodes.push(node);
    size += node.nodeSize;
  };
  /** Adds text that the page wanted has too, starting at `from` there. */
  const pushTracked = (content: Fragment, from: number) => {
    how.track.add(at.after + 1 + from, content.size, at.out + 1 + size);
    content.forEach(push);
  };

  let seen = 0;
  let newSeen = 0;
  for (const { from, to, newFrom, newTo } of textChanges(
    before.content,
    after.content,
    how.ranges,
    at.before + 1,
    at.after + 1,
  )) {
    pushTracked(before.content.cut(seen, from), newSeen);
    const by = beside(how, [
      ...before.content.cut(from, to).content,
      before.resolve(from).nodeBefore,
      before.resolve(to).nodeAfter,
      before,
    ]);
    before.content.cut(from, to).forEach((node) => {
      const left = strike(node, by, how, own);
      if (left) push(left);
    });
    // Marked in a block of their own too. Someone could accept that block right now,
    // and then this would be a change nobody agreed to.
    pushTracked(
      Fragment.fromArray(
        after.content
          .cut(newFrom, newTo)
          .content.map((node) => propose(node, by, false) ?? node),
      ),
      newFrom,
    );
    seen = to;
    newSeen = newTo;
  }
  pushTracked(before.content.cut(seen), newSeen);
  return Fragment.fromArray(nodes);
}

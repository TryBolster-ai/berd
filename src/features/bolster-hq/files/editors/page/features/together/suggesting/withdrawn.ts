import { Fragment, type Node } from "@tiptap/pm/model";
import { pieceOf, withPiece } from "./piece";

/** The answer for each block, which never changes, so that only the block someone is
    typing in is looked at again. */
const known = new Map<string, WeakMap<Node, Node>>();

/**
 * The page as it would be if one person took back everything they suggested.
 *
 * Someone who may only comment can change nothing else: this has to be the same
 * before and after whatever they do. The server checks the same thing, see
 * server/files/suggestedOnly.mjs.
 */
export function withdrawn(node: Node, user: string): Node {
  if (node.isText || node.isLeaf) return node;
  let seen = known.get(user);
  if (!seen) {
    seen = new WeakMap();
    known.set(user, seen);
  }
  const before = seen.get(node);
  if (before) return before;
  const inside: Node[] = [];
  let changed = false;
  node.forEach((child) => {
    const piece = pieceOf(child);
    const mine = piece?.user === user;
    if (mine) changed = true;
    if (mine && piece.kind === "insertion") return;
    const left = withdrawn(mine ? withPiece(child, null) : child, user);
    if (left !== child) changed = true;
    inside.push(left);
  });
  const out = changed ? node.copy(Fragment.fromArray(inside)) : node;
  seen.set(node, out);
  return out;
}

export const keepsPage = (before: Node, after: Node, user: string) =>
  withdrawn(before, user).eq(withdrawn(after, user));

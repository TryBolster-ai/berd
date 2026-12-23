import type { Node } from "@tiptap/pm/model";
import { type By, type Piece, pieceOf } from "./piece";

/** One place where something is suggested: a word and what takes its place, or some
    blocks after each other. An idea can have several of them. */
export interface Change extends By {
  from: number;
  to: number;
  kinds: Set<Piece["kind"]>;
}

/** Everything that is suggested in a page, from top to bottom. */
export function changesIn(doc: Node): Change[] {
  const changes: Change[] = [];
  doc.descendants((node, pos) => {
    const piece = pieceOf(node);
    if (!piece) return true;
    const to = pos + node.nodeSize;
    const last = changes.findLast(
      (c) => c.id === piece.id && c.user === piece.user,
    );
    if (last && touch(doc, last.to, pos)) {
      last.to = Math.max(last.to, to);
      last.kinds.add(piece.kind);
    } else
      changes.push({
        id: piece.id,
        user: piece.user,
        from: pos,
        to,
        kinds: new Set([piece.kind]),
      });
    // Someone else can have suggested something in it.
    return !node.isText;
  });
  return changes;
}

/* Only the end of one block and the start of the next, as after pressing Enter. */
const EDGES = 4;

const touch = (doc: Node, from: number, to: number) =>
  to <= from ||
  (to - from <= EDGES && doc.textBetween(from, to, "", "\u00a4") === "");

/** The innermost one at a place. */
export function changeAt(changes: Change[], pos: number): Change | null {
  let best: Change | null = null;
  for (const change of changes)
    if (
      change.from <= pos &&
      pos <= change.to &&
      (!best || change.to - change.from <= best.to - best.from)
    )
      best = change;
  return best;
}

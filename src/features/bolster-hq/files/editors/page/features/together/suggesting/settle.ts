import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { type Piece, pieceOf } from "./piece";

interface Found {
  piece: Piece;
  node: Node;
  pos: number;
}

/**
 * Accepts or rejects suggestions: what stays loses its mark, and the rest goes.
 *
 * @param which tells which ones, by whose they are and where
 */
export function settle(
  tr: Transaction,
  accept: boolean,
  which: (piece: Piece, pos: number) => boolean,
): Transaction {
  const goes = accept ? "deletion" : "insertion";
  const found: Found[] = [];
  tr.doc.descendants((node, pos) => {
    const piece = pieceOf(node);
    if (!piece || !which(piece, pos)) return true;
    found.push({ piece, node, pos });
    // What is in a block that goes, goes with it.
    return piece.kind !== goes;
  });
  // Where the last thing that went began.
  let gone = Number.POSITIVE_INFINITY;
  // From the end, so the places before it stay right.
  for (const { piece, node, pos } of found.reverse()) {
    // It went already, together with the only thing that was in it.
    if (pos >= gone) continue;
    if (piece.kind === goes) gone = remove(tr, node, pos);
    else if (node.isText) {
      const { kind, ...by } = piece;
      tr.removeMark(
        pos,
        pos + node.nodeSize,
        node.type.schema.marks[kind].create(by),
      );
    } else tr.setNodeAttribute(pos, "suggestion", null);
  }
  return tr;
}

/** Takes the block around it as well when that would be left empty, such as a list
    without items. Returns where what went began. */
function remove(tr: Transaction, node: Node, pos: number): number {
  let $pos = tr.doc.resolve(pos);
  let size = node.nodeSize;
  if (!node.isInline)
    while ($pos.depth > 0 && $pos.parent.childCount === 1) {
      size = $pos.parent.nodeSize;
      $pos = tr.doc.resolve($pos.before());
    }
  const { parent } = $pos;
  const from = $pos.pos;
  const index = $pos.index();
  if ($pos.depth === 0 && parent.childCount === 1)
    tr.replaceWith(
      from,
      from + size,
      node.type.schema.nodes.paragraph.create(),
    );
  else if (parent.canReplace(index, index + 1) || node.isInline)
    tr.delete(from, from + size);
  // One of the only two columns, say. Better to keep it than to lose the other.
  else if (node.attrs.suggestion) tr.setNodeAttribute(pos, "suggestion", null);
  return from;
}

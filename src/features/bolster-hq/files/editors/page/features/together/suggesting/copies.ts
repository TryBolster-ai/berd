import { Fragment, type Node, Slice } from "@tiptap/pm/model";
import { pieceOf, withPiece } from "./piece";

/** The same blocks and words as if everything suggested in them was accepted. */
function settledContent(content: Fragment): Fragment {
  const nodes: Node[] = [];
  content.forEach((node) => {
    if (pieceOf(node)?.kind !== "deletion") nodes.push(settledCopy(node));
  });
  return Fragment.fromArray(nodes);
}

/** The block it was copied from keeps the id. */
export function settledCopy(node: Node): Node {
  const plain = withPiece(node, null);
  if (plain.isText) return plain;
  const content = settledContent(plain.content);
  return plain.type.create(
    plain.attrs.blockId == null
      ? plain.attrs
      : { ...plain.attrs, blockId: null },
    plain.type.validContent(content) ? content : plain.content,
    plain.marks,
  );
}

export function settledSlice(slice: Slice): Slice {
  let suggested = false;
  slice.content.descendants((node) => {
    suggested ||= Boolean(pieceOf(node));
    return !suggested;
  });
  if (!suggested) return slice;
  const content = settledContent(slice.content);
  // The block it began in can be one that is gone now.
  const open = Slice.maxOpen(content);
  return new Slice(
    content,
    Math.min(slice.openStart, open.openStart),
    Math.min(slice.openEnd, open.openEnd),
  );
}

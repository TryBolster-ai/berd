import type { Editor } from "@tiptap/core";

export interface DropPlace {
  pos: number;
  /** The line that shows it, in the window. */
  left: number;
  top: number;
  width: number;
}

/** The place between two blocks that is closest to a point: above the block when it is
    in its upper half. Also right in the margins and below the last block. */
export function dropPlace(
  editor: Editor,
  x: number,
  y: number,
): DropPlace | null {
  const { view, state, schema } = editor;
  const text = view.dom.getBoundingClientRect();
  const inside = {
    left: Math.min(Math.max(x, text.left + 2), text.right - 2),
    top: Math.min(Math.max(y, text.top + 1), text.bottom - 1),
  };
  const at = view.posAtCoords(inside);
  if (!at) return null;
  const $pos = state.doc.resolve(at.inside >= 0 ? at.inside : at.pos);
  const type = schema.nodes.fileBlock;

  /** The block that starts here, or one it is in. */
  const candidates = [
    ...($pos.nodeAfter?.isBlock ? [{ depth: $pos.depth, pos: $pos.pos }] : []),
    ...Array.from({ length: $pos.depth }, (_, i) => {
      const depth = $pos.depth - i;
      return { depth: depth - 1, pos: $pos.before(depth) };
    }),
  ];
  for (const { depth, pos } of candidates) {
    const parent = $pos.node(depth);
    const index = state.doc.resolve(pos).index();
    const dom = view.nodeDOM(pos);
    const node = state.doc.nodeAt(pos);
    if (!(dom instanceof HTMLElement) || !node) continue;
    const rect = dom.getBoundingClientRect();
    const isAbove = y < (rect.top + rect.bottom) / 2;
    const place = isAbove ? index : index + 1;
    if (!parent.canReplaceWith(place, place, type)) continue;
    return {
      pos: isAbove ? pos : pos + node.nodeSize,
      left: rect.left,
      width: rect.width,
      top: isAbove ? rect.top - 3 : rect.bottom + 2,
    };
  }
  return null;
}

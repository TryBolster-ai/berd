import type { Node, ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { nameUnit } from "../model/changes";
import { lineOf, unitAround, unitById } from "../model/units";
import { BlockSelection } from "./BlockSelection";
import { selectIds } from "./chosen";

/** A letter of the page, found again by the id of its block. */
export interface Spot {
  /** The text it is in, and the block around that in case the text is made anew. */
  ids: string[];
  offset: number;
}

export const spotOf = ($pos: ResolvedPos): Spot => ({
  ids: [$pos.parent, unitAround($pos)?.node].flatMap(
    (node) => node?.attrs.blockId ?? [],
  ),
  offset: $pos.parentOffset,
});

/** Where it is now, or the end of its line when that got shorter. */
export function findSpot(doc: Node, { ids, offset }: Spot): number | null {
  for (const id of ids) {
    let found: number | null = null;
    doc.descendants((node, pos) => {
      if (found !== null) return false;
      if (node.isTextblock && node.attrs.blockId === id)
        found = pos + 1 + Math.min(offset, node.content.size);
      return !node.isTextblock;
    });
    if (found !== null) return found;
    const unit = unitById(doc, id);
    const line = unit && lineOf(unit);
    if (line) return line.pos + 1 + Math.min(offset, line.node.content.size);
  }
  return null;
}

/** Makes a change and puts the caret back at the same letter, or selects the same
    blocks again, wherever they are now. */
export function keepSelection<T>(tr: Transaction, change: () => T): T {
  const { selection } = tr;
  if (selection instanceof BlockSelection) {
    const ids = selection.units.map((u) => nameUnit(tr, u));
    const result = change();
    selectIds(tr, ids);
    return result;
  }
  if (!(selection instanceof TextSelection)) {
    const unit = unitAround(tr.doc.resolve(selection.from + 1));
    const id = unit && nameUnit(tr, unit);
    const result = change();
    if (id) selectIds(tr, [id]);
    return result;
  }
  for (const $end of [selection.$anchor, selection.$head]) {
    const unit = unitAround($end);
    if (unit) nameUnit(tr, unit);
  }
  const { $anchor, $head } = tr.selection;
  const spots = [spotOf($anchor), spotOf($head)];
  const result = change();
  const [anchor, head] = spots.map((spot) => findSpot(tr.doc, spot));
  if (anchor !== null && head !== null)
    tr.setSelection(
      TextSelection.between(tr.doc.resolve(anchor), tr.doc.resolve(head)),
    );
  return result;
}

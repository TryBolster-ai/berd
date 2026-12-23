import { newBlockId } from "@hq-shared/page/extensions.mjs";
import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { insertBlocks, moveIn, replaceUnit, withAttrs } from "./model/changes";
import { makeColumns } from "./model/columns";
import { makeKind, turnInto } from "./model/convert";
import type { KindKey } from "./model/kinds";
import { caretAt, caretIn } from "./model/lines";
import { placeBelow } from "./model/nest";
import {
  indentOf,
  isColumns,
  kidsOf,
  lineOf,
  type Unit,
  unitAround,
  unitById,
} from "./model/units";
import { keepSelection } from "./select/keep";

/* What was chosen in a menu comes in place of an empty line, or below a line with text,
   as in Notion. */

/** The line someone is on, as a block to replace. In a callout that is the line itself,
    because the callout is there to write in. */
export function lineBlock(tr: Transaction): Unit | null {
  const unit = unitAround(tr.selection.$from);
  if (unit?.node.type.name !== "callout") return unit;
  const line = lineOf(unit);
  return line?.node === tr.selection.$from.parent ? line : unit;
}

const isBlank = (unit: Unit) =>
  lineOf(unit)?.node.content.size === 0 &&
  !unit.node.type.spec.code &&
  kidsOf(unit).length === 0;

/** Puts blocks where someone is. Columns always go in the page itself, because they are
    not put in columns or lists. */
export function putBlocks(tr: Transaction, blocks: Node[]) {
  const here = lineBlock(tr);
  if (!here) return;
  const $here = tr.doc.resolve(here.pos);
  if ($here.depth > 0 && blocks.some(isColumns)) {
    insertBlocks(tr, $here.after(1), blocks);
    return;
  }
  const indent = indentOf(tr.doc, here);
  const all = blocks.map((b) => moveIn(b, indent));
  if (isBlank(here)) replaceUnit(tr, here, all);
  else insertBlocks(tr, placeBelow(tr, here), all);
}

/** Puts the caret in a block, or selects it when it has no text. */
export function caretTo(tr: Transaction, id: string) {
  const unit = unitById(tr.doc, id);
  if (unit) tr.setSelection(caretIn(tr.doc, unit));
}

/** Starts a new block of this kind, with the caret in it. */
export function putKind(
  tr: Transaction,
  key: KindKey,
  more?: Record<string, unknown>,
): string | null {
  const here = lineBlock(tr);
  if (!here) return null;
  if (isBlank(here)) {
    keepSelection(tr, () => turnInto(tr, here, key, more));
    return unitAround(tr.selection.$from)?.node.attrs.blockId ?? null;
  }
  const id = newBlockId();
  putBlocks(tr, makeKind(tr.doc.type.schema, key, undefined, id, more));
  caretTo(tr, id);
  return id;
}

/** A line across the page. The rest of the text goes below it, where writing goes on. */
export function putDivider(tr: Transaction) {
  const { horizontalRule, paragraph } = tr.doc.type.schema.nodes;
  const here = lineBlock(tr);
  if (!here) return;
  const { $from } = tr.selection;
  if (here.node === $from.parent && $from.parentOffset === 0) {
    const { indent } = here.node.attrs;
    tr.insert(here.pos, horizontalRule.create({ indent }));
    tr.setSelection(caretAt(tr.doc, here.pos + 2));
    return;
  }
  const blockId = newBlockId();
  putBlocks(tr, [horizontalRule.create(), paragraph.create({ blockId })]);
  caretTo(tr, blockId);
}

export function putColumns(tr: Transaction, count: number) {
  const blockId = newBlockId();
  putBlocks(tr, [
    withAttrs(makeColumns(tr.doc.type.schema, count), { blockId }),
  ]);
  caretTo(tr, blockId);
}

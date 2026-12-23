import {
  type EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { nameUnit, removeUnits, replaceUnit } from "../model/changes";
import { turnInto, wordsFor } from "../model/convert";
import { caretAt, endOfLine, lastLine, startOf } from "../model/lines";
import { outdentUnits } from "../model/nest";
import {
  allUnits,
  holdsBlocks,
  indentOf,
  isBox,
  insideOf,
  isColumns,
  lineOf,
  parentOf,
  siblingAfter,
  siblingBefore,
  type Unit,
  unitAround,
  unitById,
} from "../model/units";
import { BlockSelection } from "../select/BlockSelection";
import { isOpenIn } from "../looks/openToggles";
import { keepSelection } from "../select/keep";
import { step } from "./step";

/* Backspace at the start of a line and Delete at the end of one, as in Notion: a block
   first becomes plain text, then moves out of what it is in, and only then joins the
   text above. */

interface Here {
  unit: Unit;
  line: Unit;
}

/** The line with the caret, when the caret is at its start or end. */
function lineAt(state: EditorState, edge: "start" | "end"): Here | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.$cursor) return null;
  const { parent, parentOffset } = selection.$cursor;
  if (parentOffset !== (edge === "start" ? 0 : parent.content.size))
    return null;
  const unit = unitAround(selection.$cursor);
  const line = unit && lineOf(unit);
  return unit && line?.node === parent ? { unit, line } : null;
}

/** Selects a block that has no text, so that the next press deletes it. */
function select(tr: Transaction, { node, pos }: Unit) {
  const selection = NodeSelection.isSelectable(node)
    ? NodeSelection.create(tr.doc, pos)
    : BlockSelection.of(tr.doc, [pos]);
  if (selection) tr.setSelection(selection);
}

/** Puts the words of one line behind those of an earlier one. What was inside its
    block stays below. */
function join(tr: Transaction, into: Unit, from: Here) {
  const at = endOfLine(into);
  const words = wordsFor(into.node, from.line.node);
  const kids = insideOf(from.unit);
  if (kids.length > 0) replaceUnit(tr, from.unit, [...kids]);
  else removeUnits(tr, [from.unit]);
  tr.insert(at, words);
  tr.setSelection(caretAt(tr.doc, at));
}

/** Whether the lines around are lines of the same box, which are joined like text. In a
    list or toggle the last block moves out instead. */
function movesOut(tr: Transaction, unit: Unit): boolean {
  if (indentOf(tr.doc, unit) > 0) return true;
  const parent = parentOf(tr.doc, unit);
  if (!parent || !holdsBlocks(parent.node) || isBox(parent.node)) return false;
  return siblingAfter(tr.doc, unit) === null;
}

/** Deletes an empty line, with the caret going to another block. */
function leaveFor(
  tr: Transaction,
  gone: Unit,
  to: Unit | undefined,
  edge: "start" | "end",
) {
  const id = to && nameUnit(tr, to);
  removeUnits(tr, [gone]);
  const now = id ? unitById(tr.doc, id) : null;
  if (!now) return;
  const line = lineOf(now);
  if (!line) return select(tr, now);
  const pos = edge === "start" ? startOf(line) : endOfLine(line);
  tr.setSelection(caretAt(tr.doc, pos));
}

function joinAbove(tr: Transaction, state: EditorState, here: Here) {
  const { unit, line } = here;
  const above = siblingBefore(tr.doc, unit);
  if (above) {
    const into = lastLine(above, isOpenIn(state));
    if (into) join(tr, into, here);
    else select(tr, above);
    return;
  }
  const parent = parentOf(tr.doc, unit);
  const title = parent && lineOf(parent);
  if (title) return join(tr, title, here);
  // An empty column goes away. At the very top there is nothing to join.
  if (!isColumns(parent?.node) || line.node.content.size > 0) return;
  const next = siblingAfter(tr.doc, unit);
  const all = allUnits(tr.doc).filter((u) => !isColumns(u.node));
  const at = all.findIndex((u) => u.pos === unit.pos);
  if (next) leaveFor(tr, unit, next, "start");
  else if (at > 0) leaveFor(tr, unit, all[at - 1], "end");
  else leaveFor(tr, unit, all[at + 1], "start");
}

export const backspace = step((tr, state) => {
  const here = lineAt(state, "start");
  if (!here) return false;
  const { unit } = here;
  if (unit.node.type.name !== "paragraph")
    keepSelection(tr, () => turnInto(tr, unit, "text"));
  else if (movesOut(tr, unit))
    keepSelection(tr, () => outdentUnits(tr, [unit]));
  else joinAbove(tr, state, here);
  return true;
});

/** Delete at the end of a line takes the next line up to it. */
export const forwardDelete = step((tr, state) => {
  const here = lineAt(state, "end");
  if (!here) return false;
  const { unit, line } = here;
  const next = allUnits(tr.doc, isOpenIn(state)).find(
    (u) => u.pos > unit.pos && !isColumns(u.node),
  );
  if (!next) return true;
  const from = lineOf(next);
  const isBlank =
    unit.node.type.name === "paragraph" && line.node.content.size === 0;
  // The next block comes up as it is, with its kind.
  if (isBlank) leaveFor(tr, unit, next, "start");
  else if (from) join(tr, line, { unit: next, line: from });
  else select(tr, next);
  return true;
});

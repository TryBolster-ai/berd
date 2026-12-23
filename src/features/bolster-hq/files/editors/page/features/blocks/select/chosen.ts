import type { EditorState, Transaction } from "@tiptap/pm/state";
import { NodeSelection } from "@tiptap/pm/state";
import {
  type Unit,
  unitAround,
  unitAt,
  unitById,
  unitsBetween,
} from "../model/units";
import { BlockSelection } from "./BlockSelection";

/** The blocks that are selected as blocks. Clicking a picture selects it too. */
export function wholeUnits({ doc, selection }: EditorState): Unit[] {
  if (selection instanceof BlockSelection) return selection.units;
  if (selection instanceof NodeSelection) {
    const unit = unitAt(doc, selection.from);
    if (unit) return [unit];
  }
  return [];
}

/** The blocks a command is for: the selected ones, or the ones with the selected text
    or the caret in them. */
export function chosenUnits(state: EditorState): Unit[] {
  const whole = wholeUnits(state);
  if (whole.length > 0) return whole;
  const { $from, $to } = state.selection;
  const first = unitAround($from);
  const last = unitAround($to);
  if (!first || !last) return [];
  if (first.pos === last.pos) return [first];
  return unitsBetween(state.doc, first.pos, last.pos);
}

/** Selects blocks by id, which still finds them after they were moved. */
export function selectIds(tr: Transaction, ids: string[]) {
  const at = ids.flatMap((id) => unitById(tr.doc, id)?.pos ?? []);
  at.sort((a, b) => a - b);
  const selection = BlockSelection.of(tr.doc, at);
  if (selection) tr.setSelection(selection);
}

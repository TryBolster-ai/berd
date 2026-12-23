import { newBlockId } from "@hq-shared/page/extensions.mjs";
import {
  type EditorState,
  NodeSelection,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { insertBlocks, removeUnits } from "../model/changes";
import { caretAt, caretIn, caretNear } from "../model/lines";
import {
  duplicateUnits,
  indentUnits,
  moveBy,
  outdentUnits,
  placeBelow,
} from "../model/nest";
import {
  allUnits,
  endOf,
  indentOf,
  isColumns,
  isItem,
  lineOf,
  pageOf,
  type Unit,
  unitAround,
  unitById,
  unitsOf,
} from "../model/units";
import { isOpenIn } from "../looks/openToggles";
import { step } from "../keys/step";
import { BlockSelection } from "./BlockSelection";
import { chosenUnits, selectIds, wholeUnits } from "./chosen";
import { keepSelection } from "./keep";

/* Keys for whole blocks: selecting them with Escape and the arrows, and what then can
   be done with all of them at once. */

const select = (tr: Transaction, at: number[], tail?: number, tip?: number) => {
  const selection = BlockSelection.of(tr.doc, at, tail, tip);
  if (selection) tr.setSelection(selection);
  return selection !== null;
};

/** Escape selects the block with the caret, and lets go of it again. */
export const switchWhole = step((tr, state) => {
  const whole = wholeUnits(state);
  if (whole.length === 0 || state.selection instanceof NodeSelection)
    return select(
      tr,
      chosenUnits(state).map((u) => u.pos),
    );
  const { tip } = state.selection as BlockSelection;
  const last = whole.find((u) => u.pos === tip) ?? whole[whole.length - 1];
  tr.setSelection(
    lineOf(last)
      ? caretIn(tr.doc, last)
      : caretNear(tr.doc, endOf(last), isOpenIn(state)),
  );
  return true;
});

const isWhole = (
  state: EditorState,
): state is EditorState & {
  selection: BlockSelection;
} => state.selection instanceof BlockSelection;

/** Up and down go from block to block, also into toggles that are open. */
export const goTo = (dir: -1 | 1) =>
  step((tr, state) => {
    if (!isWhole(state)) return false;
    const { units, tip, tail } = state.selection;
    const all = allUnits(tr.doc, isOpenIn(state)).filter(
      (u) => !isColumns(u.node),
    );
    const last = units[units.length - 1];
    const from = tip === tail || dir < 0 ? units[0].pos : endOf(last) - 1;
    const next =
      dir < 0
        ? all.filter((u) => u.pos < from).at(-1)
        : all.find((u) => u.pos > from);
    return select(tr, [next?.pos ?? (dir < 0 ? units[0] : last).pos]);
  });

/** With Shift they add the next block, or take back the last one. */
export const extend = (dir: -1 | 1) =>
  step((tr, state) => {
    if (!isWhole(state)) return false;
    const { tail, tip } = state.selection;
    const all = allUnits(tr.doc, isOpenIn(state));
    const now = all.find((u) => u.pos === tip);
    if (!now) return true;
    // What belongs to a block is selected with it, so the next one is behind that.
    const end = placeBelow(tr, now);
    const next =
      dir < 0
        ? all.filter((u) => u.pos < tip && !isColumns(u.node)).at(-1)
        : all.find((u) => (tip < tail ? u.pos > tip : u.pos >= end));
    if (!next) return true;
    const range = BlockSelection.between(tr.doc, tail, next.pos);
    const around = range?.units.find(
      (u) => u.pos <= next.pos && placeBelow(tr, u) > next.pos,
    );
    // Going back, a block counts as one step, whatever is inside it.
    const to = tip > tail && around ? around.pos : next.pos;
    const selection = BlockSelection.between(tr.doc, tail, to);
    if (selection) tr.setSelection(selection);
    return true;
  });

/** Mod+A: the text of the block, then the block, then the whole page. */
export const selectMore = step((tr, state) => {
  const all = unitsOf(pageOf(tr.doc)).map((u) => u.pos);
  if (isWhole(state)) return select(tr, all);
  const { $from, $to } = state.selection;
  const unit = unitAround($from);
  if (!unit) return select(tr, all);
  const { parent } = $from;
  const hasAll =
    !$from.sameParent($to) ||
    ($from.parentOffset === 0 && $to.parentOffset === parent.content.size);
  if (parent.isTextblock && !hasAll) {
    tr.setSelection(TextSelection.create(tr.doc, $from.start(), $from.end()));
    return true;
  }
  return select(
    tr,
    chosenUnits(state).map((u) => u.pos),
  );
});

/** Enter writes in the selected block, or below one without text. */
export const edit = step((tr, state) => {
  const last = wholeUnits(state).at(-1);
  if (!last) return false;
  if (lineOf(last)) tr.setSelection(caretIn(tr.doc, last));
  else addLine(tr, last, "below");
  return true;
});

/** An empty block next to another one, with the caret in it. A line of a list gets
    another line, and other blocks a line of text. */
export function addLine(tr: Transaction, unit: Unit, side: "above" | "below") {
  const { nodes } = tr.doc.type.schema;
  const indent = indentOf(tr.doc, unit) || null;
  const list = tr.doc.resolve(unit.pos).parent;
  const blockId = newBlockId();
  const block = isItem(unit.node)
    ? list.type.create(
        { ...list.attrs, blockId: null },
        unit.node.type.create({ blockId }, nodes.paragraph.create()),
      )
    : nodes.paragraph.create({ indent, blockId });
  insertBlocks(tr, side === "above" ? unit.pos : placeBelow(tr, unit), [block]);
  const added = unitById(tr.doc, blockId);
  if (added) tr.setSelection(caretIn(tr.doc, added));
}

/** Deletes the selected blocks, or the one with the caret. */
export const removeChosen = step((tr, state) => {
  const units = chosenUnits(state);
  if (units.length === 0) return false;
  removeUnits(tr, units);
  tr.setSelection(caretNear(tr.doc, units[0].pos, isOpenIn(state)));
  return true;
});

/** Copies the selected blocks, or the one with the caret, to below them. */
export const duplicate = step((tr, state) => {
  const units = chosenUnits(state);
  if (units.length === 0) return false;
  const { selection } = state;
  const ids = duplicateUnits(tr, units);
  const copy = ids.length === 1 ? unitById(tr.doc, ids[0]) : null;
  const line = copy && lineOf(copy);
  // The caret goes along to the same letter of the copy.
  if (line && selection instanceof TextSelection)
    tr.setSelection(
      caretAt(
        tr.doc,
        line.pos +
          1 +
          Math.min(selection.$head.parentOffset, line.node.content.size),
      ),
    );
  else selectIds(tr, ids);
  return true;
});

const onChosen = (change: (tr: Transaction, units: Unit[]) => void) =>
  step((tr, state) => {
    const units = chosenUnits(state);
    if (units.length === 0) return false;
    keepSelection(tr, () => change(tr, units));
    return true;
  });

export const indent = onChosen(indentUnits);
export const outdent = onChosen(outdentUnits);
export const moveUp = onChosen((tr, units) => moveBy(tr, units, -1));
export const moveDown = onChosen((tr, units) => moveBy(tr, units, 1));

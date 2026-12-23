import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { tellProblem, tellWarning } from "../../../../drive/tell";
import { fileActions } from "../../../../useFiles";
import { settledCopy } from "../together/suggesting/copies";
import type { OpenPage } from "../types";
import { newUndoStep } from "./keys/step";
import { moveIn, nameUnit, removeUnits, replaceUnit } from "./model/changes";
import { canTurn } from "./model/convert";
import { rootsOf } from "./model/nest";
import {
  followersOf,
  indentOf,
  insideOf,
  lineOf,
  outerOf,
  type Unit,
  unitById,
} from "./model/units";
import { chosenUnits, selectIds } from "./select/chosen";

/* Turning blocks into pages inside this one, as in Notion: the words become the title,
   and what is inside or below them becomes the page. What stays here is a line that
   opens it. Undo brings the blocks back and leaves the new page where it is, because
   someone may have written in it by then. */

/** The longest title a file can have. */
const LONGEST = 300;

interface Family {
  unit: Unit;
  below: Unit[];
}
const familyOf = (doc: Node, unit: Unit): Family => ({
  unit,
  below: followersOf(doc, unit),
});
const nodesOf = ({ unit, below }: Family) =>
  [unit, ...below].map((u) => u.node);

const wordsOf = (line: Node | undefined) =>
  line?.textBetween(0, line.content.size, " ", (leaf) =>
    leaf.type.name === "hardBreak" ? " " : (leaf.attrs.label ?? ""),
  ) ?? "";

/** The new page for a block, with everything that belongs to it. */
function pageFrom(doc: Node, { unit, below }: Family) {
  const line = lineOf(unit)?.node;
  const title = wordsOf(line);
  const { paragraph } = doc.type.schema.nodes;
  const step = -indentOf(doc, unit) - 1;
  // The lists around the lines of a list, each once.
  const outer = new Map(
    below.map((u) => [outerOf(doc, u).pos, outerOf(doc, u)]),
  );
  const body = [
    // Words that do not fit in a title are still in the page.
    ...(line && title.length > LONGEST
      ? [paragraph.create(null, line.content)]
      : []),
    ...insideOf(unit),
    ...[...outer.values()].map(({ node }) => moveIn(node, step)),
  ];
  const content = body.length > 0 ? body : [paragraph.create()];
  return {
    title,
    doc: doc.type.create(null, content.map(settledCopy)).toJSON(),
  };
}

/** Puts the line that opens the page in place of the block. False when someone wrote in
    the block since, whose words are not in the new page. */
function swap(editor: Editor, id: string, was: Family, fileId: string) {
  const { state, view } = editor;
  const unit = unitById(state.doc, id);
  if (!unit) return false;
  const now = familyOf(state.doc, unit);
  const [before, after] = [nodesOf(was), nodesOf(now)];
  if (before.length !== after.length || before.some((n, i) => !n.eq(after[i])))
    return false;
  const { tr } = state;
  const link = state.schema.nodes.pageLink.create({ id: fileId, blockId: id });
  if (now.below.length > 0) removeUnits(tr, now.below);
  replaceUnit(tr, unit, [moveIn(link, indentOf(state.doc, unit))]);
  selectIds(tr, [id]);
  newUndoStep(state);
  view.dispatch(tr);
  newUndoStep(state);
  return true;
}

export async function turnIntoPages(editor: Editor, page: OpenPage) {
  const { tr } = editor.state;
  const ids = rootsOf(tr, chosenUnits(editor.state).filter(canTurn)).map((u) =>
    nameUnit(tr, u),
  );
  if (tr.docChanged) editor.view.dispatch(tr);
  try {
    for (const id of ids) {
      const { doc } = editor.state;
      const unit = unitById(doc, id);
      if (!unit) continue;
      const family = familyOf(doc, unit);
      const file = await fileActions.create({
        kind: "page",
        parentId: page.id,
        ...pageFrom(doc, family),
      });
      if (editor.isDestroyed) return;
      if (swap(editor, id, family, file.id)) continue;
      await fileActions.trash(file.id);
      tellWarning("Someone was writing there. Try again.");
    }
  } catch (err) {
    tellProblem(err);
  }
}

/** The line for it, in the menu of a block and after "/turn". */
export const INTO_PAGE = {
  key: "page",
  label: "Page",
  icon: "fileText" as const,
  aliases: ["subpage"],
  run: (editor: Editor, page: OpenPage) => void turnIntoPages(editor, page),
};

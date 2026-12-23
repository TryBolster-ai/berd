import type { Command, EditorState } from "@tiptap/pm/state";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isOpenIn } from "../looks/openToggles";
import { caretAt, lastLine } from "../model/lines";
import {
  endOf,
  lineOf,
  pageOf,
  type Unit,
  unitAround,
  unitsOf,
} from "../model/units";
import { step } from "./step";

/* Getting out of the last block of a page. Nothing is added below it until someone goes
   there, because opening a page must not change it. */

/** An empty line at the end of the page, with the caret in it. Uses the one that is
    there. */
export const writeBelow = step((tr) => {
  const last = unitsOf(pageOf(tr.doc)).at(-1);
  const isBlank =
    last?.node.type.name === "paragraph" && last.node.content.size === 0;
  if (!isBlank)
    tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(caretAt(tr.doc, tr.doc.content.size - 1));
  return true;
});

const isPlainText = ({ node }: Unit) => node.type.name === "paragraph";

/** Whether there is nothing to go to below, and the page does not end in text. */
function isAtEnd(
  state: EditorState,
  view: EditorView | undefined,
  key: string,
) {
  const { doc, selection } = state;
  const last = unitsOf(pageOf(doc)).at(-1);
  if (!last || isPlainText(last)) return false;
  if (selection instanceof NodeSelection)
    return selection.to >= endOf(last) - 1;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $head } = selection;
  const edge =
    key === "down" ? view?.endOfTextblock("down") : isAtLineEnd($head);
  if (edge === false) return false;
  // In a table or beside another column there may still be something below.
  const line = lastLine(last, isOpenIn(state));
  if (line) return line.pos === $head.before();
  const unit = unitAround($head);
  return Boolean(unit && !lineOf(unit) && endOf(unit) >= endOf(last));
}
const isAtLineEnd = ($head: TextSelection["$head"]) =>
  $head.parentOffset === $head.parent.content.size;

const outBelow =
  (key: "down" | "right"): Command =>
  (state, dispatch, view) =>
    isAtEnd(state, view, key) ? writeBelow(state, dispatch, view) : false;

export const arrowDown = outBelow("down");
export const arrowRight = outBelow("right");

/** From the first line up to the page's title, which is above the text and not in it. */
export const arrowUp: Command = (state, dispatch, view) => {
  const { selection } = state;
  if (!view || !(selection instanceof TextSelection) || !selection.empty)
    return false;
  // The line that nothing is above, however deep in a list it is.
  const { $head } = selection;
  for (let d = 0; d < $head.depth; d++) if ($head.index(d) > 0) return false;
  if (!view.endOfTextblock("up")) return false;
  const title = view.dom
    .closest(".b-page-sheet")
    ?.querySelector<HTMLElement>(".b-page-title");
  if (!title) return false;
  if (dispatch) title.focus();
  return true;
};

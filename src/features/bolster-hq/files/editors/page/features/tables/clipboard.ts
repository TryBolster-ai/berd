import { Fragment, Slice } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { step } from "../blocks/keys/step";
import { cellsIn, lineIn, putCells } from "./model/paste";
import { chosenArea } from "./model/grid";
import { tabbed, textOfCells } from "./model/words";

/**
 * Copying cells from and to Excel, Sheets and other tables. Both read the HTML of a
 * table, and programs that only take text get tabs between the cells.
 *
 * Pasting never makes a table in a table and never takes a cell apart.
 */
export const cellClipboard = () =>
  new Plugin({
    props: {
      // Selected cells are copied as rows without their table. With it they stay cells,
      // in a table as well as in the text of a page.
      transformPasted: (slice, view) => {
        const { content } = slice;
        return content.firstChild?.type.spec.tableRole === "row"
          ? new Slice(
              Fragment.from(
                view.state.schema.nodes.table.create(null, content),
              ),
              0,
              0,
            )
          : slice;
      },
      clipboardTextSerializer: (_slice, view) => {
        const area = chosenArea(view.state);
        // An empty answer leaves it to the page, which copies Markdown.
        return area && view.state.selection instanceof CellSelection
          ? tabbed(textOfCells(area.table, area.rows, area.columns))
          : "";
      },
      handlePaste(view, _event, slice) {
        const area = chosenArea(view.state);
        if (!area || slice.size === 0) return false;
        const cells = cellsIn(slice);
        if (cells)
          return step((tr) => {
            putCells(tr, area.table, area, cells);
            return true;
          })(view.state, view.dispatch, view);
        const line = lineIn(slice, view.state.schema);
        const isMany = view.state.selection instanceof CellSelection;
        if (isMany)
          return step((tr) => {
            putCells(tr, area.table, area, [[line ?? inlineOf(slice)]]);
            return true;
          })(view.state, view.dispatch, view);
        if (!line) return false;
        view.dispatch(
          view.state.tr
            .replaceSelection(new Slice(line, 0, 0))
            .scrollIntoView()
            .setMeta("paste", true),
        );
        return true;
      },
    },
  });

/** The words of a slice that is one paragraph, or part of one. */
const inlineOf = (slice: Slice): Fragment => {
  let { content } = slice;
  while (content.firstChild && !content.firstChild.isInline)
    content = content.firstChild.content;
  return content;
};

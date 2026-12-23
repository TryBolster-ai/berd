import { type Editor, Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import type { Command } from "@tiptap/pm/state";
import type { PageFeature } from "../types";
import { cellClipboard } from "./clipboard";
import { enterCell, leaveSelection, selectMore } from "./keys";
import { LastArea } from "./lastArea";
import { tableEntries } from "./menu/tableEntries";
import { TableOverlay } from "./Overlay";
import { putTable } from "./putTable";
import { typeOver } from "./typeOver";
import { tableView } from "./view/TableView";
import "./view/table.css";

const run = (editor: Editor, command: Command) => () =>
  command(editor.state, editor.view.dispatch, editor.view);

/** Before the keys of blocks, which would leave the cell or take the whole block. */
const TableKeys = Extension.create({
  name: "pageTables",
  priority: 160,
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => run(editor, leaveSelection)() || run(editor, enterCell)(),
      Escape: run(editor, leaveSelection),
      "Mod-a": run(editor, selectMore),
    };
  },
  addProseMirrorPlugins: () => [cellClipboard(), typeOver()],
});

/** Plain tables, as in a document: text in rows and columns. A table whose rows are
    pages with their own fields is a database. */
export const tables: PageFeature[] = [
  {
    extend: {
      table: (extension) =>
        extension
          // Columns are resized with handles of our own, which also work by touch.
          .configure({ resizable: false })
          .extend({
            addNodeView:
              () =>
              ({ node, editor }: { node: Node; editor: Editor }) =>
                tableView(node, editor),
          }),
    },
    extensions: (page) => (page.readOnly ? [] : [TableKeys, LastArea]),
    slash: [
      {
        key: "table",
        label: "Table",
        detail: "Rows and columns of text",
        icon: "table",
        group: "Basic",
        aliases: ["simple table", "grid", "cells", "spreadsheet"],
        run: putTable,
      },
    ],
    blockMenu: tableEntries,
    Overlay: TableOverlay,
  },
];

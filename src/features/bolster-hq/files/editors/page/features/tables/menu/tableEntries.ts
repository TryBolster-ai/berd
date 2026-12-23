import type { Editor } from "@tiptap/core";
import { tellDone, tellProblem } from "../../../../../drive/tell";
import type { MenuEntry } from "../../../../../ui/Menu";
import type { BlockAt } from "../../types";
import { setWidths, widthsOf } from "../model/change";
import {
  type Axis,
  columnsOf,
  hasHeaderColumn,
  hasHeaderRow,
  rowsOf,
  type TableAt,
} from "../model/grid";
import { tabbed, textOfCells } from "../model/words";
import { changeTable } from "../step";
import { toDatabase } from "../toDatabase";
import { areaIn } from "../lastArea";
import { lineActions } from "./lineActions";

/** Whether the first row or column stands out. Its cells stay what they are, because a
    table in Markdown always has a first row that names the columns. */
export const setHeader = (
  editor: Editor,
  id: string,
  axis: Axis,
  isOn: boolean,
) =>
  changeTable(editor, id, (tr, table) => {
    tr.setNodeMarkup(table.pos, undefined, {
      ...table.node.attrs,
      [axis === "row" ? "headerRow" : "headerColumn"]: isOn,
    });
  });

const everything = (table: TableAt) =>
  tabbed(
    textOfCells(
      table,
      { from: 0, to: rowsOf(table) - 1 },
      { from: 0, to: columnsOf(table) - 1 },
    ),
  );

/**
 * What the menu of a block says for a table. With the caret in a cell it also has what
 * the handles of its row and column offer, so that everything can be done with the
 * keyboard.
 */
export function tableEntries({
  editor,
  page,
  node,
  pos,
}: BlockAt): MenuEntry[] {
  if (node.type.name !== "table") return [];
  const table = { node, pos };
  const id: string = node.attrs.blockId;
  const [row, column] = [hasHeaderRow(table), hasHeaderColumn(table)];
  const isInside = areaIn(editor)?.table.node.attrs.blockId === id;
  const lines = (axis: Axis): MenuEntry[] =>
    lineActions(editor, axis).flatMap((group, i) => [
      ...(i ? (["line"] as const) : []),
      ...group.map(
        ({ run, ...entry }): MenuEntry => ({ ...entry, onSelect: run }),
      ),
    ]);
  return [
    ...(isInside
      ? [
          { label: "Row", icon: "listBullet", items: lines("row") } as const,
          { label: "Column", icon: "table", items: lines("column") } as const,
        ]
      : []),
    {
      label: "Header row",
      icon: "heading",
      checked: row,
      onSelect: () => setHeader(editor, id, "row", !row),
    },
    {
      label: "Header column",
      icon: "heading",
      checked: column,
      onSelect: () => setHeader(editor, id, "column", !column),
    },
    {
      label: "Fit to page",
      icon: "expand",
      disabled: widthsOf(table).every((w) => w === null),
      onSelect: () =>
        changeTable(editor, id, (tr, at) =>
          setWidths(
            tr,
            at,
            widthsOf(at).map(() => null),
          ),
        ),
    },
    {
      label: "Copy for a spreadsheet",
      icon: "copy",
      onSelect: () =>
        navigator.clipboard
          .writeText(everything(table))
          .then(() => tellDone("Copied"), tellProblem),
    },
    {
      label: "Turn into a database",
      icon: "database",
      onSelect: () => void toDatabase(editor, page, id),
    },
  ];
}

import type { Editor } from "@tiptap/core";
import type { FaIconName } from "../../../../../../components/FaIcon";
import {
  clearCells,
  deleteLines,
  duplicateLines,
  insertLines,
  moveLines,
  reorderRows,
  type TableChange,
} from "../model/change";
import {
  type Axis,
  countOf,
  type Lines,
  type Span,
  type TableAt,
} from "../model/grid";
import { sortedBy } from "../model/sort";
import { areaIn } from "../lastArea";
import { andShow, changeTable } from "../step";

/* What can be done with the selected rows or columns. The same lines are in the menu of
   a handle and in the menu of the whole table, which the keyboard can open. */

export interface LineAction {
  label: string;
  icon: FaIconName;
  danger?: boolean;
  disabled?: boolean;
  run: () => void;
}

export interface Chosen {
  id: string;
  table: TableAt;
  lines: Lines;
  rows: Span;
  columns: Span;
}

/** What is selected, as whole rows or columns. */
export function chosenLines(editor: Editor, axis: Axis): Chosen | null {
  const area = areaIn(editor);
  if (!area) return null;
  const { table } = area;
  const own = axis === "row" ? area.rows : area.columns;
  const all = (other: Axis): Span => ({
    from: 0,
    to: countOf(table, other) - 1,
  });
  return {
    id: table.node.attrs.blockId,
    table,
    lines: { axis, ...own },
    rows: axis === "row" ? own : all("row"),
    columns: axis === "column" ? own : all("column"),
  };
}

/** In groups, with a line between them. */
export function lineActions(editor: Editor, axis: Axis): LineAction[][] {
  const chosen = chosenLines(editor, axis);
  if (!chosen) return [];
  const { id, table, lines } = chosen;
  const size = lines.to - lines.from + 1;
  const isRow = axis === "row";
  // Read again when it is done, because others may have added rows since.
  const change = (work: (now: Chosen) => [TableChange, Lines?]) => () => {
    const now = chosenLines(editor, axis);
    if (now?.id !== id) return;
    const [how, after] = work(now);
    changeTable(editor, id, after ? andShow(how, id, after) : how);
  };
  const insert = (side: 0 | 1) =>
    change(({ lines: { from, to } }) => {
      const before = side ? to + 1 : from;
      return [
        (tr, at) => insertLines(tr, at, axis, before),
        { axis, from: before, to: before },
      ];
    });
  const move = (by: -1 | 1) =>
    change(({ lines: now }) => [
      (tr, at) => moveLines(tr, at, now, by < 0 ? now.from - 1 : now.to + 2),
      { axis, from: now.from + by, to: now.to + by },
    ]);
  const sort = (down: boolean) =>
    change(({ lines: { from: column } }) => [
      (tr, at) => {
        const { from, order } = sortedBy(at, column, down);
        return reorderRows(tr, at, from, order);
      },
      { axis, from: column, to: column },
    ]);
  const many = size > 1 ? ` ${size} ${isRow ? "rows" : "columns"}` : "";
  return [
    [
      {
        label: isRow ? "Insert above" : "Insert left",
        icon: "plus",
        run: insert(0),
      },
      {
        label: isRow ? "Insert below" : "Insert right",
        icon: "plus",
        run: insert(1),
      },
    ],
    ...(isRow || size > 1
      ? []
      : [
          [
            { label: "Sort A to Z", icon: "sort", run: sort(false) },
            { label: "Sort Z to A", icon: "sort", run: sort(true) },
          ] satisfies LineAction[],
        ]),
    [
      {
        label: isRow ? "Move up" : "Move left",
        icon: isRow ? "arrowUp" : "arrowLeft",
        disabled: lines.from === 0,
        run: move(-1),
      },
      {
        label: isRow ? "Move down" : "Move right",
        icon: isRow ? "arrowDown" : "arrowRight",
        disabled: lines.to >= countOf(table, axis) - 1,
        run: move(1),
      },
    ],
    [
      {
        label: `Duplicate${many}`,
        icon: "copy",
        run: change(({ lines: now }) => [
          (tr, at) => duplicateLines(tr, at, now),
          { axis, from: now.to + 1, to: now.to + size },
        ]),
      },
      {
        label: "Clear",
        icon: "x",
        run: change((now) => [
          (tr, at) => clearCells(tr, at, now.rows, now.columns),
          now.lines,
        ]),
      },
      {
        label: `Delete${many}`,
        icon: "trash",
        danger: true,
        run: change(({ lines: now }) => [(tr, at) => deleteLines(tr, at, now)]),
      },
    ],
  ];
}

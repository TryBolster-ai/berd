import type { Editor, JSONContent } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { caretIn } from "../editors/page/features/tables/caret";
import {
  deleteLines,
  duplicateLines,
  insertColumns,
  insertRows,
  isBlank,
  moveLines,
  reorderRows,
  setWidths,
  type TableChange,
  widthsOf,
} from "../editors/page/features/tables/model/change";
import {
  columnsOf,
  type Lines,
  rowsOf,
  selectLines,
  type Spot,
  tableAround,
  type TableAt,
  tableById,
} from "../editors/page/features/tables/model/grid";
import { numberIn, sortedBy } from "../editors/page/features/tables/model/sort";
import {
  tabbed,
  textOfCells,
} from "../editors/page/features/tables/model/words";
import { changeTable } from "../editors/page/features/tables/step";
import { open, press, type } from "./blocksPage";

/* Tables are drawn as "a b | c d": cells with a space between them, rows with a bar.
   A dot is an empty cell. */

const ID = "the-table";
function openTable(drawn: string, shared?: Y.Doc) {
  const editor = open("", shared);
  const rows = drawn.split("|").map((r) => r.trim().split(/\s+/));
  const table: JSONContent = {
    type: "table",
    attrs: { blockId: ID },
    content: rows.map((cells, row) => ({
      type: "tableRow",
      content: cells.map((text) => ({
        type: row === 0 ? "tableHeader" : "tableCell",
        content: [
          {
            type: "paragraph",
            content: text === "." ? [] : [{ type: "text", text }],
          },
        ],
      })),
    })),
  };
  editor.commands.setContent(
    { type: "doc", content: [table, { type: "paragraph" }] },
    { errorOnInvalidContent: true },
  );
  return editor;
}

const tableOf = (editor: Editor): TableAt => {
  const table = tableById(editor.state.doc, ID);
  if (!table) throw new Error("The table is gone");
  return table;
};
function drawn(editor: Editor) {
  const table = tableOf(editor);
  return textOfCells(
    table,
    { from: 0, to: rowsOf(table) - 1 },
    { from: 0, to: columnsOf(table) - 1 },
  )
    .map((r) => r.map((c) => c || ".").join(" "))
    .join(" | ");
}
const putCaret = (editor: Editor, row: number, column: number) =>
  editor.view.dispatch(
    editor.state.tr.setSelection(
      caretIn(editor.state.doc, tableOf(editor), { row, column }),
    ),
  );
const select = (editor: Editor, lines: Lines) =>
  editor.view.dispatch(
    editor.state.tr.setSelection(
      selectLines(editor.state.doc, tableOf(editor), lines),
    ),
  );
const caret = (editor: Editor): Spot | null =>
  tableAround(editor.state.selection.$from)?.spot ?? null;
/** Pastes as a browser does. */
function paste(editor: Editor, html: string, plain = "") {
  const event = new Event("paste") as ClipboardEvent;
  return html
    ? editor.view.pasteHTML(html, event)
    : editor.view.pasteText(plain, event);
}
const change = (editor: Editor, how: TableChange) =>
  changeTable(editor, ID, how);

describe("rows and columns", () => {
  const letters = () => openTable("a b c | 1 2 3 | 4 5 6");

  it("are added, moved, copied and deleted", () => {
    const editor = letters();
    change(editor, (tr, t) => insertRows(tr, t, 3));
    expect(drawn(editor)).toBe("a b c | 1 2 3 | 4 5 6 | . . .");
    change(editor, (tr, t) =>
      moveLines(tr, t, { axis: "row", from: 2, to: 2 }, 1),
    );
    expect(drawn(editor)).toBe("a b c | 4 5 6 | 1 2 3 | . . .");
    change(editor, (tr, t) =>
      moveLines(tr, t, { axis: "column", from: 0, to: 1 }, 3),
    );
    expect(drawn(editor)).toBe("c a b | 6 4 5 | 3 1 2 | . . .");
    change(editor, (tr, t) =>
      duplicateLines(tr, t, { axis: "column", from: 1, to: 1 }),
    );
    expect(drawn(editor)).toBe("c a a b | 6 4 4 5 | 3 1 1 2 | . . . .");
    change(editor, (tr, t) =>
      deleteLines(tr, t, { axis: "column", from: 1, to: 2 }),
    );
    change(editor, (tr, t) =>
      deleteLines(tr, t, { axis: "row", from: 2, to: 3 }),
    );
    expect(drawn(editor)).toBe("c b | 6 5");
  });

  it("keep the first row as the one with the headers", () => {
    const editor = letters();
    change(editor, (tr, t) =>
      moveLines(tr, t, { axis: "row", from: 0, to: 0 }, 3),
    );
    const kinds = tableOf(editor).node.children.map(
      (r) => r.firstChild?.type.name,
    );
    expect(kinds).toEqual(["tableHeader", "tableCell", "tableCell"]);
  });

  it("are gone with the table when the last one is deleted, and come back", () => {
    const editor = letters();
    putCaret(editor, 1, 1);
    change(editor, (tr, t) =>
      deleteLines(tr, t, { axis: "row", from: 0, to: 2 }),
    );
    expect(tableById(editor.state.doc, ID)).toBeNull();
    editor.commands.undo();
    expect(drawn(editor)).toBe("a b c | 1 2 3 | 4 5 6");
  });

  it("give new columns a width only beside others that have one", () => {
    const editor = letters();
    change(editor, (tr, t) => insertColumns(tr, t, 3));
    expect(widthsOf(tableOf(editor))).toEqual([null, null, null, null]);
    change(editor, (tr, t) => setWidths(tr, t, [100, 100, 100, 100]));
    change(editor, (tr, t) => insertColumns(tr, t, 1));
    expect(widthsOf(tableOf(editor))).toEqual([100, 140, 100, 100, 100]);
  });

  /** The same page at Ben's, who writes while his and Ana's changes are on their way. */
  function withBen(drawing: string) {
    const [here, there] = [new Y.Doc(), new Y.Doc()];
    const ana = openTable(drawing, here);
    Y.applyUpdate(there, Y.encodeStateAsUpdate(here));
    const ben = open("", there);
    const meet = () => {
      Y.applyUpdate(here, Y.encodeStateAsUpdate(there));
      Y.applyUpdate(there, Y.encodeStateAsUpdate(here));
      expect(drawn(ana)).toBe(drawn(ben));
      return drawn(ana);
    };
    return { ana, ben, meet };
  }

  it("move past what someone else writes at that moment", () => {
    const { ana, ben, meet } = withBen("a b c | 1 2 3 | 4 5 6");
    putCaret(ben, 1, 1);
    type(ben, "!");
    change(ana, (tr, t) =>
      moveLines(tr, t, { axis: "column", from: 0, to: 0 }, 3),
    );
    change(ana, (tr, t) =>
      moveLines(tr, t, { axis: "row", from: 2, to: 2 }, 1),
    );
    expect(meet()).toBe("b c a | 5 6 4 | 2! 3 1");
    type(ben, "?");
    expect(drawn(ben)).toContain("2!?");
    ana.commands.undo();
    ana.commands.undo();
    expect(meet()).toBe("a b c | 1 2!? 3 | 4 5 6");
  });

  it("are sorted without touching the rows that stay where they are", () => {
    const { ana, ben, meet } = withBen("n | 1 | 3 | 2 | 4");
    putCaret(ben, 4, 0);
    type(ben, "0");
    change(ana, (tr, t) => {
      const { from, order } = sortedBy(t, 0, false);
      return reorderRows(tr, t, from, order);
    });
    expect(meet()).toBe("n | 1 | 2 | 3 | 40");
    expect(caret(ben)).toEqual({ row: 4, column: 0 });
  });
});

describe("writing in a table", () => {
  it("goes down with Enter and makes a row after the last", () => {
    const editor = openTable("a b | 1 2");
    putCaret(editor, 0, 1);
    press(editor, "Enter");
    expect(caret(editor)).toEqual({ row: 1, column: 1 });
    press(editor, "Enter");
    type(editor, "9");
    expect(drawn(editor)).toBe("a b | 1 2 | . 9");
  });

  it("leaves the table with Enter on an empty last row, which goes", () => {
    const editor = openTable("a b | 1 2 | . .");
    putCaret(editor, 2, 0);
    press(editor, "Enter");
    expect(caret(editor)).toBeNull();
    expect(drawn(editor)).toBe("a b | 1 2");
    type(editor, "x");
    expect(editor.state.doc.lastChild?.textContent).toBe("x");
  });

  it("selects the cell first and then the whole table", () => {
    const editor = openTable("abc b | 1 2");
    putCaret(editor, 0, 0);
    press(editor, "Mod-a");
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe("abc");
    press(editor, "Mod-a");
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    press(editor, "Escape");
    expect(caret(editor)).toEqual({ row: 0, column: 0 });
    expect(editor.state.selection.empty).toBe(true);
  });
});

describe("copy and paste", () => {
  it("puts cells of a spreadsheet from the caret on, and makes room", () => {
    const editor = openTable("a b | 1 2");
    putCaret(editor, 1, 1);
    paste(
      editor,
      "<table><tr><td>x</td><td>y</td></tr><tr><td>z</td><td></td></tr></table>",
    );
    expect(drawn(editor)).toBe("a b . | 1 x y | . z .");
    editor.commands.undo();
    expect(drawn(editor)).toBe("a b | 1 2");
  });

  it("fills all selected cells with one", () => {
    const editor = openTable("a b | 1 2 | 3 4");
    select(editor, { axis: "column", from: 1, to: 1 });
    paste(editor, "<p>same</p>");
    expect(drawn(editor)).toBe("a same | 1 same | 3 same");
  });

  it("keeps several paragraphs in one cell", () => {
    const editor = openTable("a b | . 2");
    putCaret(editor, 1, 0);
    paste(editor, "<p>one</p><ul><li>two</li></ul>");
    const table = tableOf(editor);
    expect(rowsOf(table)).toBe(2);
    expect(textOfCells(table, { from: 1, to: 1 }, { from: 0, to: 0 })).toEqual([
      ["one\ntwo"],
    ]);
  });

  it("gives other programs tabs, and quotes a cell with a line break", () => {
    expect(
      tabbed([
        ["a", "one\ntwo"],
        ["b", "c"],
      ]),
    ).toBe('a\t"one\ntwo"\nb\tc');
  });

  it("copies rows as cells, so that they are a table in the text too", () => {
    const editor = openTable("a b | 1 2");
    select(editor, { axis: "row", from: 1, to: 1 });
    const { view, state } = editor;
    const { dom, text } = view.serializeForClipboard(state.selection.content());
    expect(text).toBe("1\t2");
    editor.commands.setTextSelection(state.doc.content.size - 1);
    paste(editor, dom.innerHTML);
    const tables = editor.state.doc.children.filter(
      (n) => n.type.name === "table",
    );
    expect(tables.map((t) => t.textContent)).toEqual(["ab12", "12"]);
  });
});

describe("sorting", () => {
  const sort = (drawing: string, column: number, down = false) => {
    const editor = openTable(drawing);
    change(editor, (tr, t) => {
      const { from, order } = sortedBy(t, column, down);
      return reorderRows(tr, t, from, order);
    });
    return drawn(editor);
  };

  it("knows numbers from words and leaves the headers on top", () => {
    expect(sort("n v | 10 a | 9 b | $1,000 c", 0)).toBe(
      "n v | 9 b | 10 a | $1,000 c",
    );
    expect(sort("n v | b2 1 | B10 2 | a 3", 0)).toBe(
      "n v | a 3 | b2 1 | B10 2",
    );
  });

  it("keeps empty cells last both ways", () => {
    expect(sort("n | . | 1 | 2", 0)).toBe("n | 1 | 2 | .");
    expect(sort("n | . | 1 | 2", 0, true)).toBe("n | 2 | 1 | .");
  });

  it("reads amounts as people write them", () => {
    expect(
      ["$1,200.50", "45 %", "(300)", "-7", "3 rooms", ""].map(numberIn),
    ).toEqual([1200.5, 45, -300, -7, null, null]);
  });
});

it("a row counts as blank only when all of it is", () => {
  const editor = openTable("a b | . . | . 1");
  const isEmpty = (row: number) =>
    isBlank(tableOf(editor), { axis: "row", from: row, to: row });
  expect([isEmpty(1), isEmpty(2)]).toEqual([true, false]);
});

it("typing over selected cells empties them and goes on in the first", () => {
  const editor = openTable("a b c | 1 2 3 | 4 5 6");
  select(editor, { axis: "column", from: 0, to: 1 });
  type(editor, "new");
  expect(drawn(editor)).toBe("new . c | . . 3 | . . 6");
  expect(caret(editor)).toEqual({ row: 0, column: 0 });
  press(editor, "Mod-z");
  expect(drawn(editor)).toBe("a b c | 1 2 3 | 4 5 6");
});

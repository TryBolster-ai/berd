import { describe, expect, it } from "vitest";
import type { Column, Find } from "../database/model";
import { copyCells, readCells } from "../database/views/table/clipboard";
import { planClear, planFill, planPaste } from "../database/views/table/paste";
import { boxOf, next, one, step } from "../database/views/table/range";
import { column, columns, row, worldOf } from "./databaseRows";

const find: Find = {
  today: "2026-12-16",
  person: (name) => (name.toLowerCase() === "cleo" ? "cleo" : null),
  row: () => null,
};
const rows = [row("Attic", { budget: 300 }), row("Barn"), row("Cellar")];
const at = (top: number, left: number, bottom = top, right = left) => ({
  top,
  bottom,
  left,
  right,
});
const pick = (...ids: string[]): Column[] => ids.map(column);
const paste = (text: string, box: ReturnType<typeof at>, into = columns) => {
  const copied = readCells(text, "");
  if (!copied) throw new Error("Nothing was copied");
  return planPaste(copied, { rows, columns: into, at: box, find });
};

describe("pasting from a spreadsheet", () => {
  it("reads each cell as its column needs it and goes on in new rows", () => {
    const into = pick("title", "budget", "day", "lead");
    const plan = paste(
      "Roof\t$1,200.50\t2026-12-24\tCleo\nShed\t90\tDec 25, 2026\t\n",
      at(2, 0),
      into,
    );
    expect(plan.edits).toEqual([
      {
        id: "Cellar",
        title: "Roof",
        values: {
          budget: 1200.5,
          day: { start: "2026-12-24" },
          lead: ["cleo"],
        },
      },
    ]);
    expect(plan.made).toEqual([
      {
        title: "Shed",
        values: { budget: 90, day: { start: "2026-12-25" }, lead: null },
      },
    ]);
    expect(plan.refused).toBe(0);
  });

  it("makes an option once, however many cells have its name", () => {
    const plan = paste("Floor\nfloor\nRoof", at(0, 0), pick("tags"));
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0]).toMatchObject({
      do: "option.add",
      column: "tags",
      option: { name: "Floor" },
    });
    const [first, second, third] = plan.edits.map((e) => e.values?.tags);
    expect(first).toEqual(second);
    expect(third).toEqual(["roof"]);
  });

  it("says how many cells could not take their text, and leaves those alone", () => {
    const plan = paste("a lot\n12", at(0, 0), pick("budget"));
    expect(plan.refused).toBe(1);
    expect(plan.edits).toEqual([{ id: "Barn", values: { budget: 12 } }]);
  });

  it("never writes in a formula", () => {
    const plan = paste("5\t6", at(0, 0), pick("twice", "budget"));
    expect(plan.edits).toEqual([{ id: "Attic", values: { budget: 6 } }]);
  });

  it("fills a larger selection when it fits in it several times", () => {
    const plan = paste("7", at(0, 0, 2, 0), pick("budget"));
    expect(plan.edits.map((e) => e.values?.budget)).toEqual([7, 7, 7]);
    expect(paste("1\n2", at(0, 0, 2, 0), pick("budget")).edits).toHaveLength(2);
  });
});

describe("copying", () => {
  it("gives spreadsheets text and HQ the values themselves", () => {
    const from = row("Attic", { lead: ["ana"], tags: ["wall"], budget: 1200 });
    const of = pick("title", "lead", "tags", "budget");
    const data = copyCells([from], of, worldOf([from]));
    expect(data["text/plain"]).toBe("Attic\tAna\tWall\t$1,200.00");

    const copied = readCells(data["text/plain"], data["text/html"]);
    if (!copied) throw new Error("Nothing was copied");
    const plan = planPaste(copied, { rows, columns: of, at: at(1, 0), find });
    // "Ana" is nobody that `find` knows, so the value came through itself.
    expect(plan.edits).toEqual([
      {
        id: "Barn",
        title: "Attic",
        values: { lead: ["ana"], tags: ["wall"], budget: 1200 },
      },
    ]);
  });

  it("puts names in the page's HTML without letting them be HTML", () => {
    const from = row("x", {}, { title: '<img src="x" onerror="y">' });
    const html = copyCells([from], pick("title"), worldOf([from]))["text/html"];
    const page = new DOMParser().parseFromString(html, "text/html");
    expect(page.querySelector("img")).toBeNull();
    expect(page.querySelector("td")?.textContent).toBe(from.title);
  });
});

describe("filling and clearing", () => {
  const world = worldOf(rows);
  it("repeats the rows it started from", () => {
    const from = [row("a", { budget: 1 }), row("b", { budget: 2 })];
    const edits = planFill(
      from,
      rows,
      pick("budget", "twice"),
      (r, c) => world.value(r, c) as number,
    );
    expect(edits.map((e) => e.values)).toEqual([
      { budget: 1 },
      { budget: 2 },
      { budget: 1 },
    ]);
  });

  it("empties what can be written, and nothing else", () => {
    expect(planClear([rows[0]], pick("title", "budget", "twice"))).toEqual([
      { id: "Attic", title: "", values: { budget: null } },
    ]);
    expect(planClear([rows[0]], pick("twice"))).toEqual([]);
  });
});

describe("the selected cells", () => {
  const sheet = { lines: ["1", "2", "3"], columns: ["a", "b"] };
  const start = one({ line: "2", column: "a" });

  it("grow from where they started, in every direction", () => {
    const wider = step(start, { x: 1 }, sheet, true);
    const up = step(wider, { y: -1 }, sheet, true);
    expect(boxOf(up, sheet)).toEqual(at(0, 0, 1, 1));
    expect(step(up, { y: 1 }, sheet)).toEqual(one({ line: "3", column: "a" }));
  });

  it("stay with their rows when others move those, and go when a row is gone", () => {
    const moved = { ...sheet, lines: ["2", "1", "3"] };
    expect(boxOf(start, moved)).toEqual(at(0, 0));
    expect(boxOf(start, { ...sheet, lines: ["1", "3"] })).toBeNull();
  });

  it("go on in the next row after the last column", () => {
    const last = one({ line: "1", column: "b" });
    expect(next(last, false, sheet)).toEqual(start);
    expect(next(start, true, sheet)).toEqual(last);
  });
});

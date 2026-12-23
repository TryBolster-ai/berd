import { describe, expect, it } from "vitest";
import type { Filter } from "../database/model";
import { withDraft } from "../database/store/mine";
import { placesBefore, rowsOf, valuesForNew } from "../database/store/viewRows";
import { stepIn } from "../database/views/stepRows";
import { linesOf } from "../database/views/table/lines";
import {
  ABOUT,
  columns,
  DATABASE,
  row,
  viewWith,
  worldOf,
} from "./databaseRows";
import { ids } from "./driveFiles";

const rows = [
  row("Attic", { stage: "todo", budget: 300, tags: ["roof"] }),
  row("Barn", { stage: "done", budget: 100, tags: ["roof", "wall"] }),
  row("Cellar", { stage: "todo", budget: 200, lead: ["ben"] }),
];
const world = worldOf(rows);
const show = (
  change: Parameters<typeof viewWith>[0],
  more?: Parameters<typeof rowsOf>[5],
) => rowsOf(DATABASE, rows, viewWith(change), world, ABOUT, more);
const only = (stage: string): Filter => ({
  id: "f",
  all: true,
  of: [{ id: "r", column: "stage", is: "is", value: [stage] }],
});

describe("the rows of a view", () => {
  it("are those that fit the filter, in the order of the sorts", () => {
    const shown = show({
      filter: only("todo"),
      sorts: [{ column: "budget", down: false }],
    });
    expect(ids(shown.rows)).toEqual(["Cellar", "Attic"]);
  });

  it("keep a row that someone just made or is changing", () => {
    const shown = show({ filter: only("todo") }, { stay: new Set(["Barn"]) });
    expect(ids(shown.rows)).toEqual(["Attic", "Barn", "Cellar"]);
  });

  it("are found by what is in their cells, in any order of the words", () => {
    expect(ids(show({}, { search: "wall done" }).rows)).toEqual(["Barn"]);
    expect(ids(show({}, { search: "ben" }).rows)).toEqual(["Cellar"]);
    expect(show({}, { search: "nothing like it" }).rows).toEqual([]);
  });

  it("are in every group they belong to, and first those in none", () => {
    const { groups } = show({ group: { column: "tags", hidden: [] } });
    expect(groups?.map((g) => [g.key, ids(g.rows)])).toEqual([
      ["", ["Cellar"]],
      ["roof", ["Attic", "Barn"]],
      ["wall", ["Barn"]],
    ]);
  });

  it("leave out groups that are hidden and say which", () => {
    const { groups, hiddenGroups } = show({
      group: { column: "stage", hidden: ["done"] },
    });
    expect(groups?.map((g) => g.key)).toEqual(["todo", "doing"]);
    expect(hiddenGroups).toEqual(["done"]);
  });

  it("are listed under their group, unless it is closed", () => {
    const { rows: shown, groups } = show({
      group: { column: "stage", hidden: [], hideEmpty: true },
    });
    const kinds = linesOf(shown, groups, ["done"], true).map((l) => l.key);
    expect(kinds).toEqual([
      "group:todo",
      "todo|Attic",
      "todo|Cellar",
      "add:todo",
      "totals:todo",
      "group:done",
    ]);
  });
});

describe("a new row", () => {
  it("starts with what the filter and its group ask for", () => {
    const view = viewWith({
      filter: only("doing"),
      group: { column: "tags", hidden: [] },
    });
    expect(valuesForNew(view, columns, ABOUT, "wall").values).toEqual({
      stage: "doing",
      tags: ["wall"],
    });
  });

  it("comes between the rows it was made between, also when some are hidden", () => {
    const list = [1, 2, 6].map((position, i) => row(`r${i}`, {}, { position }));
    const places = (before: string | null, count?: number) =>
      placesBefore(list, before, count);
    expect(places("r2")).toEqual({ places: [4], moved: [] });
    expect(places("r2", 3).places).toEqual([3, 4, 5]);
    expect(places("r0").places).toEqual([0.5]);
    expect(places(null, 2)).toEqual({ places: [7, 8], moved: [] });
    expect(placesBefore([], null).places).toEqual([1]);
  });

  it("makes others move on when there is no room between them", () => {
    const list = [3, 3, 3, 9].map((position, i) =>
      row(`r${i}`, {}, { position }),
    );
    expect(placesBefore(list, "r1", 2)).toEqual({
      places: [4, 5],
      moved: [
        { id: "r1", position: 6 },
        { id: "r2", position: 7 },
      ],
    });
  });
});

describe("a row that moves by keyboard", () => {
  const list = ["a", "b", "c", "d"].map((id) => ({ id }));

  it("goes one place up or down, and stays when it is there already", () => {
    expect(stepIn(list, ["b"], -1)).toBe("a");
    expect(stepIn(list, ["b"], 1)).toBe("d");
    expect(stepIn(list, ["c"], 1)).toBeNull();
    expect(stepIn(list, ["a"], -1)).toBeUndefined();
    expect(stepIn(list, ["d"], 1)).toBeUndefined();
  });

  it("takes the others that are selected along", () => {
    expect(stepIn(list, ["b", "c"], -1)).toBe("a");
    expect(stepIn(list, ["b", "c"], 1)).toBeNull();
    expect(stepIn(list, ["gone"], 1)).toBeUndefined();
  });
});

describe("a filter someone tries out", () => {
  it("is theirs until they save it, and can be no filter at all", () => {
    const view = viewWith({ filter: only("done") });
    expect(withDraft(view, undefined)).toEqual({ view, differs: false });
    const mine = withDraft(view, { filter: null });
    expect(mine.view.filter).toBeNull();
    expect(mine.differs).toBe(true);
  });
});

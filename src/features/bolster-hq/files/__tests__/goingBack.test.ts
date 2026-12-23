import { describe, expect, it } from "vitest";
import type { GoingBack } from "../database/api";
import { leftOutSaid } from "../database/store/leftOut";
import { putBackDeed, rowPutBackDeed } from "../panels/history/databaseDeeds";
import {
  changesSaid,
  countsOf,
  howMuch,
  staysSaid,
} from "../panels/history/goBackWords";

/* What people read before and after all of a database goes back to an earlier moment. */

const none = { count: 0, names: [] };
const going = (more: Partial<GoingBack> = {}): GoingBack => ({
  state: "1.1",
  isEmpty: false,
  rows: { changed: none, back: none, gone: none, away: none, placed: 0 },
  templates: 0,
  columns: [],
  settings: [],
  columnOrder: false,
  views: 0,
  stays: { readOnly: 0, moved: 0, lost: 0, columns: [], alone: [] },
  ...more,
});

describe("how much goes back", () => {
  it("counts rows and columns, each once", () => {
    const some = going({
      rows: {
        changed: { count: 8, names: ["Roof"] },
        back: { count: 1, names: ["Shed"] },
        gone: { count: 2, names: ["Garage"] },
        away: none,
        placed: 1,
      },
      columns: [
        { did: "renamed", from: "Cost", to: "Price" },
        { did: "type", name: "Price", from: "text", to: "number" },
      ],
      settings: ["Price"],
      columnOrder: true,
    });
    expect(howMuch(countsOf(some))).toBe("12 rows and 1 column");
    expect(howMuch({ ...countsOf(some), views: 2 })).toBe(
      "12 rows, 1 column and 2 views",
    );
  });

  it("says what there is besides rows and columns", () => {
    expect(howMuch(countsOf(going({ columnOrder: true })))).toBe(
      "the order of the columns",
    );
    // Someone else put back rows that this person cannot see.
    expect(howMuch(countsOf(going()))).toBe("nothing you can see");
  });
});

describe("what goes back", () => {
  it("names a few rows and counts the others", () => {
    const names = ["Roof", "", "Barn"];
    const some = going({
      rows: { ...going().rows, back: { count: 9, names } },
    });
    expect(changesSaid(some)).toEqual([
      { text: "9 rows come back", names: "Roof, Untitled, Barn and 6 more" },
    ]);
  });

  it("says what stays, and why", () => {
    const stays = { ...going().stays, lost: 1, readOnly: 2, columns: ["For"] };
    expect(staysSaid(going({ stays }))).toEqual([
      "1 row was deleted forever and cannot come back",
      "2 rows stay as they are, because you can only look at them",
      "“For” stays as it is: the other database it shows in is not yours to change",
    ]);
    expect(staysSaid(going())).toEqual([]);
  });
});

describe("the entry in the history", () => {
  const before = new Date().toISOString();

  it("is one line for the database, and is about one row on its page", () => {
    expect(putBackDeed({ ...countsOf(going({ views: 1 })), before })).toMatch(
      /^put everything back to how it was today, .+: 1 view$/,
    );
    expect(rowPutBackDeed({ before, cells: [], isThere: true })).toMatch(
      /^put the database back .+, which brought this back$/,
    );
    const title = { from: "Shed", to: "Barn" };
    expect(rowPutBackDeed({ before, cells: [], title })).toMatch(
      /which renamed it to “Barn”$/,
    );
  });
});

describe("a column that got another type", () => {
  it("says what was left out of it for being private", () => {
    const column = { name: "For", type: "relation" } as const;
    expect(leftOutSaid(column, { names: 0, rows: 0 })).toBeNull();
    expect(leftOutSaid(column, { names: 1, rows: 0 })).toBe(
      "1 name was left out of “For”. Not everyone who can open this database may see it.",
    );
    expect(leftOutSaid(column, { names: 0, rows: 2 })).toMatch(
      /looks empty in 2 private rows/,
    );
  });
});

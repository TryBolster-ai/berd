import { describe, expect, it } from "vitest";
import { cleanColumn, type NewColumn } from "../database/model";
import {
  type CellChange,
  cellsDeed,
  columnsDeed,
} from "../panels/history/databaseDeeds";
import { deedOf } from "../panels/history/deeds";
import { valuesToPutBack } from "../panels/history/PutBack";
import { placeForCopy } from "../panels/history/versionActions";
import { specialOf, versionDays } from "../panels/history/versionList";
import type { FileEvent, FileVersion, HqFile } from "../types";

const now = new Date(2026, 11, 23, 15);
const version = (
  seq: number,
  change: Partial<FileVersion> = {},
  hoursAgo = 100 - seq,
): FileVersion => {
  const at = new Date(now.getTime() - hoursAgo * 3_600_000).toISOString();
  return {
    id: `v${seq}`,
    seq,
    kind: "edit",
    name: null,
    authors: ["ana"],
    size: 1,
    restoredFrom: null,
    createdAt: at,
    updatedAt: at,
    ...change,
  };
};
const ids = (versions: FileVersion[], options = {}) =>
  versionDays(versions, { now, ...options }).map(({ day, rows }) => [
    day,
    ...rows.map((row) => row.map((v) => v.id).join("+")),
  ]);

describe("the list of versions", () => {
  it("folds a run of plain edits, but never the newest", () => {
    const versions = [6, 5, 4, 3, 2].map((n) => version(n, {}, 6 - n));
    expect(ids(versions)).toEqual([["Today", "v6", "v5+v4+v3+v2"]]);
  });

  it("keeps apart what someone may look for", () => {
    const versions = [
      version(8, {}, 1),
      version(7, {}, 2),
      version(6, { kind: "agent" }, 3),
      version(5, { name: "Sent" }, 4),
      version(4, {}, 5),
      version(3, {}, 6),
      version(2, {}, 7),
    ];
    expect(ids(versions)).toEqual([
      ["Today", "v8", "v7", "v6", "v5", "v4+v3+v2"],
    ]);
    expect(ids(versions, { onlyNamed: true })).toEqual([["Today", "v5"]]);
  });

  it("starts a new line for each day, by midnight and not by hours", () => {
    const versions = [
      version(3, {}, 14),
      version(2, {}, 16),
      version(1, {}, 60),
    ];
    expect(ids(versions).map(([day]) => day)).toEqual([
      "Today",
      "Yesterday",
      expect.stringContaining("December"),
    ]);
  });

  it("says where a restored version came from", () => {
    const sent = version(1, { name: "Sent" });
    const back = version(2, { kind: "restore", restoredFrom: "v1" });
    expect(specialOf(back, [back, sent])).toBe("Went back to “Sent”");
    expect(specialOf(back, [back])).toBe("Went back");
    expect(specialOf(version(3), [])).toBeNull();
  });
});

const file = (change: Partial<HqFile>) =>
  ({
    id: "f",
    title: "Plan",
    parentId: null,
    access: null,
    everyone: "editor",
    role: "owner",
    ...change,
  }) as HqFile;

describe("what happened to a file", () => {
  const event = (kind: FileEvent["kind"], detail = {}): FileEvent => ({
    id: "e",
    kind,
    detail,
    userId: "ana",
    fileId: "f",
    createdAt: now.toISOString(),
  });
  const say = (e: FileEvent, files = {}) =>
    deedOf(e, files, (id) => id.toUpperCase());

  it("does not name a folder they cannot see", () => {
    const moved = event("moved", { from: "a", to: "b" });
    expect(say(moved, { a: file({ id: "a", title: "Sales" }) })).toBe(
      "moved it from Sales to a folder you cannot open",
    );
    expect(say(event("moved", { from: null, to: "a" }))).toBe(
      "moved it from Files to a folder you cannot open",
    );
  });

  it("puts one change of sharing in one sentence", () => {
    expect(
      say(
        event("shared", {
          access: "private",
          people: { ben: "editor", cleo: "editor", dev: null },
        }),
      ),
    ).toBe("made it private, let BEN and CLEO edit it and took DEV off it");
    expect(say(event("shared", { access: "public", everyone: "viewer" }))).toBe(
      "let everyone view it",
    );
    expect(say(event("shared"))).toBe("shared it");
  });
});

describe("what happened in a database", () => {
  const wanted: NewColumn[] = [
    { id: "price", name: "Price", type: "number" },
    {
      id: "stage",
      name: "Stage",
      type: "select",
      options: [{ id: "o1", name: "Won", color: "green" }],
    },
    { id: "who", name: "Who", type: "person" },
  ];
  const columns = wanted.map(cleanColumn);
  const data = {
    columns,
    names: { person: (id: string) => id.toUpperCase(), file: () => "" },
  };
  const say = (changes: CellChange[], row: string | null = null) =>
    cellsDeed(changes, row, data);

  it("says what a cell said before and what it says now", () => {
    expect(say([{ column: "price", from: 10, to: 12 }], "“Roof”")).toBe(
      "changed “Roof”: Price from “10” to “12”",
    );
    expect(
      say([
        { column: "stage", from: null, to: "o1" },
        { column: "who", from: ["ben"], to: null },
      ]),
    ).toBe("changed Stage to “Won” and Who from “BEN” to nothing");
  });

  it("leaves out what a column can no longer show", () => {
    // The option is gone, the column became a number, and the last was deleted for good.
    expect(
      say([
        { column: "stage", from: "gone", to: "o1" },
        { column: "price", from: "a lot", to: 3 },
        { column: "none", from: 1, to: 2 },
      ]),
    ).toBe("changed Stage to “Won”, Price to “3” and a column that is gone");
  });

  it("puts back only what says something else now, in columns that are there", () => {
    const row = file({ props: { values: { price: 12, stage: "o1" } } });
    expect(
      valuesToPutBack(
        [
          { column: "price", from: 10, to: 12 },
          { column: "stage", from: "o1", to: null },
          { column: "none", from: 1, to: 2 },
          { column: "who", from: null, to: ["ben"] },
        ],
        row,
        columns,
      ),
    ).toEqual({ price: 10 });
  });

  it("puts everything about the columns in one sentence", () => {
    expect(
      columnsDeed([
        { did: "added", name: "Due" },
        { did: "added", name: "Who" },
        { did: "type", name: "Cost", from: "number", to: "text" },
      ]),
    ).toBe(
      "added the columns “Due” and “Who” and turned “Cost” from number into text",
    );
  });
});

describe("where the copy of a version goes", () => {
  const folder = file({ id: "folder", everyone: null });
  it("stays with the file when it can", () => {
    const inside = file({ parentId: "folder", everyone: null });
    expect(placeForCopy(inside, { folder })).toEqual({
      parentId: "folder",
      access: null,
    });
  });

  it("is never for more people than the file was", () => {
    const theirs = { ...folder, role: "viewer" as const };
    const inside = file({ parentId: "folder", everyone: null });
    expect(placeForCopy(inside, { folder: theirs })).toEqual({
      parentId: null,
      access: "private",
    });
    // Nobody would find it in the trash.
    expect(
      placeForCopy(inside, { folder: { ...folder, trashed: true } as HqFile })
        .parentId,
    ).toBeNull();
    expect(placeForCopy(file({ access: "private" }), {}).access).toBe(
      "private",
    );
    expect(placeForCopy(file({}), {})).toEqual({
      parentId: null,
      access: null,
    });
  });
});

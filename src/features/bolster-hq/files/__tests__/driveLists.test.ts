import { describe, expect, it } from "vitest";
import { changedSince, fitsFilters, NO_FILTERS } from "../drive/filters";
import { paperLines } from "../drive/paper";
import { filesAt, filesInFolder, placeOf } from "../drive/places";
import { firstSort, nextSort, sortFiles } from "../drive/sorting";
import { isWithin, shownIn, topOnly, treeRows } from "../drive/tree";
import { shortDate } from "../drive/when";
import { byId, fileWith, ids } from "./driveFiles";

const files = byId(
  fileWith({ id: "marketing", kind: "folder", position: 2 }),
  fileWith({ id: "ads", kind: "folder", parentId: "marketing" }),
  fileWith({ id: "logo", kind: "image", parentId: "marketing" }),
  fileWith({ id: "handbook", position: 1, starredAt: "2026-12-02" }),
  fileWith({ id: "holidays", parentId: "handbook", openedAt: "2026-12-03" }),
  fileWith({ id: "diary", ownerId: "ana", everyone: null }),
  fileWith({ id: "review", ownerId: "cleo", everyone: null }),
  fileWith({ id: "salaries", onlyAsAdmin: true, everyone: null }),
  fileWith({
    id: "old",
    kind: "folder",
    trashed: true,
    trashedAt: "2026-12-04",
  }),
  fileWith({ id: "older", parentId: "old", trashed: true }),
);
const at = (place: Parameters<typeof filesAt>[0], shared: string[] = []) =>
  ids(filesAt(place, files, { me: "ana", shared: new Set(shared) })).sort();

describe("the lists of the Drive", () => {
  it("keeps what an admin sees only as an admin out of all other lists", () => {
    expect(at("all")).toEqual(["diary", "handbook", "marketing", "review"]);
    expect(at("everyone")).toEqual(["salaries"]);
    for (const place of ["recent", "shared", "private", "starred"] as const)
      expect(at(place)).not.toContain("salaries");
  });

  it("tells private files of one's own from those of others", () => {
    expect(at("private")).toEqual(["diary"]);
    expect(at("shared")).toEqual(["review"]);
    expect(at("shared", ["handbook"])).toEqual(["handbook", "review"]);
  });

  it("shows a folder in the trash once, with everything in it inside", () => {
    expect(at("trash")).toEqual(["old"]);
    expect(ids(filesInFolder(files, files.old))).toEqual(["older"]);
    expect(placeOf(files, files.older)).toBe("trash");
  });

  it("does not show what was in a folder that is just deleted forever", () => {
    const { old: _gone, ...rest } = files;
    expect(filesAt("trash", rest, { me: "ana", shared: new Set() })).toEqual(
      [],
    );
  });

  it("shows a file at the top when its folder is not theirs to see", () => {
    const some = byId(
      fileWith({ id: "hidden", kind: "folder", onlyAsAdmin: true }),
      fileWith({ id: "shown", parentId: "hidden" }),
      fileWith({ id: "lost", parentId: "nobody-knows" }),
    );
    expect(shownIn(some, "shown")).toBeNull();
    expect(
      ids(filesAt("all", some, { me: "ana", shared: new Set() })).sort(),
    ).toEqual(["lost", "shown"]);
  });
});

describe("the tree in the sidebar", () => {
  const lines = (open: string[]) =>
    treeRows(files, new Set(open)).map(
      (r) => `${"-".repeat(r.depth)}${r.file.id}`,
    );

  it("has folders and pages in the order people gave them", () => {
    expect(lines([])).toEqual(["diary", "handbook", "review", "marketing"]);
    expect(lines(["marketing", "handbook"])).toEqual([
      "diary",
      "handbook",
      "-holidays",
      "review",
      "marketing",
      "-ads",
    ]);
  });

  it("offers to open only what has something to show", () => {
    const rows = treeRows(files, new Set(["marketing"]));
    const openOf = (id: string) => rows.find((r) => r.file.id === id)?.open;
    expect(openOf("marketing")).toBe(true);
    expect(openOf("handbook")).toBe(false);
    expect(openOf("ads")).toBeNull();
  });

  it("knows what is inside what", () => {
    expect(isWithin(files, files.ads, "marketing")).toBe(true);
    expect(isWithin(files, files.marketing, "ads")).toBe(false);
    expect(ids(topOnly(files, [files.marketing, files.ads]))).toEqual([
      "marketing",
    ]);
  });
});

describe("order and filters", () => {
  const some = [
    fileWith({ id: "b10", title: "Plan 10", size: 5 }),
    fileWith({ id: "b9", title: "plan 9", size: 9, updatedAt: "2026-12-20" }),
    fileWith({ id: "z", title: "Zoo", kind: "folder" }),
  ];
  const sorted = (sort: Parameters<typeof sortFiles>[1]) =>
    ids(sortFiles(some, sort, (id) => id));

  it("puts folders first and counts numbers as numbers", () => {
    expect(sorted(firstSort("title"))).toEqual(["z", "b9", "b10"]);
    expect(sorted(nextSort(firstSort("title"), "title"))).toEqual([
      "z",
      "b10",
      "b9",
    ]);
  });

  it("starts with the largest and the newest", () => {
    expect(sorted(firstSort("size"))).toEqual(["z", "b9", "b10"]);
    expect(sorted(firstSort("changed"))).toEqual(["z", "b9", "b10"]);
  });

  it("filters by type, by who owns or changed it, and by day", () => {
    const now = new Date(2026, 11, 23, 15);
    const file = fileWith({
      id: "f",
      updatedBy: "cleo",
      updatedAt: new Date(2026, 11, 17, 9).toISOString(),
    });
    const fits = (change: Partial<typeof NO_FILTERS>) =>
      fitsFilters(file, { ...NO_FILTERS, ...change }, now);
    expect(fits({ type: "page", person: "ben" })).toBe(true);
    expect(fits({ person: "cleo" })).toBe(true);
    expect(fits({ person: "dev" })).toBe(false);
    expect(fits({ changed: "week" })).toBe(true);
    expect(fits({ changed: "today" })).toBe(false);
    expect(new Date(changedSince("year", now)).getMonth()).toBe(0);
  });
});

describe("a small picture of a page", () => {
  it("shows words and not the marks around them", () => {
    expect(
      paperLines("# Hi **you**\n\n---\n- [x] [Site](https://a.b)\n> Said"),
    ).toEqual([
      { text: "Hi you", look: "heading" },
      { text: "• Site", look: "item" },
      { text: "Said", look: "text" },
    ]);
    // Tables, toggles, files and code showed their marks.
    const blocks =
      '| Job | Price |\n| - | - |\n| Roof | 12 |\n:::details[More]\n:::\n::file{id="f"}\n```js\nlet a;\n```';
    expect(paperLines(blocks).map((l) => l.text)).toEqual([
      "Job  Price",
      "Roof  12",
      "More",
      "let a;",
    ]);
  });
});

describe("dates in the lists", () => {
  const now = new Date(2026, 11, 23, 9, 0);
  const on = (...at: [number, number, number, number]) =>
    shortDate(new Date(...at).toISOString(), now);

  it("are as short as they can be without being unclear", () => {
    expect(on(2026, 11, 23, 8)).toMatch(/8/);
    expect(on(2026, 11, 23, 8)).not.toMatch(/23/);
    expect(on(2026, 11, 22, 23)).toBe("Yesterday");
    expect(on(2026, 2, 5, 8)).not.toMatch(/2026/);
    expect(on(2025, 11, 23, 8)).toMatch(/2025/);
  });
});

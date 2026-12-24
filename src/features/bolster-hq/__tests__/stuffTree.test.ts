import { describe, expect, it } from "vitest";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import {
  canGoBack,
  containers,
  isWithin,
  movesBy,
  movesTo,
  nextTo,
  type Place,
  stuffRows,
  stuffTree,
  type Thing,
} from "../stuff/tree";

const THINGS: Thing[] = [
  { id: "section:products", title: "Products", home: null, position: 3500 },
  { id: "section:channels", title: "Channels", home: null, position: 4000 },
  { id: "section:files", title: "Files", home: null, position: 5000 },
  { id: "mod:m/board", title: "Board", home: null, position: 3000 },
  { id: "channel:general", title: "general", home: "section:channels" },
  { id: "channel:bugs", title: "bugs", home: "section:channels" },
  { id: "list:leads", title: "Leads" },
];
const FILES = byId(
  fileWith({ id: "handbook", title: "Handbook", kind: "folder" }),
  fileWith({ id: "holidays", title: "Holidays", parentId: "handbook" }),
  fileWith({ id: "plan", title: "Plan" }),
);
const place = (
  id: string,
  parentId: string | null,
  position: number,
  title = "",
): Place => ({ id, parentId, position, title });
const MARKETING = place("folder:mk", null, 10_000, "Marketing");

/** Each line as its title, indented by where it is. */
const lines = (places: Place[] = [], closed: string[] = []) =>
  stuffRows(
    stuffTree(THINGS, places, FILES),
    FILES,
    (id) => !closed.includes(id),
  ).map((r) => `${"  ".repeat(r.depth)}${r.title}`);

describe("the lines of Stuff", () => {
  it("has everything where it comes from until someone puts it elsewhere", () => {
    expect(lines()).toEqual([
      "Board",
      // Without anything in it.
      "Products",
      "Channels",
      "  general",
      "  bugs",
      "Files",
      "  Handbook",
      "    Holidays",
      "  Plan",
    ]);
  });

  it("puts channels, files, lists and pages together in a folder", () => {
    expect(
      lines([
        MARKETING,
        place("list:leads", "folder:mk", 3),
        place("channel:bugs", "folder:mk", 1),
        place("file:handbook", "folder:mk", 2),
        place("mod:m/board", "folder:mk", 4),
      ]),
    ).toEqual([
      "Products",
      "Channels",
      "  general",
      "Files",
      "  Plan",
      "Marketing",
      "  bugs",
      // With what is in it in Files.
      "  Handbook",
      "    Holidays",
      "  Leads",
      "  Board",
    ]);
  });

  it("keeps a file from a folder of Files there as well", () => {
    const shown = lines([MARKETING, place("file:holidays", "folder:mk", 1)]);
    expect(shown.filter((l) => l.trim() === "Holidays")).toHaveLength(2);
  });

  it("puts what people added to a section before what belongs there", () => {
    expect(
      lines([place("channel:bugs", "section:files", 1)], ["handbook"]).slice(4),
    ).toEqual(["Files", "  bugs", "  Handbook", "  Plan"]);
  });

  it("leaves out places of what is gone, in the trash or not known here", () => {
    const files = byId(
      fileWith({ id: "old", title: "Old", trashed: true }),
      fileWith({ id: "salaries", title: "Salaries", onlyAsAdmin: true }),
    );
    const tree = stuffTree(
      [],
      [
        place("file:old", null, 1),
        place("file:salaries", null, 2),
        place("file:unknown", null, 3),
        place("channel:gone", null, 4),
      ],
      files,
    );
    expect(stuffRows(tree, files, () => true)).toEqual([]);
  });

  it("hides what someone hid, with all in it, wherever it was put", () => {
    const things = THINGS.map((t) =>
      ["section:channels", "mod:m/board"].includes(t.id)
        ? { ...t, hidden: true }
        : t,
    );
    const places = [
      MARKETING,
      place("section:channels", "folder:mk", 1),
      place("mod:m/board", null, 1),
    ];
    const tree = stuffTree(things, places, {});
    expect(stuffRows(tree, {}, () => true).map((r) => r.title)).toEqual([
      "Products",
      "Files",
      "Marketing",
    ]);
  });

  it("shows only the name of a closed folder", () => {
    const places = [MARKETING, place("channel:bugs", "folder:mk", 1)];
    expect(lines(places, ["folder:mk"]).at(-1)).toBe("Marketing");
  });
});

describe("moving things in Stuff", () => {
  const places = [
    MARKETING,
    place("folder:ads", "folder:mk", 1000, "Ads"),
    place("channel:bugs", "folder:mk", 2000),
    place("list:leads", "folder:ads", 1000),
  ];
  const tree = stuffTree(THINGS, places, FILES);
  /** The titles in a folder after moving. */
  const titlesAfter = (
    moves: Omit<Place, "title">[],
    parentId: string | null,
  ) => {
    const next = new Map(places.map((p) => [p.id, p]));
    for (const m of moves)
      next.set(m.id, { title: "", ...next.get(m.id), ...m });
    return stuffTree(THINGS, [...next.values()], FILES)
      .inside.get(parentId)
      ?.map((e) => e.title);
  };

  it("puts something last in a folder", () => {
    const moves = movesTo(tree, ["channel:general"], "folder:mk");
    expect(moves).toHaveLength(1);
    expect(titlesAfter(moves, "folder:mk")).toEqual(["Ads", "bugs", "general"]);
  });

  it("puts several between two others, in their order", () => {
    const moves = movesTo(
      tree,
      ["channel:general", "file:plan"],
      "folder:mk",
      "channel:bugs",
    );
    expect(titlesAfter(moves, "folder:mk")).toEqual([
      "Ads",
      "general",
      "Plan",
      "bugs",
    ]);
  });

  it("orders what is at the top by itself with what was put there", () => {
    const moves = movesTo(tree, ["folder:mk"], null, "section:channels");
    expect(moves).toHaveLength(1);
    expect(titlesAfter(moves, null)).toEqual([
      "Board",
      "Products",
      "Marketing",
      "Channels",
      "Files",
    ]);
  });

  it("moves one up or down, and not past the ends", () => {
    expect(movesBy(tree, "folder:ads", -1)).toBeNull();
    expect(movesBy(tree, "channel:bugs", 1)).toBeNull();
    // The order of channels in their own section is not kept here.
    expect(movesBy(tree, "channel:general", 1)).toBeNull();
    const down = movesBy(tree, "folder:ads", 1) ?? [];
    expect(titlesAfter(down, "folder:mk")).toEqual(["bugs", "Ads"]);
  });

  it("finds what comes next without what is moving", () => {
    expect(nextTo(tree, "folder:ads", [])).toBe("channel:bugs");
    expect(nextTo(tree, "folder:ads", ["channel:bugs"])).toBeNull();
  });

  it("offers to put back only what is somewhere else", () => {
    const tree = stuffTree(
      THINGS,
      [
        ...places,
        place("section:files", null, 1),
        place("section:channels", "folder:mk", 1),
      ],
      FILES,
    );
    const can = (id: string) => canGoBack(tree, id);
    expect(can("channel:bugs")).toBe(true);
    expect(can("list:leads")).toBe(true);
    expect(can("section:channels")).toBe(true);
    // Only in another order, or nowhere else to be.
    expect(can("section:files")).toBe(false);
    expect(can("folder:ads")).toBe(false);
    expect(can("channel:general")).toBe(false);
  });

  it("knows what a folder is in", () => {
    expect(isWithin(tree, "folder:ads", "folder:mk")).toBe(true);
    expect(isWithin(tree, "folder:mk", "folder:ads")).toBe(false);
    expect(containers(tree).map((c) => [c.title, c.depth])).toEqual([
      ["Products", 0],
      ["Channels", 0],
      ["Files", 0],
      ["Marketing", 0],
      ["Ads", 1],
    ]);
  });
});

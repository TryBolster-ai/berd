import { describe, expect, it } from "vitest";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import {
  canGoBack,
  containers,
  containersOf,
  countIn,
  folderAround,
  isWithin,
  movesBy,
  type Move,
  movesTo,
  nextTo,
  type Place,
  putIn,
  showsInFiles,
  stuffRows,
  stuffTree,
  type Thing,
} from "../stuff/tree";

const THINGS: Thing[] = [
  { id: "section:products", title: "All products", loose: 3500 },
  { id: "section:files", title: "All files", loose: 5000 },
  { id: "mod:m/board", title: "Board", loose: 3000 },
  { id: "channel:general", title: "general", loose: 9000 },
  { id: "channel:bugs", title: "bugs", loose: 9000 },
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
const HANDBOOK = "file:handbook";
const MARKETING = place("folder:mk", null, 10_000, "Marketing");

/** Each line as its title, indented by where it is. */
const lines = (places: Place[] = [], closed: string[] = [], files = FILES) =>
  stuffRows(stuffTree(THINGS, places, files), (id) => !closed.includes(id)).map(
    (r) => `${"  ".repeat(r.depth)}${r.title}`,
  );

describe("the lines of Stuff", () => {
  it("has everything at the top, under no heading, until someone puts it in a folder", () => {
    expect(lines()).toEqual([
      "Handbook",
      "  Holidays",
      "Board",
      "All products",
      "All files",
      "general",
      "bugs",
      "Plan",
    ]);
  });

  it("puts channels, files, lists, pages and folders together in a folder", () => {
    expect(
      lines([
        MARKETING,
        place("list:leads", "folder:mk", 3),
        place("channel:bugs", "folder:mk", 1),
        place("file:handbook", "folder:mk", 2),
        place("mod:m/board", "folder:mk", 4),
        place("folder:ads", "folder:mk", 5, "Ads"),
        place("section:files", "folder:ads", 1),
      ]),
    ).toEqual([
      "Marketing",
      "  bugs",
      // With what is in it in Files.
      "  Handbook",
      "    Holidays",
      "  Leads",
      "  Board",
      "  Ads",
      "    All files",
      "All products",
      "general",
      "Plan",
    ]);
  });

  it("shows a file once, where someone put it", () => {
    const shown = lines([MARKETING, place("file:holidays", "folder:mk", 1)]);
    expect(shown.filter((l) => l.trim() === "Holidays")).toHaveLength(1);
    expect(shown.slice(0, 3)).toEqual(["Marketing", "  Holidays", "Handbook"]);
  });

  it("leaves a file in its folder that only has an order at the top", () => {
    expect(lines([place("file:holidays", null, 1)])).toEqual(lines());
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
    expect(stuffRows(tree, () => true)).toEqual([]);
  });

  it("hides what someone hid, wherever it was put", () => {
    const things = THINGS.map((t) =>
      t.id === "mod:m/board" ? { ...t, hidden: true } : t,
    );
    const tree = stuffTree(
      things,
      [MARKETING, place("mod:m/board", "folder:mk", 1)],
      {},
    );
    expect(stuffRows(tree, () => true).map((r) => r.title)).not.toContain(
      "Board",
    );
  });

  it("keeps a kind that someone hid from the top, and shows it in folders", () => {
    const things = THINGS.map((t) =>
      t.id.startsWith("channel:") ? { ...t, onlyInFolders: true } : t,
    );
    const places = [
      MARKETING,
      place("channel:bugs", "folder:mk", 1),
      place("channel:general", null, 1),
      place("file:plan", null, 2),
    ];
    const tree = stuffTree(things, places, FILES, false);
    expect(stuffRows(tree, () => true).map((r) => r.title)).toEqual([
      "Marketing",
      "bugs",
      "Board",
      "All products",
      "All files",
    ]);
  });

  it("shows only the name of a closed folder", () => {
    const places = [MARKETING, place("channel:bugs", "folder:mk", 1)];
    expect(lines(places, ["folder:mk"]).slice(0, 2)).toEqual([
      "Marketing",
      "Handbook",
    ]);
  });

  it("nests a thing's own local children under it like a folder without making it a Stuff container", () => {
    const things: Thing[] = [
      ...THINGS,
      {
        id: "product:hq",
        title: "Bolster HQ",
        loose: 3500,
        children: [
          { id: "code:c1", title: "Fix sidebar" },
          { id: "code:c2", title: "Remove message" },
        ],
      },
    ];
    const places = [MARKETING, place("product:hq", "folder:mk", 1)];
    const tree = stuffTree(things, places, FILES);

    const openLines = stuffRows(tree, () => true).map(
      (r) => `${"  ".repeat(r.depth)}${r.title}`,
    );
    expect(openLines.slice(0, 4)).toEqual([
      "Marketing",
      "  Bolster HQ",
      "    Fix sidebar",
      "    Remove message",
    ]);

    const closedProductLines = stuffRows(tree, (id) => id !== "product:hq").map(
      (r) => `${"  ".repeat(r.depth)}${r.title}`,
    );
    expect(closedProductLines.slice(0, 3)).toEqual([
      "Marketing",
      "  Bolster HQ",
      "Handbook",
    ]);

    expect(containersOf(tree, "code:c1")).toEqual(["product:hq", "folder:mk"]);
    expect(containers(tree).map((c) => c.id)).not.toContain("product:hq");
    expect(putIn(tree, FILES.handbook)).toEqual([]);
  });
});

describe("folders of Files in Stuff", () => {
  it("hold everything, before the files that are in them", () => {
    expect(
      lines([
        place("channel:bugs", HANDBOOK, 2),
        place("folder:q4", HANDBOOK, 1, "Q4"),
        place("list:leads", "folder:q4", 1),
        place("file:plan", "folder:q4", 2),
      ]),
    ).toEqual([
      "Handbook",
      "  Q4",
      "    Leads",
      "    Plan",
      "  bugs",
      "  Holidays",
      "Board",
      "All products",
      "All files",
      "general",
    ]);
  });

  it("give what is in them back while they are in the trash", () => {
    const files = byId({ ...FILES.handbook, trashed: true }, FILES.plan);
    expect(
      lines(
        [
          place("channel:bugs", HANDBOOK, 1),
          place("folder:q4", HANDBOOK, 2, "Q4"),
          place("mod:m/board", "folder:q4", 1),
          place("section:products", HANDBOOK, 3),
        ],
        [],
        files,
      ),
      // The folder that was made in it is gone with it.
    ).toEqual([
      "Board",
      "All products",
      "All files",
      "general",
      "bugs",
      "Plan",
    ]);
  });

  it("hold nothing but pages when they are pages", () => {
    expect(lines([place("channel:bugs", "file:plan", 1)])).toEqual(lines());
  });

  it("lose nothing when Files moved one into what is in it here", () => {
    const inner = fileWith({ id: "inner", title: "Inner", kind: "folder" });
    const outer = fileWith({ id: "outer", title: "Outer", kind: "folder" });
    const places = [
      place("folder:mk", "file:outer", 1, "Marketing"),
      place("file:inner", "folder:mk", 1),
      place("channel:bugs", "folder:mk", 2),
    ];
    expect(lines(places, [], byId(outer, inner)).slice(0, 4)).toEqual([
      "Outer",
      "  Marketing",
      "    Inner",
      "    bugs",
    ]);
    const moved = byId({ ...outer, parentId: "inner" }, inner);
    expect(lines(places, [], moved)).toEqual([
      "Marketing",
      "  Inner",
      "    Outer",
      "  bugs",
      "Board",
      "All products",
      "All files",
      "general",
    ]);
  });

  it("are among the folders to choose from, once each", () => {
    const files = byId(
      FILES.handbook,
      fileWith({ id: "it", title: "IT", kind: "folder", parentId: "handbook" }),
      FILES.plan,
    );
    const tree = stuffTree(
      THINGS,
      [MARKETING, place("file:it", "folder:mk", 9000)],
      files,
    );
    expect(containers(tree).map((c) => [c.title, c.depth, c.path])).toEqual([
      ["Marketing", 0, ""],
      ["IT", 1, "Marketing"],
      ["Handbook", 0, ""],
    ]);
    // Neither can go in it: where it shows, and its folder in Files.
    expect(isWithin(tree, "file:it", "folder:mk")).toBe(true);
    expect(isWithin(tree, "file:it", HANDBOOK)).toBe(true);
    expect(isWithin(tree, HANDBOOK, "file:it")).toBe(false);
  });

  it("know what is in them, for their own screen and for what is new", () => {
    const tree = stuffTree(
      THINGS,
      [
        place("channel:bugs", "folder:q4", 1),
        place("folder:q4", "file:it", 1, "Q4"),
        place("list:leads", "file:it", 2),
      ],
      byId(
        FILES.handbook,
        fileWith({ id: "it", kind: "folder", parentId: "handbook" }),
      ),
    );
    expect(putIn(tree, tree.files.it).map((e) => e.title)).toEqual([
      "bugs",
      "Leads",
    ]);
    const counts = countIn(tree, (t) => (t.id === "channel:bugs" ? 3 : 0));
    expect(Object.fromEntries(counts)).toEqual({
      "folder:q4": 3,
      "file:it": 3,
      [HANDBOOK]: 3,
    });
  });
});

describe("a file that is put in a folder made in a folder of Files", () => {
  const files = byId(
    FILES.handbook,
    FILES.holidays,
    FILES.plan,
    fileWith({
      id: "rules",
      title: "Rules",
      parentId: "handbook",
      position: 2,
    }),
  );
  const places = [
    place("folder:hr", HANDBOOK, 1, "HR"),
    place("file:holidays", "folder:hr", 1),
    place("file:plan", "folder:hr", 2),
  ];

  it("shows there and not a second time beside it", () => {
    expect(lines(places, [], files).slice(0, 5)).toEqual([
      "Handbook",
      "  HR",
      "    Holidays",
      "    Plan",
      "  Rules",
    ]);
    const tree = stuffTree(THINGS, places, files);
    expect(showsInFiles(tree, files.holidays)).toBe(false);
    expect(showsInFiles(tree, files.rules)).toBe(true);
  });

  it("is as open as the folder of Files around it", () => {
    const tree = stuffTree(THINGS, places, files);
    expect(folderAround(tree, "folder:hr")?.id).toBe("handbook");
    expect(folderAround(tree, HANDBOOK)?.id).toBe("handbook");
    expect(folderAround(tree, "channel:bugs")).toBeUndefined();
  });

  it("is on the screen of that folder only when Files does not have it there", () => {
    const tree = stuffTree(THINGS, places, files);
    expect(putIn(tree, files.handbook).map((e) => e.title)).toEqual(["Plan"]);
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
  const titlesAfter = (moves: Move[], parentId: string | null) => {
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

  it("says which only make room, when there is none beside it", () => {
    const full = stuffTree(
      [],
      [place("folder:a", null, 1, "A"), place("folder:b", null, 1, "B")],
      {},
    );
    const moves = movesTo(full, ["channel:bugs"], null, "folder:b");
    expect(moves).toHaveLength(3);
    expect(moves.filter((m) => !m.makesRoom).map((m) => m.id)).toEqual([
      "channel:bugs",
    ]);
  });

  it("puts something new after what has a place, before what is loose", () => {
    const moves = movesTo(tree, ["list:leads"], null);
    expect(moves).toHaveLength(1);
    expect(titlesAfter(moves, null)?.slice(0, 3)).toEqual([
      "Marketing",
      "Leads",
      "Handbook",
    ]);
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

  it("puts something between what is loose, and all before it stays before it", () => {
    const moves = movesTo(tree, ["folder:mk"], null, "section:files");
    expect(moves.map((m) => [m.id, m.makesRoom])).toEqual([
      [HANDBOOK, true],
      ["mod:m/board", true],
      ["section:products", true],
      ["folder:mk", false],
    ]);
    expect(titlesAfter(moves, null)).toEqual([
      "Handbook",
      "Board",
      "All products",
      "Marketing",
      "All files",
      "general",
      "Plan",
    ]);
  });

  it("puts something behind everything", () => {
    const moves = movesTo(tree, ["folder:mk"], null, null);
    expect(titlesAfter(moves, null)?.at(-1)).toBe("Marketing");
  });

  it("moves one up or down, and not past the ends", () => {
    expect(movesBy(tree, "folder:ads", -1)).toBeNull();
    expect(movesBy(tree, "channel:bugs", 1)).toBeNull();
    expect(movesBy(tree, "file:plan", 1)).toBeNull();
    const up = movesBy(tree, "file:plan", -1) ?? [];
    expect(titlesAfter(up, null)?.slice(-2)).toEqual(["Plan", "general"]);
    const down = movesBy(tree, "folder:ads", 1) ?? [];
    expect(titlesAfter(down, "folder:mk")).toEqual(["bugs", "Ads"]);
  });

  it("finds what comes next without what is moving", () => {
    expect(nextTo(tree, "folder:ads", [])).toBe("channel:bugs");
    expect(nextTo(tree, "folder:ads", ["channel:bugs"])).toBeNull();
  });

  it("offers to take out only what someone put somewhere", () => {
    const tree = stuffTree(
      THINGS,
      [
        ...places,
        place("section:files", null, 1),
        place("section:products", "folder:mk", 1),
      ],
      FILES,
    );
    const can = (id: string) => canGoBack(tree, id);
    expect(can("channel:bugs")).toBe(true);
    expect(can("section:products")).toBe(true);
    // Only in another order, or nowhere else to be.
    expect(can("section:files")).toBe(false);
    expect(can("folder:ads")).toBe(false);
    expect(can("channel:general")).toBe(false);
    // At the top only because someone put it there.
    const top = stuffTree(THINGS, [place("list:leads", null, 1)], FILES);
    expect(canGoBack(top, "list:leads")).toBe(true);
  });

  it("knows what a folder is in", () => {
    expect(isWithin(tree, "folder:ads", "folder:mk")).toBe(true);
    expect(isWithin(tree, "folder:mk", "folder:ads")).toBe(false);
    expect(containers(tree).map((c) => [c.title, c.depth])).toEqual([
      ["Marketing", 0],
      ["Ads", 1],
      ["Handbook", 0],
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { byId, fileWith } from "../files/__tests__/driveFiles";
import {
  canGoBack,
  containers,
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
const HANDBOOK = "file:handbook";
const MARKETING = place("folder:mk", null, 10_000, "Marketing");

/** Each line as its title, indented by where it is. */
const lines = (places: Place[] = [], closed: string[] = [], files = FILES) =>
  stuffRows(stuffTree(THINGS, places, files), (id) => !closed.includes(id)).map(
    (r) => `${"  ".repeat(r.depth)}${r.title}`,
  );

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
      lines(
        [place("channel:bugs", "section:files", 1)],
        ["file:handbook"],
      ).slice(4),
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
    expect(stuffRows(tree, () => true)).toEqual([]);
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
    expect(stuffRows(tree, () => true).map((r) => r.title)).toEqual([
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
      "Board",
      "Products",
      "Channels",
      "  general",
      "Files",
      "  Handbook",
      "    Q4",
      "      Leads",
      "      Plan",
      "    bugs",
      "    Holidays",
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
      "Products",
      "Channels",
      "  general",
      "  bugs",
      "Files",
      "  Plan",
    ]);
  });

  it("hold nothing but pages when they are pages", () => {
    const shown = lines([place("channel:bugs", "file:plan", 1)]);
    expect(shown.slice(2, 5)).toEqual(["Channels", "  general", "  bugs"]);
  });

  it("lose nothing when Files moved one into what is in it here", () => {
    const inner = fileWith({ id: "inner", title: "Inner", kind: "folder" });
    const outer = fileWith({ id: "outer", title: "Outer", kind: "folder" });
    const places = [
      place("folder:mk", "file:outer", 1, "Marketing"),
      place("file:inner", "folder:mk", 1),
      place("channel:bugs", "folder:mk", 2),
    ];
    expect(lines(places, [], byId(outer, inner)).slice(-5)).toEqual([
      "Files",
      "  Outer",
      "    Marketing",
      "      Inner",
      "      bugs",
    ]);
    const moved = byId({ ...outer, parentId: "inner" }, inner);
    expect(lines(places, [], moved)).toEqual([
      "Marketing",
      "  Inner",
      "    Outer",
      "  bugs",
      "Board",
      "Products",
      "Channels",
      "  general",
      "Files",
    ]);
  });

  it("are among the folders to choose from, once each", () => {
    const files = byId(
      FILES.handbook,
      fileWith({ id: "it", title: "IT", kind: "folder", parentId: "handbook" }),
      FILES.plan,
    );
    const tree = stuffTree(THINGS, [place("file:it", null, 9000)], files);
    expect(containers(tree).map((c) => [c.title, c.depth, c.path])).toEqual([
      ["Products", 0, ""],
      ["Channels", 0, ""],
      ["Files", 0, ""],
      ["Handbook", 1, "Files"],
      ["IT", 2, "Files › Handbook"],
    ]);
    // In both of its places.
    expect(isWithin(tree, "file:it", HANDBOOK)).toBe(true);
    expect(isWithin(tree, "file:it", "section:files")).toBe(true);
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
      "section:files": 3,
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
    expect(lines(places, [], files)).toEqual([
      "Board",
      "Products",
      "Channels",
      "  general",
      "  bugs",
      "Files",
      "  Handbook",
      "    HR",
      "      Holidays",
      "      Plan",
      "    Rules",
    ]);
    const tree = stuffTree(THINGS, places, files);
    expect(showsInFiles(tree, files.holidays)).toBe(false);
    expect(showsInFiles(tree, files.rules)).toBe(true);
  });

  it("shows in both when it is put somewhere else", () => {
    expect(
      lines([MARKETING, place("file:holidays", "folder:mk", 1)], [], files),
    ).toEqual([
      "Board",
      "Products",
      "Channels",
      "  general",
      "  bugs",
      "Files",
      "  Handbook",
      "    Holidays",
      "    Rules",
      "  Plan",
      "Marketing",
      "  Holidays",
    ]);
  });

  it("is as open as the folder of Files around it, and not through a section", () => {
    const around = (id: string, ...more: Place[]) =>
      folderAround(stuffTree(THINGS, [...places, ...more], files), id)?.id;
    expect(around("folder:hr")).toBe("handbook");
    expect(around("file:handbook")).toBe("handbook");
    // A section and what is in it are there for everyone, wherever it is.
    const channels = place("section:channels", "folder:hr", 9);
    const inChannels = place("folder:c", "section:channels", 1, "C");
    expect(around("section:channels", channels)).toBeUndefined();
    expect(around("folder:c", channels, inChannels)).toBeUndefined();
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
    // Nothing at the top has a place that somebody gave it, but these two are as good as
    // on each other.
    const full = stuffTree(
      THINGS,
      [place("folder:a", null, 1, "A"), place("folder:b", null, 1, "B")],
      {},
    );
    const moves = movesTo(full, ["channel:bugs"], null, "folder:b");
    expect(moves.length).toBeGreaterThan(2);
    expect(moves.filter((m) => !m.makesRoom).map((m) => m.id)).toEqual([
      "channel:bugs",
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
      ["Handbook", 1],
      ["Marketing", 0],
      ["Ads", 1],
    ]);
  });
});

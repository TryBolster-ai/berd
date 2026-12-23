import { describe, expect, it } from "vitest";
import { type ChangedBlock, diffPages } from "../panels/history/pageDiff";
import type { Blame, PageMark, PageNode } from "../panels/history/pageTree";

const text = (words: string, ...marks: string[]): PageNode => ({
  type: "text",
  text: words,
  ...(marks.length ? { marks: marks.map((type): PageMark => ({ type })) } : {}),
});
const p = (...content: (string | PageNode)[]): PageNode => ({
  type: "paragraph",
  content: content.map((c) => (typeof c === "string" ? text(c) : c)),
});
const box = (type: string, ...content: PageNode[]): PageNode => ({
  type,
  content,
});
const h = (level: number, words: string): PageNode => ({
  type: "heading",
  attrs: { level },
  content: [text(words)],
});
const list = (...items: string[]) =>
  box("bulletList", ...items.map((i) => box("listItem", p(i))));
const row = (...cells: string[]) =>
  box("tableRow", ...cells.map((c) => box("tableCell", p(c))));
const doc = (...content: PageNode[]) => box("doc", ...content);

/** One line for each block: + added, - removed, > moved, ~ another look. */
const SIGNS = { same: "", changed: "", added: "+", removed: "-", moved: ">" };
const PIECES = { same: "", added: "+", removed: "-", restyled: "~" };
const show = (blocks: ChangedBlock[], inside?: string): string[] =>
  blocks.map((b) => {
    const pieces = b.pieces?.map((x) => {
      const words = x.text || `<${x.atom?.type}>`;
      const sign = PIECES[x.change];
      return sign && x.change !== b.change ? `[${sign}${words}]` : words;
    });
    const sign = b.change === inside ? "" : SIGNS[b.change];
    const said = pieces?.join("") ?? show(b.blocks, b.change).join(" | ");
    // Not new, in something that is.
    if (inside === "added" && b.change === "same") return `[=${said}]`;
    return `${sign}${b.was ? "~" : ""}${said}`;
  });

const diff = (
  before: PageNode,
  after: PageNode,
  { was = null, now = null }: { was?: Blame | null; now?: Blame | null } = {},
  authors = ["ana"],
) =>
  diffPages({ doc: before, blame: was }, { doc: after, blame: now }, authors);
const shown = (before: PageNode, after: PageNode) =>
  show(diff(before, after).blocks);

describe("what changed on a page", () => {
  it("marks the words, not the whole paragraph", () => {
    expect(
      shown(
        doc(p("We ship on Monday morning.")),
        doc(p("We ship on Tuesday morning, early.")),
      ),
    ).toEqual(["We ship on [-Monday][+Tuesday] morning[+, early]."]);
  });

  it("shows a rewritten sentence as one change, not one for each word", () => {
    const { blocks, changes } = diff(
      doc(p("Launch: red blue green after that")),
      doc(p("Launch: one two three after that")),
    );
    expect(show(blocks)).toEqual([
      "Launch: [-red blue green][+one two three] after that",
    ]);
    expect(changes).toBe(1);
  });

  it("finds new and deleted blocks between ones that stayed", () => {
    expect(
      shown(
        doc(h(1, "Plan"), p("First thing to do"), p("Last thing to do")),
        doc(h(1, "Plan"), p("Something else entirely"), p("Last thing to do")),
      ),
    ).toEqual([
      "Plan",
      "-First thing to do",
      "+Something else entirely",
      "Last thing to do",
    ]);
  });

  it("does not mistake a small fix in a short line for another line", () => {
    expect(shown(doc(p("Tuseday")), doc(p("Tuesday")))).toEqual([
      "[-Tuseday][+Tuesday]",
    ]);
  });

  it("ignores empty lines", () => {
    const empty: PageNode = { type: "paragraph" };
    expect(diff(doc(p("a"), empty), doc(p("a"))).changes).toBe(0);
    expect(diff(doc(p("a")), doc(p("a"), empty, empty)).changes).toBe(0);
  });

  it("shows the first version without marks", () => {
    const first = diffPages(
      null,
      { doc: doc(p("Hello")), blame: [[[5, "ana"]]] },
      ["ana"],
    );
    expect(first.changes).toBe(0);
    expect(show(first.blocks)).toEqual(["Hello"]);
  });
});

describe("how text looks", () => {
  it("tells bold from written again", () => {
    const { blocks, changes } = diff(
      doc(p("One two three")),
      doc(p("One ", text("two", "bold"), " three")),
    );
    expect(show(blocks)).toEqual(["One [~two] three"]);
    expect(blocks[0].pieces?.[1]).toMatchObject({
      marks: [{ type: "bold" }],
      author: "ana",
    });
    expect(changes).toBe(1);
  });

  it("sees half a word made bold as a look, not as other words", () => {
    expect(
      shown(doc(p("Overview")), doc(p(text("Over", "bold"), "view"))),
    ).toEqual(["[~Over][~view]"]);
  });

  it("does not take a comment on the text for a change", () => {
    const commented = p("One ", text("two", "comment"), " three");
    expect(diff(doc(p("One two three")), doc(commented)).changes).toBe(0);
  });

  it("notices another kind of block, and a box that was ticked", () => {
    const task = (checked: boolean): PageNode =>
      box("taskList", {
        type: "taskItem",
        attrs: { checked },
        content: [p("Call Joe")],
      });
    const [heading, tasks] = diff(
      doc(p("Goals"), task(false)),
      doc(h(2, "Goals"), task(true)),
    ).blocks;
    expect(heading).toMatchObject({
      type: "heading",
      was: { type: "paragraph" },
    });
    expect(show([heading])).toEqual(["~Goals"]);
    expect(tasks.blocks[0]).toMatchObject({
      attrs: { checked: true },
      was: { attrs: { checked: false } },
    });
  });

  it("leaves out what only the editor knows, such as the width of a column", () => {
    const cell = (colwidth: number[] | null, id: string): PageNode =>
      box(
        "table",
        box("tableRow", {
          type: "tableCell",
          attrs: { colspan: 1, colwidth, blockId: id },
          content: [p("a")],
        }),
      );
    expect(diff(doc(cell(null, "1")), doc(cell([120], "2"))).changes).toBe(0);
  });
});

describe("lists and tables", () => {
  it("compares lists by item", () => {
    expect(
      shown(
        doc(list("Buy the paint", "Hire a van", "Call the client")),
        doc(list("Buy the white paint", "Call the client", "Send the bill")),
      ),
    ).toEqual([
      "Buy the [+white ]paint | -Hire a van | Call the client | +Send the bill",
    ]);
  });

  it("keeps the text when bullets become numbers", () => {
    const [changed] = diff(
      doc(list("One item", "Another item")),
      doc({ ...list("One item", "Another item"), type: "orderedList" }),
    ).blocks;
    expect(changed.was?.type).toBe("bulletList");
    expect(show([changed])).toEqual(["~One item | Another item"]);
  });

  it("shows another value in its own cell", () => {
    expect(
      shown(
        doc(box("table", row("Item", "Price"), row("Crane", "500"))),
        doc(box("table", row("Item", "Price"), row("Crane", "9"))),
      ),
    ).toEqual(["Item | Price | Crane | [-500][+9]"]);
  });

  it("finds a new column and a deleted row", () => {
    expect(
      shown(
        doc(
          box(
            "table",
            row("Item", "Price"),
            row("Crane", "500"),
            row("Old hoist", "20"),
          ),
        ),
        doc(
          box("table", row("Item", "Days", "Price"), row("Crane", "3", "500")),
        ),
      ),
    ).toEqual(["Item | +Days | Price | Crane | +3 | 500 | -Old hoist | 20"]);
  });
});

describe("what moved", () => {
  const [a, b, c] = [
    p("Alpha comes first"),
    p("Beta comes second"),
    p("Gamma comes third"),
  ];
  it("shows a moved block once, where it is now", () => {
    const { blocks, changes } = diff(doc(a, b, c), doc(b, c, a));
    expect(show(blocks)).toEqual([
      "Beta comes second",
      "Gamma comes third",
      ">Alpha comes first",
    ]);
    expect(changes).toBe(1);
  });

  it("does not call text new that was put in a quote or a list", () => {
    const { blocks, changes } = diff(
      doc(a, b),
      doc(box("blockquote", a), b, list("Brand new")),
    );
    expect(show(blocks)).toEqual([
      "+[=Alpha comes first]",
      "Beta comes second",
      "+Brand new",
    ]);
    expect(changes).toBe(2);
  });

  it("says that a line used to be a bullet", () => {
    const { blocks } = diff(doc(list("Beta comes second"), a), doc(b, a));
    expect(show(blocks)).toEqual(["~Beta comes second", "Alpha comes first"]);
    expect(blocks[0].was?.type).toBe("bulletList");
  });

  it("follows a picture, but not an empty line or a word that is everywhere", () => {
    const picture: PageNode = { type: "image", attrs: { src: "x.png" } };
    expect(
      diff(doc(picture, a, b), doc(a, b, picture)).blocks.at(-1)?.change,
    ).toBe("moved");
    expect(shown(doc(p("Yes"), a, b), doc(a, b, p("Yes")))).toEqual([
      "-Yes",
      "Alpha comes first",
      "Beta comes second",
      "+Yes",
    ]);
  });

  it("tells two files in a page apart", () => {
    const file = (id: string): PageNode => ({
      type: "fileBlock",
      attrs: { id },
    });
    expect(diff(doc(file("1")), doc(file("2"))).changes).toBe(1);
  });

  it("still shows what changed in a block that moved, when blocks have ids", () => {
    const named = (blockId: string, node: PageNode) => ({
      ...node,
      attrs: { blockId },
    });
    expect(
      shown(
        doc(named("1", p("Red")), named("2", b), named("3", c)),
        doc(named("2", b), named("3", c), named("1", p("Red wine"))),
      ).at(-1),
    ).toBe(">Red[+ wine]");
  });
});

describe("who changed it", () => {
  const authorsOf = (blocks: ChangedBlock[]) =>
    blocks.flatMap((x) =>
      (x.pieces ?? [])
        .filter((y) => y.change !== "same")
        .map((y) => [y.text, y.change, y.author]),
    );

  it("names the writer of each new piece", () => {
    const { blocks, authors } = diff(
      doc(p("We start")),
      doc(p("We start on Monday with Joe")),
      {
        now: [
          [
            [8, "cleo"],
            [10, "ana"],
            [9, "ben"],
          ],
        ],
      },
      ["ana", "ben"],
    );
    expect(authorsOf(blocks)).toEqual([
      [" on Monday ", "added", "ana"],
      ["with Joe", "added", "ben"],
    ]);
    expect(authors.sort()).toEqual(["ana", "ben"]);
  });

  it("gives a corrected word to who corrected it, not to who wrote it", () => {
    // Ana wrote "teh" and Ben put its h where it belongs. Both worked on this
    // version.
    const { blocks } = diff(
      doc(p("see teh plan")),
      doc(p("see the plan now")),
      {
        was: [[[12, "ana"]]],
        now: [
          [
            [5, "ana"],
            [1, "ben"],
            [10, "ana"],
          ],
        ],
      },
      ["ana", "ben"],
    );
    expect(authorsOf(blocks)).toEqual([
      ["teh", "removed", null],
      ["the", "added", "ben"],
      [" now", "added", "ana"],
    ]);
  });

  it("does not guess who deleted something when several people worked on it", () => {
    const [before, after] = [
      doc(p("Keep this. Drop that.")),
      doc(p("Keep this.")),
    ];
    expect(authorsOf(diff(before, after).blocks)).toEqual([
      [" Drop that.", "removed", "ana"],
    ]);
    expect(authorsOf(diff(before, after, {}, ["ana", "ben"]).blocks)).toEqual([
      [" Drop that.", "removed", null],
    ]);
  });

  it("names nobody when the blame does not fit the page", () => {
    const { blocks } = diff(
      doc(p("a")),
      doc(p("a"), p("brand new")),
      { now: [[[3, "ana"]]] },
      ["ana", "ben"],
    );
    expect(blocks[1]).toMatchObject({ change: "added", author: null });
  });

  it("finds the writer across pieces the page and its blame cut differently", () => {
    const { blocks } = diff(
      doc(p("x")),
      doc(
        p("x"),
        p(text("bold", "bold"), " plain", { type: "hardBreak" }, "next"),
      ),
      { now: [[[1, "cleo"]], [], [[10, "ben"]], [[4, "ana"]]] },
      ["ana", "ben"],
    );
    expect(authorsOf(blocks)).toEqual([
      ["bold", "added", "ben"],
      [" plain", "added", "ben"],
      ["", "added", null],
      ["next", "added", "ana"],
    ]);
  });
});

describe("long pages", () => {
  it("stays quick, and still finds the one change", () => {
    const many = Array.from({ length: 3000 }, (_, i) =>
      p(`Line ${i} of a page that is very long`),
    );
    const after = [...many];
    after[1500] = p("Line 1500 of a page that is rather long");
    after.splice(20, 1);
    after.push(p("The end of it all"));
    const from = performance.now();
    const { changes } = diff(doc(...many), doc(...after));
    expect(changes).toBe(3);
    expect(performance.now() - from).toBeLessThan(3000);
  });
});

describe("what an agent did", () => {
  it("is credited to the agent and not to the person who asked", () => {
    const before = { doc: doc(p("One line.")), blame: [[[9, "ana"]]] as Blame };
    const after = {
      doc: doc(p("One line."), p("Another.")),
      blame: [[[9, "ana"]], [[8, "agent:ana"]]] as Blame,
    };
    const { authors } = diffPages(before, after, ["agent:ana"]);
    expect(authors).toEqual(["agent:ana"]);
  });
});

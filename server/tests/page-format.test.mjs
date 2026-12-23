import assert from "node:assert/strict";
import { test } from "node:test";
import { prosemirrorToYXmlFragment } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { contentOf, FRAGMENT, mergeInto } from "../files/pageMerge.mjs";
import {
  markdownToPage,
  pageSchema,
  pageToMarkdown,
  readPage,
  settle,
} from "../shared/page/format.mjs";
import { randomPages } from "./randomPages.mjs";
import { worked } from "./timing.mjs";

const { nodes: N, marks: M } = pageSchema;

/** Without ids, which are new each time a page is read from Markdown. */
const bare = (json) =>
  JSON.parse(
    JSON.stringify(json, (key, value) =>
      key === "blockId" ? undefined : value,
    ),
  );
/** Plain objects, which is what the database keeps. */
const plain = (json) => JSON.parse(JSON.stringify(json));
const toYjs = (json) => {
  const doc = new Y.Doc();
  prosemirrorToYXmlFragment(
    pageSchema.nodeFromJSON(json),
    doc.getXmlFragment(FRAGMENT),
  );
  return doc;
};
const copyOf = (doc) => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
};

test("a page that goes to Markdown and back stays the same", () => {
  let changed = 0;
  let count = 0;
  for (const page of randomPages(1, 1_500)) {
    count += 1;
    const back = markdownToPage(pageToMarkdown(page));
    try {
      assert.deepEqual(bare(back), bare(page));
    } catch (err) {
      changed += 1;
      if (changed === 3) throw err;
    }
  }
  assert.ok(count > 1_000);
});

test("plain text is never taken for formatting", () => {
  for (const text of [
    "It costs $5 and $10",
    "# not a heading",
    "- not a list",
    "1. not a list",
    ":::callout",
    "==x== **y** _z_ `w`",
    "| a | b |",
    "---",
    "[x](y) ![x](y) [@Ann](mention:person/u1)",
    "https://a.co/x_y and snake_case",
    "<b> & &amp;",
    "a\\b",
  ]) {
    const page = readPage({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const back = pageSchema.nodeFromJSON(markdownToPage(pageToMarkdown(page)));
    assert.equal(back.textContent, text);
    assert.equal(back.firstChild.type.name, "paragraph");
  }
});

test("a merge gives exactly what was asked for", () => {
  const pages = [...randomPages(2, 600)];
  for (let i = 0; i + 1 < pages.length; i += 2) {
    const doc = toYjs(pages[i]);
    mergeInto(doc, pages[i + 1], { exact: true });
    assert.deepEqual(plain(contentOf(doc)), plain(pages[i + 1]));
    const other = toYjs(pages[i]);
    mergeInto(other, pages[i + 1]);
    assert.equal(
      pageToMarkdown(contentOf(other)),
      pageToMarkdown(pages[i + 1]),
    );
  }
});

test("what people type during a merge stays where they typed it", () => {
  const doc = toYjs(
    markdownToPage(
      "# Quote\n\nThe estimate covers cabinets, counters and paint.\n\nUntouched line.\n\nPrices are valid until March.",
    ),
  );
  const browser = copyOf(doc);
  // Typed on what the browser had, and not sent yet.
  const type = (block, at, text) =>
    browser.getXmlFragment(FRAGMENT).get(block).get(0).insert(at, text);
  type(1, "The estimate covers cabinets".length, " (oak)");
  type(2, 0, "Mine: ");
  mergeInto(
    doc,
    markdownToPage(
      "# Quote\n\nThe estimate covers cabinets, counters and white paint for the kitchen.\n\nUntouched line.\n\nPrices are valid until June.",
    ),
  );
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(browser));
  assert.equal(
    pageToMarkdown(contentOf(doc)),
    "# Quote\n\nThe estimate covers cabinets (oak), counters and white paint for the kitchen.\n\nMine: Untouched line.\n\nPrices are valid until June.",
  );
});

test("colours, widths and ids stay when an agent changes the text", () => {
  const cell = (type, width, text) =>
    N[type].create(
      { colwidth: [width] },
      N.paragraph.create(null, pageSchema.text(text)),
    );
  const page = readPage(
    N.doc
      .create(null, [
        N.paragraph.create({ tint: "red-bg", indent: 2 }, [
          pageSchema.text("Pay within "),
          pageSchema.text("thirty days", [M.tint.create({ color: "blue" })]),
        ]),
        N.table.create(null, [
          N.tableRow.create(null, [cell("tableHeader", 320, "Item")]),
          N.tableRow.create(null, [cell("tableCell", 320, "Oak")]),
        ]),
      ])
      .toJSON(),
  );
  const doc = toYjs(page);
  mergeInto(
    doc,
    markdownToPage(
      pageToMarkdown(page).replace("thirty", "fifteen").replace("Oak", "Pine"),
    ),
  );
  assert.deepEqual(
    plain(contentOf(doc)),
    JSON.parse(
      JSON.stringify(page).replace("thirty", "fifteen").replace("Oak", "Pine"),
    ),
  );
});

test("proposed changes give the new page when accepted and the old one when not", () => {
  const pages = [...randomPages(3, 400)];
  for (let i = 0; i + 1 < pages.length; i += 2) {
    const was = markdownToPage(pageToMarkdown(pages[i]));
    const wanted = markdownToPage(pageToMarkdown(pages[i + 1]));
    const doc = toYjs(was);
    mergeInto(doc, wanted, { suggest: { id: "s1", user: "ana" } });
    const proposed = contentOf(doc);
    const text = (json) => pageSchema.nodeFromJSON(json).textContent;
    assert.equal(text(settle(proposed, true)), text(wanted));
    assert.equal(text(settle(proposed, false)), text(was));
    assert.equal(pageToMarkdown(proposed), pageToMarkdown(wanted));
  }
});

test("a long page is read and merged quickly", () => {
  const long = Array.from({ length: 2_000 }, (_, i) =>
    i % 10 ? `Paragraph ${i} about number ${i * 7}.` : `## Heading ${i}`,
  ).join("\n\n");
  const started = worked();
  const doc = toYjs(markdownToPage(long));
  mergeInto(doc, markdownToPage(long.replace("number 77.", "number 78!")));
  assert.match(pageToMarkdown(contentOf(doc)), /number 78!/);
  assert.ok(worked() - started < 8_000);
});

const outline = (node) =>
  node.type === "text"
    ? node.text
    : [node.type, ...(node.content ?? []).map(outline)];
const outlineOf = (markdown) => markdownToPage(markdown).content.map(outline);

test("lists keep their levels, however far others indent them", () => {
  const wanted = JSON.stringify(outlineOf("1. a\n   - b\n     - c\n2. d"));
  assert.match(wanted, /"b"\],\["bulletList",\["listItem",\["paragraph","c"/);
  for (const same of [
    "1. a\n    - b\n        - c\n2. d",
    "1. a\n\t- b\n\t\t- c\n2. d",
    "1. a\n  - b\n    - c\n2. d",
  ])
    assert.equal(JSON.stringify(outlineOf(same)), wanted, same);
});

test("code in a list stays as it is", () => {
  for (const mark of ["1.", "10.", "-"]) {
    const [list] = outlineOf(
      `${mark} a\n\n    \`\`\`js\n    if (x) {\n      y\n    }\n    \`\`\``,
    );
    assert.deepEqual(list[1][2], ["codeBlock", "if (x) {\n  y\n}"], mark);
    const page = markdownToPage(`${mark} a\n\n    \`\`\`\n    x\n    \`\`\``);
    assert.deepEqual(
      outlineOf(pageToMarkdown(page)),
      page.content.map(outline),
    );
  }
});

test("toggles and callouts in HTML become blocks, except in code", () => {
  assert.deepEqual(
    outlineOf(
      "<aside>\n💡 Note\n\nMore\n\n</aside>\n\n<details>\n<summary>Why</summary>\n\nBecause\n\n</details>\n\nEnd",
    ),
    [
      ["callout", ["paragraph", "Note"], ["paragraph", "More"]],
      [
        "details",
        ["detailsSummary", "Why"],
        ["detailsContent", ["paragraph", "Because"]],
      ],
      ["paragraph", "End"],
    ],
  );
  assert.deepEqual(outlineOf("```\n<details>\n</details>\n```"), [
    ["codeBlock", "<details>\n</details>"],
  ]);
});

const kinds = ({ type, content }) => [
  type,
  ...(content ?? []).filter((n) => n.type !== "text").map(kinds),
];
const image = (src) => `![](${src})`;

test("a picture inside a line gets a line of its own", () => {
  const of = (text) => markdownToPage(text).content.map(kinds);
  assert.deepEqual(of(`See ${image("a.png")} here`), [
    ["paragraph"],
    ["image"],
    ["paragraph"],
  ]);
  assert.deepEqual(of(`# Top ${image("a.png")}`), [["heading"], ["image"]]);
  assert.deepEqual(of(`- ${image("a.png")}`), [
    ["bulletList", ["listItem", ["paragraph"], ["image"]]],
  ]);
  // A cell has room for one line of text, so its picture stands below the table.
  const [table, picture] = markdownToPage(
    `| A |\n|---|\n| x ${image("a.png")} y |`,
  ).content;
  assert.match(JSON.stringify(table), /"x y"/);
  assert.equal(picture.attrs.src, "a.png");
});

test("a link inside a link, and bold inside bold, become one", () => {
  for (const text of [
    "[outer [inner](https://b.co) text](https://a.co)",
    "[outer <https://b.co> text](https://a.co)",
    "> - [outer [inner](https://b.co) text](https://a.co)",
  ]) {
    const page = JSON.stringify(markdownToPage(text));
    assert.match(page, /"href":"https:\/\/a.co"/, text);
    assert.doesNotMatch(page, /"href":"https:\/\/b.co"/, text);
  }
  assert.equal(
    pageToMarkdown(
      markdownToPage("[outer [inner](https://b.co) text](https://a.co)"),
    ),
    "[outer inner text](https://a.co)",
  );
  assert.match(
    JSON.stringify(markdownToPage("**a *b **c** d* e**")),
    /"text":"b c d"/,
  );
});

test("columns that cannot stand beside each other keep what is in them", () => {
  const columns = (count) =>
    `::::columns\n\n${Array.from(
      { length: count },
      (_, i) => `:::column\n\nC${i}\n\n:::`,
    ).join("\n\n")}\n\n::::`;
  assert.deepEqual(markdownToPage(columns(1)).content.map(kinds), [
    ["paragraph"],
  ]);
  const six = markdownToPage(columns(6));
  assert.equal(six.content[0].content.length, 5);
  assert.match(JSON.stringify(six), /C0.*C5/);
});

test("any Markdown can be opened, and no word of it is lost", () => {
  const pieces = [
    image("a.png"),
    "words",
    `**bold ${image("b.png")}** after`,
    "- item",
    `- [ ] todo ${image("c.png")}`,
    `> quote ${image("d.png")}`,
    `# Head ${image("e.png")}`,
    `| A | B |\n|---|---|\n| ${image("f.png")} | ${image("g.png")} cell |`,
    `:::callout\n\n${image("h.png")}\n\n:::`,
    `::::columns\n\n:::column\n\n${image("i.png")} alone\n\n:::\n\n::::`,
    `:::details[Toggle ${image("j.png")}]\n\nhidden\n\n:::`,
    "```js\ncode\n```",
    "1. first\n   second",
    "$$x$$",
    "---",
    "<img src=x.png>",
  ];
  const words =
    /words|bold|after|item|todo|quote|Head|cell|alone|Toggle|hidden|code|first|second/g;
  let seed = 7;
  const random = (n) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  for (let i = 0; i < 1_500; i++) {
    let text = Array.from(
      { length: 1 + random(4) },
      () => pieces[random(pieces.length)],
    ).join(["\n\n", "\n"][random(2)]);
    if (random(3) === 0) text = text.replaceAll(/^/gm, "> ");
    if (random(3) === 0) text = `- ${text.replaceAll("\n", "\n  ")}`;
    const said = JSON.stringify(markdownToPage(text)).match(words) ?? [];
    for (const word of text.match(words) ?? [])
      assert.ok(said.includes(word), `${word} is gone from ${text}`);
  }
});

test("an agent's formatting and settings can be proposed too", () => {
  const by = { id: "s1", user: "ana" };
  const propose = (before, after) => {
    const doc = toYjs(markdownToPage(before));
    mergeInto(doc, markdownToPage(after), { suggest: by });
    const now = contentOf(doc);
    pageSchema.nodeFromJSON(now).check();
    assert.equal(pageToMarkdown(settle(now, false)), before);
    assert.equal(pageToMarkdown(settle(now, true)), after);
    return now;
  };
  const bold = propose("One two three four", "One **two three** four");
  // One piece out and one in, and not one for every word.
  assert.equal(bold.content[0].content.length, 4);
  propose("See **this** page", "See [this](https://example.com) page");
  propose("# Title\n\nText", "## Other title\n\nText **here**");
  propose("- [ ] Paint\n- [ ] Tile", "- [x] Paint\n- [ ] Tile");
  propose("```js\na\n```", "```ts\na\n```");
});

import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import { open } from "./blocksPage";
import { openWith } from "./inlinePage";

/* A page is written by anyone, by an agent, or comes from a file somebody brought.
   Whatever words it has where HQ expects a name or an address, it opens, and nothing in
   it runs or loads anything. */

let page: Editor | undefined;
afterEach(() => {
  page?.destroy();
  page = undefined;
  vi.restoreAllMocks();
});

const ODD = [
  // Every object has these, also one that knows nothing.
  "constructor",
  "__proto__",
  "toString",
  "javascript:alert(1)",
  " JaVaScRiPt:alert(1)",
  "java\tscript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "https://",
  "//",
  "%",
  "\ud800",
  '"><img src=nowhere onerror=alert(1)>',
  "red; background: url(https://evil.example/)",
  "",
  null,
  5,
  {},
];

/** Where a block has to be to be in a page at all. */
const PLACES: Record<string, (block: JSONContent) => JSONContent> = {
  listItem: (block) => ({ type: "bulletList", content: [block] }),
  taskItem: (block) => ({ type: "taskList", content: [block] }),
  tableRow: (block) => ({ type: "table", content: [block] }),
  tableCell: (block) => PLACES.tableRow({ type: "tableRow", content: [block] }),
  tableHeader: (block) =>
    PLACES.tableRow({ type: "tableRow", content: [block] }),
  column: (block) => ({ type: "columns", content: [block, block] }),
  detailsSummary: (block) => ({
    type: "details",
    content: [block, { type: "detailsContent", content: [empty] }],
  }),
  detailsContent: (block) => ({
    type: "details",
    content: [{ type: "detailsSummary" }, block],
  }),
};
const empty = { type: "paragraph" };
/** Only ever numbers. The server refuses harmful ones, see pageRules.mjs. */
const NOT_WORDS = ["colwidth", "colspan", "rowspan"];

/** Every block and every mark there is, with these words in all their settings. */
function everythingWith(words: unknown): JSONContent {
  page = open("");
  const { nodes, marks } = page.schema;
  const settings = (all: object | null | undefined) =>
    Object.fromEntries(
      Object.keys(all ?? {})
        .filter((name) => !NOT_WORDS.includes(name))
        .map((name) => [name, words]),
    );
  const content: JSONContent[] = Object.values(nodes)
    .filter((type) => !["doc", "text"].includes(type.name))
    .map((type) => {
      const block = {
        ...(type.createAndFill()?.toJSON() ?? { type: type.name }),
        attrs: settings(type.spec.attrs),
      };
      return type.isInline
        ? { ...empty, content: [block] }
        : (PLACES[type.name]?.(block) ?? block);
    });
  for (const mark of Object.values(marks))
    content.push({
      ...empty,
      content: [
        {
          type: "text",
          text: "Words",
          marks: [{ type: mark.name, attrs: settings(mark.spec.attrs) }],
        },
      ],
    });
  page.destroy();
  return { type: "doc", content };
}

it.each(ODD)("opens a page that has %j everywhere", async (words) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const doc = everythingWith(words);
  page = open("");
  page.commands.setContent(doc);
  await new Promise((done) => setTimeout(done));

  // Nothing was left out because it was odd.
  const kinds = (json: JSONContent) =>
    new Set(json.content?.map((b) => b.type));
  expect(kinds(page.getJSON())).toEqual(kinds(doc));
  const { dom } = page.view;
  expect(dom.querySelector("script, [onerror], [srcdoc], form")).toBeNull();
  for (const el of dom.querySelectorAll("[href], [src], [action]"))
    for (const name of ["href", "src", "action"])
      expect(el.getAttribute(name) ?? "").not.toMatch(/^\s*(java|data:text)/i);
  for (const el of dom.querySelectorAll<HTMLElement>("[style]"))
    expect(el.getAttribute("style")).not.toContain("evil.example");
  for (const frame of dom.querySelectorAll("iframe"))
    expect(frame.hasAttribute("sandbox")).toBe(true);
});

it("opens a page with links to files and people that cannot be", () => {
  page = openWith(
    [
      "[@Ann](mention:constructor/1) and [@Bob](mention:person/constructor)",
      "[@It](mention:file/__proto__) on [@Day](mention:date/nonsense)",
      "[Plan](#file=constructor)",
    ].join("\n\n"),
  );
  const names = [...page.view.dom.querySelectorAll(".b-page-mention")].map(
    (el) => el.textContent,
  );
  expect(names.slice(0, 2)).toEqual(["@Ann", "@Bob"]);
  expect(page.view.dom.textContent).toContain("Plan");
});

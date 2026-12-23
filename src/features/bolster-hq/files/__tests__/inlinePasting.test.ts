import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  copySerializer,
  copyText,
} from "../editors/page/features/inline/paste/copy";
import { readCells } from "../editors/page/features/inline/paste/tables";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";
import { goTo, openWith, paste, textOf } from "./inlinePage";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  document.body.replaceChildren();
});

/** What a page says after this was pasted in an empty one. */
function pasted(data: Record<string, string>, markdown = "") {
  editor?.destroy();
  editor = openWith(markdown);
  editor.commands.focus("end");
  paste(editor, data);
  return textOf(editor);
}
const html = (text: string) => pasted({ "text/html": text, "text/plain": "x" });

describe("pasting from other apps", () => {
  it("takes headings, marks, links and nested lists from Google Docs", () => {
    expect(
      html(`<b style="font-weight:normal;" id="docs-internal-guid-1">
        <h1><span style="font-weight:400">Title</span></h1>
        <p><span style="font-weight:700">Bold</span><span style="font-weight:400"> and </span><span style="font-style:italic">slanted</span>
        <a href="https://www.google.com/url?q=https://example.com/x&amp;sa=D"><span style="text-decoration:underline;color:#1155cc">link</span></a></p>
        <ul><li aria-level="1"><p>one</p></li><ul><li aria-level="2"><p>one a</p></li></ul><li><p>two</p></li></ul>
        <ul><li role="checkbox" aria-checked="true"><img src="data:image/png;base64,AA"><p>done</p></li></ul></b><br>`),
    ).toBe(
      "# Title\n\n**Bold** and *slanted* [link](https://example.com/x)\n\n- one\n  - one a\n- two\n\n- [x] done",
    );
  });

  it("makes real lists of the paragraphs Word writes them as", () => {
    const item = (level: number, list: number, sign: string, text: string) =>
      `<p class=MsoListParagraph style='mso-list:l${list} level${level} lfo${list + 1}'><![if !supportLists]><span style='mso-list:Ignore'>${sign}<span>&nbsp;</span></span><![endif]>${text}</p>`;
    expect(
      html(
        `<html><body><h1>Report<o:p></o:p></h1><p class=MsoNormal>Some <b>text</b><o:p></o:p></p>${item(1, 0, "·", "First")}${item(2, 0, "o", "Inner")}${item(1, 1, "1.", "Number")}</body></html>`,
      ),
    ).toBe("# Report\n\nSome **text**\n\n- First\n  - Inner\n\n1. Number");
  });

  it("takes to-dos, toggles and code from Notion", () => {
    expect(
      html(
        `<!-- notionvc: 1 --><h2>Notes</h2><ul><li>[x] Done</li><li>[ ] Open</li></ul><pre><code class="language-javascript">let a = 1;\nlet b;</code></pre>`,
      ),
    ).toBe(
      "## Notes\n\n- [x] Done\n- [ ] Open\n\n```javascript\nlet a = 1;\nlet b;\n```",
    );
    html("<details><summary>More</summary><p>Inside</p></details>");
    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: "details",
      content: [
        { type: "detailsSummary", content: [{ text: "More" }] },
        { type: "detailsContent" },
      ],
    });
  });

  it("leaves nothing dangerous or invisible of a website", () => {
    expect(
      html(
        `<style>p{}</style><script>alert(1)</script><p onclick="x()">Hi <a href="javascript:alert(1)">there</a><span style="display:none">hidden</span></p><iframe src="https://example.com"></iframe>`,
      ),
    ).toBe("Hi there");
    expect(editor.view.dom.innerHTML).not.toMatch(/onclick|iframe|javascript/);
  });

  it("makes a table of cells from Excel, also with a line break in a cell", () => {
    expect(readCells('a\tb\r\n"c\nd"\t"say ""x"""\r\n')).toEqual([
      ["a", "b"],
      ["c\nd", 'say "x"'],
    ]);
    // A list with a tab in front is no table, and neither is one line of text.
    expect(readCells("one\ntwo")).toBeNull();
    pasted({ "text/plain": "a\tb\nc\td" });
    expect(editor.getJSON().content?.[0].type).toBe("table");
  });
});

describe("pasting text", () => {
  it("reads Markdown, but not in words that only look a bit like it", () => {
    expect(pasted({ "text/plain": "# Head\n\n- a\n- [x] b" })).toContain(
      "# Head",
    );
    for (const text of ["5 * 3 * 2", "a == b == c", "x ** 2 ** y", "~5 ~ 6"]) {
      pasted({ "text/plain": text });
      expect(editor.getText()).toBe(text);
    }
    expect(pasted({ "text/plain": "so *very* good" })).toBe("so *very* good");
    expect(editor.getText()).toBe("so very good");
  });

  it("makes a block of each line and links the addresses in them", () => {
    pasted({ "text/plain": "one\ntwo https://example.com yes\n\nthree" });
    expect(editor.state.doc.childCount).toBe(3);
    expect(textOf(editor)).toContain("https://example.com");
    const marks = editor.state.doc.child(1).child(1).marks;
    expect(marks.map((m) => m.attrs.href)).toEqual(["https://example.com"]);
  });

  it("stays as it is in code", () => {
    editor = openWith("```\nx\n```");
    editor.commands.focus("end");
    paste(editor, {
      "text/plain": "# a\n- b",
      "text/html": "<h1>a</h1><ul><li>b</li></ul>",
    });
    expect(editor.state.doc.textContent).toBe("x# a\n- b");
  });

  it("links selected words to a pasted address", () => {
    editor = openWith("See the plan here");
    goTo(editor, "the plan", true);
    paste(editor, { "text/plain": "https://example.com/plan" });
    expect(textOf(editor)).toBe(
      "See [the plan](https://example.com/plan) here",
    );
  });
});

describe("where it goes", () => {
  it("keeps a heading or list that comes after a line with words", () => {
    const list = "# Plan\n\n- One\n- Two";
    expect(pasted({ "text/plain": list }, "Words")).toBe(`Words\n\n${list}`);
    expect(
      pasted({ "text/html": "<h1>Plan</h1><ul><li>One<li>Two</ul>" }, "Words"),
    ).toBe(`Words\n\n${list}`);
  });

  it("puts text in the line, also from a heading", () => {
    expect(pasted({ "text/html": "<h1>like these</h1>" }, "Words")).toBe(
      "Wordslike these",
    );
    expect(pasted({ "text/html": "<p>too</p><h2>More</h2>" }, "Words")).toBe(
      "Wordstoo\n\n## More",
    );
  });

  it.each<Record<string, string>>([
    { "text/plain": "a\tb\nc\td" },
    { "text/plain": "|a|b|\n|-|-|\n|c|d|" },
    { "text/html": "<table><tr><td>a<td>b<tr><td>c<td>d</table>" },
    { "text/html": "<p>x<table><tr><td>a<td>b<tr><td>c<td>d</table>" },
    { "text/html": '<table data-hq-copied=""><tr><td>a<td>b</table>' },
  ])("goes on below a table, and never in its place: %o", (data) => {
    pasted(data);
    editor.view.dispatch(editor.state.tr.insertText("Next"));
    const { doc } = editor.state;
    expect(doc.lastChild?.textContent).toBe("Next");
    expect(doc.child(doc.childCount - 2).textContent).toMatch(/^ab(cd)?$/);
  });
});

describe("pasting only the text, with Shift", () => {
  it("leaves an address and Markdown as they are written", () => {
    editor = openWith("");
    editor.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", { key: "V", shiftKey: true }),
    );
    paste(editor, {
      "text/plain": "https://example.com\n**a**",
      "text/html": "<b>a",
    });
    expect(editor.getText({ blockSeparator: "\n" })).toBe(
      "https://example.com\n**a**",
    );
    expect(editor.getHTML()).not.toMatch(/<a |<strong/);
  });
});

describe("copying to other apps", () => {
  it("gives Markdown, with links for what only HQ has", () => {
    useFiles.setState({ files: byId(fileWith({ id: "p2", title: "Budget" })) });
    editor = openWith("# Plan\n\n- [x] Call **Ann**");
    editor.commands.insertContentAt(editor.state.doc.content.size, [
      { type: "pageLink", attrs: { id: "p2" } },
      { type: "pageLink", attrs: { id: "secret" } },
    ]);
    editor.commands.setTextSelection({ from: 1, to: 3 });
    const text = copyText(editor.state.doc.slice(0), editor.view);
    expect(text).toContain("# Plan\n\n- [x] Call **Ann**");
    expect(text).toMatch(/\[Budget\]\(http.*#file=p2\)/);
    expect(text).toMatch(/\[No access\]/);
  });

  it("keeps the looks of tables and code between pages", () => {
    editor = openWith("|a|b|\n|-|-|\n|c|d|\n\n```\nx\n```");
    const { doc, schema } = editor.state;
    const table = { ...doc.child(0).attrs, headerRow: true };
    const code = { ...doc.child(1).attrs, wrap: true };
    const { tr } = editor.state;
    tr.setNodeMarkup(0, null, table);
    tr.setNodeMarkup(doc.child(0).nodeSize, null, code);
    editor.view.dispatch(tr);
    const box = document.createElement("div");
    box.append(
      copySerializer(schema).serializeFragment(editor.state.doc.content),
    );
    editor.destroy();
    pasted({ "text/html": box.innerHTML });
    expect(editor.state.doc.child(0).attrs.headerRow).toBe(true);
    expect(editor.state.doc.child(1).attrs.wrap).toBe(true);
  });

  it("gives only the words of a part of one line", () => {
    editor = openWith("A **bold** plan");
    goTo(editor, "bold", true);
    const { selection } = editor.state;
    expect(copyText(selection.content(), editor.view)).toBe("bold");
  });
});

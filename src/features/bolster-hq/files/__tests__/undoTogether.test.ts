import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { draw, drawing, open } from "./blocksPage";

/* Two people have the same page open. Undo takes back what one did oneself, and never
   what the other wrote in the meantime. */

const FROM_THE_OTHER = "from the other";
let editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors) editor.destroy();
  editors = [];
});

/** Ana and Ben, who see each other's changes at once. */
function together(text: string) {
  const [hers, his] = [new Y.Doc(), new Y.Doc()];
  const pass = (from: Y.Doc, to: Y.Doc) =>
    from.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== FROM_THE_OTHER) Y.applyUpdate(to, update, FROM_THE_OTHER);
    });
  pass(hers, his);
  pass(his, hers);
  const ana = open(text, hers);
  const ben = open("", his);
  editors = [ana, ben];
  return { ana, ben };
}
const endOf = (editor: Editor, text: string) => {
  let end = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(text))
      end = pos + (node.text.indexOf(text) ?? 0) + text.length;
  });
  return end;
};
const undoAll = (editor: Editor) => {
  for (let i = 0; i < 10; i++) editor.commands.undo();
};
const textOf = (editor: Editor) => editor.state.doc.textContent;

describe("undo after someone else wrote", () => {
  it("still takes back one's own block", () => {
    const { ana, ben } = together("p Start");
    ana.commands.insertContentAt(ana.state.doc.content.size, {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Plans" }],
    });
    expect(textOf(ben)).toBe("StartPlans");
    undoAll(ana);
    expect(draw(ben)).toBe(drawing("p ^Start"));
  });

  it.each([
    ["a heading", { type: "heading", attrs: { level: 1 } }],
    ["a quote", { type: "blockquote", inside: "paragraph" }],
    ["a callout", { type: "callout", inside: "paragraph" }],
    ["code", { type: "codeBlock" }],
  ])("keeps what they wrote in %s", (_name, {
    inside,
    ...block
  }: {
    type: string;
    attrs?: object;
    inside?: string;
  }) => {
    const { ana, ben } = together("p Start");
    const words = [{ type: "text", text: "Plans" }];
    ana.commands.insertContentAt(ana.state.doc.content.size, {
      ...block,
      content: inside ? [{ type: inside, content: words }] : words,
    });
    ben.commands.insertContentAt(endOf(ben, "Plans"), " for the roof");
    undoAll(ana);
    expect(textOf(ana)).toBe("Start for the roof");
    expect(textOf(ben)).toBe("Start for the roof");
  });

  it("keeps the items they added to a list", () => {
    const { ana, ben } = together("p Start");
    const item = (text: string) => ({
      type: "listItem",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    ana.commands.insertContentAt(ana.state.doc.content.size, {
      type: "bulletList",
      content: [item("One")],
    });
    ben.commands.insertContentAt(endOf(ben, "One") + 2, item("Two"));
    expect(textOf(ana)).toBe("StartOneTwo");
    undoAll(ana);
    expect(textOf(ana)).toBe("StartTwo");
    expect(textOf(ben)).toBe("StartTwo");
  });

  it("keeps what they wrote in a toggle, a table and columns", () => {
    const line = (text: string) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    });
    const cell = (text: string) => ({
      type: "tableCell",
      content: [line(text)],
    });
    const { ana, ben } = together("p Start");
    ana.commands.insertContentAt(ana.state.doc.content.size, [
      {
        type: "details",
        content: [
          { type: "detailsSummary", content: [{ type: "text", text: "Top" }] },
          { type: "detailsContent", content: [line("Hidden")] },
        ],
      },
      {
        type: "table",
        content: [{ type: "tableRow", content: [cell("Left"), cell("Right")] }],
      },
      {
        type: "columns",
        content: [
          { type: "column", content: [line("West")] },
          { type: "column", content: [line("East")] },
        ],
      },
    ]);
    for (const text of ["Hidden", "Right", "East"])
      ben.commands.insertContentAt(endOf(ben, text), ` and ${text} by Ben`);
    undoAll(ana);
    for (const editor of [ana, ben])
      expect(textOf(editor)).toBe(
        "Start and Hidden by Ben and Right by Ben and East by Ben",
      );
  });
});

import { Editor } from "@tiptap/core";
import { markdownToPage, pageToMarkdown } from "@hq-shared/page/format.mjs";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { editorExtensions } from "../editors/page/extensions";
import {
  aboutHere,
  pageAround,
  textOfAbout,
} from "../editors/page/features/together/asking/about";
import {
  acceptAnswer,
  askFor,
  askingOf,
  closeAsking,
  openAsking,
} from "../editors/page/features/together/asking/asking";
import { compared } from "../editors/page/features/together/asking/compare";
import { docOf } from "../editors/page/features/together/asking/accept";
import {
  choicesNamed,
  ordersNamed,
} from "../editors/page/features/together/asking/lines";
import {
  type Order,
  ordersFor,
} from "../editors/page/features/together/asking/orders";
import {
  type Asked,
  codeIn,
  instructionFor,
  isTheirText,
  withoutFence,
} from "../editors/page/features/together/asking/wishes";
import type { OpenPage } from "../editors/page/features/types";
import type { HqFile } from "../types";

const api = vi.hoisted(() => ({ suggest: vi.fn() }));
vi.mock("../api", () => ({ fileApi: api }));

const page: OpenPage = {
  id: "page",
  readOnly: false,
  file: () => ({ id: "page", kind: "page", role: "editor" }) as HqFile,
};
let editor: Editor;
let doc: Y.Doc;
function open(markdown: string) {
  doc = new Y.Doc();
  editor = new Editor({ extensions: editorExtensions(page, doc) });
  editor.commands.setContent(markdownToPage(markdown));
  return editor;
}
afterEach(() => editor?.destroy());

const says = () => pageToMarkdown(editor.getJSON());
/** Selects from the first of these words to the end of the last. */
function select(from: string, to = from) {
  let start = -1;
  let end = -1;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const text = node.text ?? "";
    if (start < 0 && text.includes(from)) start = pos + text.indexOf(from);
    if (text.includes(to)) end = pos + text.indexOf(to) + to.length;
  });
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, start, end),
    ),
  );
}
const caretAfter = (text: string) => {
  select(text);
  editor.commands.setTextSelection(editor.state.selection.to);
};

/** Asks for something and gets this answer. */
async function answerWith(answer: string, wish = { text: "Do it" }) {
  api.suggest.mockImplementation(async function* () {
    yield* answer.match(/[\s\S]{1,7}/g) ?? [];
  });
  openAsking(editor, page);
  await askFor(editor, page, wish);
}

describe("asking an agent in the text", () => {
  it("changes nothing until the answer is accepted, and one undo takes it back", async () => {
    open("One teh two.\n\nLast");
    select("teh");
    const before = says();
    await answerWith("the");
    expect(askingOf(editor)).toMatchObject({ answer: "the", writing: false });
    expect(says()).toBe(before);
    acceptAnswer(editor, "replace");
    expect(says()).toBe("One the two.\n\nLast");
    editor.commands.insertContent(" new");
    editor.commands.undo();
    expect(says()).toBe("One the two.\n\nLast");
    editor.commands.undo();
    expect(says()).toBe(before);
  });

  it("keeps the looks of the text and links in it", async () => {
    open("See **the** [plan](https://bolster.com) for more.");
    select("the", "plan");
    await answerWith("**our** [plan](https://bolster.com)");
    expect(api.suggest.mock.calls.at(-1)?.[1].text).toBe(
      "**the** [plan](https://bolster.com)",
    );
    acceptAnswer(editor, "replace");
    expect(says()).toBe("See **our** [plan](https://bolster.com) for more.");
  });

  it("makes something else of a whole line, and leaves a title a title", async () => {
    open("# Plan\n\nText costs 1, pictures 3.\n\nEnd");
    select("Text", "3.");
    await answerWith("- Text: 1\n- Pictures: 3");
    acceptAnswer(editor, "replace");
    expect(says()).toBe("# Plan\n\n- Text: 1\n- Pictures: 3\n\nEnd");
    select("Plan");
    await answerWith("Budget");
    acceptAnswer(editor, "replace");
    expect(says()).toBe("# Budget\n\n- Text: 1\n- Pictures: 3\n\nEnd");
  });

  it("writes lines of a list anew without touching the others, or their ids", async () => {
    open("- One thing\n- Two things\n- Three things\n- Four things");
    const ids = () => {
      const all: string[] = [];
      editor.state.doc.descendants((n) => {
        if (n.type.name === "listItem") all.push(n.attrs.blockId);
      });
      return all;
    };
    const before = ids();
    expect(before.every(Boolean)).toBe(true);
    select("Two", "Three");
    await answerWith("- Two\n- Three");
    expect(api.suggest.mock.calls.at(-1)?.[1].text).toBe(
      "- Two things\n- Three things",
    );
    acceptAnswer(editor, "replace");
    expect(says()).toBe("- One thing\n- Two\n- Three\n- Four things");
    expect(ids()).toEqual(before);
  });

  it("puts an answer below a list line, and in an empty line", async () => {
    open("- One\n- Two\n\nEnd");
    select("One");
    await answerWith("It means one.");
    acceptAnswer(editor, "below");
    expect(says()).toBe("- One\n\nIt means one.\n\n- Two\n\nEnd");
    open("Start\n\nEnd");
    caretAfter("Start");
    editor.commands.splitBlock();
    await answerWith("## Next\n\n- [ ] Do it");
    acceptAnswer(editor, "replace");
    expect(says()).toBe("Start\n\n## Next\n\n- [ ] Do it\n\nEnd");
  });

  it("stays text in a table and code in code", async () => {
    open("| A | B |\n| --- | --- |\n| one | two |");
    select("one");
    await answerWith("- first\n- second");
    acceptAnswer(editor, "replace");
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.getText()).toContain("first");
    open("```js\nlet a = 1;\n```");
    select("let a = 1;");
    await answerWith("```js\nconst a = 1;\n```");
    acceptAnswer(editor, "replace");
    expect(says()).toBe("```js\nconst a = 1;\n```");
  });

  it("still knows its text after someone typed before it, and says when it was changed", async () => {
    open("Before\n\nThe text");
    select("The text");
    await answerWith("Our text");
    editor.view.dispatch(editor.state.tr.insertText("Long before. ", 1));
    acceptAnswer(editor, "replace");
    expect(says()).toBe("Long before. Before\n\nOur text");

    select("Our text");
    await answerWith("A text");
    const at = editor.state.selection.from + 3;
    editor.view.dispatch(editor.state.tr.insertText(" own", at));
    acceptAnswer(editor, "replace");
    expect(says()).toContain("Our own text");
    expect(askingOf(editor).problem).toMatch(/changed this text/);
    acceptAnswer(editor, "replace");
    expect(says()).toBe("Long before. Before\n\nA text");
  });

  it("keeps the answer when its text was deleted", async () => {
    open("Gone\n\nStays");
    select("Gone");
    await answerWith("New");
    editor.view.dispatch(editor.state.tr.delete(0, 6));
    acceptAnswer(editor, "replace");
    expect(says()).toBe("Stays");
    expect(askingOf(editor)).toMatchObject({ answer: "New" });
    expect(askingOf(editor).problem).toMatch(/no longer in the page/);
  });

  it("shows a picture only from an address it was given, and links to others", async () => {
    open("Look:\n\n![ours](https://ours.example/a.png)\n\nEnd");
    caretAfter("End");
    const both =
      "![a](https://ours.example/a.png)\n\n![b](https://bad.example/b?q=End)";
    await answerWith(both);
    acceptAnswer(editor, "below");
    expect(says()).toContain("End\n\n![a](https://ours.example/a.png)");
    expect(says()).not.toContain("![b]");
    expect(says()).toContain("https://bad.example/b?q=End");
  });

  it("puts a picture in a sentence on a line of its own", async () => {
    open("One");
    caretAfter("One");
    await answerWith("See ![a](https://ours.example/a.png) here\n\nTwo");
    acceptAnswer(editor, "below");
    const { doc } = editor.state;
    expect(
      Array.from({ length: doc.childCount }, (_, i) => doc.child(i)).map(
        (n) => n.textContent || n.type.name,
      ),
      // It becomes a link, as nobody gave the agent its address.
    ).toEqual(["One", "See", "https://ours.example/a.png", "here", "Two"]);
  });

  it("lets go of an answer that is still being written when the box closes", async () => {
    open("Text");
    select("Text");
    let signal: AbortSignal | undefined;
    let go = () => {};
    api.suggest.mockImplementation(async function* (_id, _input, s) {
      signal = s;
      yield "One";
      await new Promise<void>((resolve) => {
        go = resolve;
      });
      yield "Two";
    });
    openAsking(editor, page);
    const asked = askFor(editor, page, { text: "Do it" });
    await vi.waitFor(() => expect(askingOf(editor).answer).toBe("One"));
    closeAsking(editor);
    go();
    await asked;
    expect(signal?.aborted).toBe(true);
    expect(askingOf(editor)).toMatchObject({ about: null, answer: "" });
  });
});

describe("what the agent is told", () => {
  it("marks the place in the page the answer is for", () => {
    open("# Plan\n\nOne two three\n\n- a\n- b\n- c");
    select("two");
    const word = aboutHere(editor.state);
    expect(word && pageAround(editor.state, word)).toBe(
      "# Plan\n\nOne <here/> three\n\n- a\n- b\n- c",
    );
    select("b", "c");
    const lines = aboutHere(editor.state);
    expect(lines && textOfAbout(editor.state, lines)).toBe("- b\n- c");
    expect(lines && pageAround(editor.state, lines)).toContain("<here/>");
  });

  it("asks for a part of a line only, and brings along the answer to change", () => {
    const wish = { text: "Make it shorter.", keeps: true as const };
    expect(instructionFor({ wish, inLine: false })).toBe("Make it shorter.");
    expect(instructionFor({ wish, inLine: true })).toMatch(/on one line/);
    const more = instructionFor({
      wish,
      inLine: false,
      after: { answer: "Short", change: "friendlier" },
    });
    expect(more).toContain("<answer>\nShort\n</answer>");
    expect(more).toContain("different: friendlier");
  });

  it("sees whether an answer to someone's own words is their text or about it", () => {
    const text = "We tell every customer about the new prices by mail.";
    const own = { wish: { text: "warmer please" }, inLine: false };
    const warmer = "We are happy to tell every customer about our new prices.";
    expect(isTheirText(own, text, warmer)).toBe(true);
    expect(isTheirText(own, text, "It is for people who buy often.")).toBe(
      false,
    );
    expect(isTheirText(own, "", "Anything")).toBe(false);
    const summary = { wish: { text: "Sum up", tells: true }, inLine: false };
    expect(isTheirText(summary as Asked, text, text)).toBe(false);
  });

  it("takes off a fence around the whole answer, and no other", () => {
    expect(withoutFence("```markdown\n# A\n\nB\n```")).toBe("# A\n\nB");
    expect(withoutFence("```js\na\n```")).toBe("```js\na\n```");
    expect(withoutFence("A\n\n```\nb\n```")).toBe("A\n\n```\nb\n```");
    expect(codeIn("```js\na\n```")).toBe("a");
  });
});

describe("the list in the box", () => {
  const orders = ordersFor("text", true);
  const keys = (list: Order[]) => list.map((o) => o.key);

  it("finds orders by other words, also those in a list of their own", () => {
    expect(keys(ordersNamed(orders, "grammar"))).toContain("fix");
    expect(keys(ordersNamed(orders, "tldr"))).toEqual(["summarise"]);
    expect(keys(ordersNamed(orders, "dutch"))).toContain("translate:Dutch");
    expect(ordersNamed(orders, "")).toBe(orders);
  });

  it("translates into a language that is not in the list", () => {
    const translate = orders.find((o) => o.key === "translate") as Order;
    const [order] = choicesNamed(translate, "swedish");
    expect(order.wish?.text).toBe("Translate this into Swedish.");
  });

  it("offers nothing about the page while there is nothing in it", () => {
    expect(keys(ordersFor("line", false))).not.toContain("summarisePage");
    expect(keys(ordersFor("line", true))[0]).toBe("continue");
  });
});

it("shows whole words as different", () => {
  open("x");
  const { schema } = editor;
  const doc = compared(
    docOf(schema, "We tell teh custommer today.", []),
    docOf(schema, "We tell the customer today.", []),
  );
  const marked: string[] = [];
  doc.descendants((node) => {
    const kind = node.marks[0]?.type.name;
    if (kind) marked.push(`${kind}: ${node.text}`);
  });
  expect(marked).toEqual([
    "deletion: teh custommer",
    "insertion: the customer",
  ]);
});

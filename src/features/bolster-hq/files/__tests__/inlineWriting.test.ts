import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { heldRange } from "../editors/page/features/inline/common/held";
import {
  closeFind,
  findingIn,
  findInPage,
  lookFor,
  openFind,
  replaceEach,
  replaceOne,
  step,
} from "../editors/page/features/inline/find/finding";
import {
  editLink,
  linkAt,
  linkState,
  setLink,
} from "../editors/page/features/inline/links/linkState";
import { headingsOf } from "../editors/page/features/media/outline/headings";
import { fileActions, useFiles } from "../useFiles";
import { press, type } from "./blocksPage";
import { byId, fileWith } from "./driveFiles";
import { goTo, openForTwo, openWith, textOf } from "./inlinePage";

let open: Editor[] = [];
const page = (markdown: string) => {
  const editor = openWith(markdown);
  open.push(editor);
  return editor;
};
const forTwo = (markdown: string) => {
  const both = openForTwo(markdown);
  open.push(both.me, both.them);
  return both;
};
afterEach(() => {
  for (const editor of open) editor.destroy();
  open = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const typed = (text: string) => {
  const editor = page("");
  type(editor, text);
  return textOf(editor);
};
/** Lists are looked up in the background. */
const listed = () => new Promise((done) => setTimeout(done));

describe("marks while typing", () => {
  it.each([
    ["**bold** ", "**bold**"],
    ["*slanted* ", "*slanted*"],
    ["_slanted_ ", "*slanted*"],
    ["~~gone~~ ", "~~gone~~"],
    ["~gone~ ", "~~gone~~"],
    ["`code` ", "`code`"],
    ["a -> b", "a → b"],
  ])("makes %s into %s", (text, markdown) => {
    expect(typed(text)).toBe(markdown);
  });

  it.each([
    "5 * 3 * 2",
    "a == b == c",
    "2 ** 3 ** 4",
    "a --> b",
    "snake_case_a",
  ])("leaves %s as it is", (text) => {
    const editor = page("");
    type(editor, text);
    expect(editor.getText()).toBe(text);
  });

  it("makes a formula of $$", () => {
    const editor = page("");
    type(editor, "$$x^2$$");
    expect(editor.getJSON().content?.[0].content?.[0]).toMatchObject({
      type: "inlineMath",
      attrs: { latex: "x^2" },
    });
  });
});

describe("links", () => {
  it("finds the whole link around the caret, also when a part of it is bold", () => {
    const editor = page("See [the **new** plan](https://example.com/a) now");
    goTo(editor, "new");
    const link = linkAt(editor.state, editor.state.selection.from);
    expect(link && editor.state.doc.textBetween(link.from, link.to)).toBe(
      "the new plan",
    );
    goTo(editor, "now");
    expect(linkAt(editor.state, editor.state.selection.from)).toBeNull();
  });

  it("goes on the words that were chosen while someone else types before them", () => {
    const { me, them } = forTwo("The plan is here");
    goTo(me, "plan", true);
    expect(editLink(me)).toBe(true);
    goTo(them, "The plan");
    type(them, "Hello. ");
    const range = heldRange(me);
    if (range) setLink(me, range, "https://example.com");
    expect(textOf(them)).toBe("Hello. The [plan](https://example.com) is here");
  });

  it("leaves Mod+K to HQ's search when there is nothing to link", () => {
    const editor = page("Some words");
    goTo(editor, "words");
    expect(editLink(editor)).toBe(false);
    expect(linkState.get(editor).editing).toBeNull();
  });
});

describe("mentions", () => {
  const person = (id: string, name: string) =>
    ({ id, name, handle: `@${id}`, role: "Member" }) as never;
  beforeEach(() => {
    useBolsterHqStore.setState({
      currentUserId: "ana",
      people: [person("ana", "Ana Ruiz"), person("cleo", "Cleo Marsh")],
    });
    useFiles.setState({
      loaded: true,
      files: byId(
        fileWith({ id: "open", title: "Budget" }),
        fileWith({ id: "closed", title: "Salaries", everyone: null }),
      ),
    });
  });
  const mentionIn = (editor: Editor) => {
    let attrs: Record<string, unknown> = {};
    editor.state.doc.descendants((node) => {
      if (node.type.name === "mention") attrs = node.attrs;
    });
    return attrs;
  };

  it("puts a person in the text and leaves one space behind it", async () => {
    const editor = page("");
    type(editor, "Ask @cle");
    await listed();
    press(editor, "Enter");
    type(editor, " now");
    expect(mentionIn(editor)).toMatchObject({ kind: "person", id: "cleo" });
    expect(editor.getText()).toMatch(/^Ask \S.* now$/);
    expect(editor.getText()).not.toContain("  ");
  });

  it("lets a comma take the place of its space", async () => {
    const editor = page("");
    type(editor, "@cle");
    await listed();
    press(editor, "Enter");
    type(editor, ", hi");
    const line = editor.state.doc.child(0);
    expect(line.child(1).text).toBe(", hi");
  });

  it("keeps the space after the next word", async () => {
    const editor = page("");
    type(editor, "@cle");
    await listed();
    press(editor, "Enter");
    type(editor, "is here");
    expect(editor.getText()).toMatch(/ is here$/);
  });

  it("does not save the name of a file that not everyone may see", async () => {
    const editor = page("");
    type(editor, "[[Budg");
    await listed();
    press(editor, "Enter");
    expect(mentionIn(editor)).toMatchObject({ id: "open", label: "Budget" });
    type(editor, "[[Sal");
    await listed();
    press(editor, "Enter");
    expect(mentionIn(editor).id).toBe("closed");
    expect(JSON.stringify(editor.getJSON())).not.toContain("Salaries");
  });

  it("makes a page with a name of several words after [[, but not after @", async () => {
    const editor = page("");
    const create = vi
      .spyOn(fileActions, "create")
      .mockResolvedValue(fileWith({ id: "new", title: "Brand new" }));
    type(editor, "@Brand new");
    await listed();
    press(editor, "Enter");
    expect(create).not.toHaveBeenCalled();
    type(editor, "[[Brand new");
    await listed();
    press(editor, "Enter");
    await listed();
    expect(create.mock.calls[0][0]).toMatchObject({ title: "Brand new" });
    expect(mentionIn(editor).id).toBe("new");
    create.mockRestore();
  });

  it("puts the words back when the new page could not be made", async () => {
    const editor = page("");
    vi.spyOn(fileActions, "create").mockRejectedValue(new Error("offline"));
    type(editor, "See [[Brand new");
    await listed();
    press(editor, "Enter");
    expect(editor.getText()).toBe("See ");
    await listed();
    expect(editor.getText()).toBe("See [[Brand new");
  });

  it("shows the name of now, and none of what they may not see", () => {
    const editor = page("");
    editor.commands.insertContent([
      { type: "mention", attrs: { kind: "file", id: "open", label: "Old" } },
      { type: "mention", attrs: { kind: "file", id: "gone", label: "Secret" } },
    ]);
    const seen = () => editor.view.dom.textContent ?? "";
    expect(seen()).toContain("Budget");
    expect(seen()).toContain("No access");
    expect(seen()).not.toMatch(/Old|Secret/);
    fileActions.put(fileWith({ id: "open", title: "Budget 2027", rev: 2 }));
    expect(seen()).toContain("Budget 2027");
  });

  it("is an ordinary @ in an address and in code", async () => {
    const editor = page("");
    type(editor, "ann@cle");
    await listed();
    press(editor, "Enter");
    expect(mentionIn(editor)).toEqual({});
  });

  it("keeps its list open while someone else types in the same line", async () => {
    const { me, them } = forTwo("Ask  about it");
    goTo(me, " about");
    type(me, "@cle");
    await listed();
    goTo(them, "Ask");
    type(them, "Please. ");
    press(me, "Enter");
    expect(mentionIn(them)).toMatchObject({ id: "cleo" });
    expect(them.getText()).toMatch(/^Please\. Ask /);
  });
});

describe("finding words in the page", () => {
  const TEXT = "A door and a **Do**or\n\n- [door](https://example.com)";

  it("sees them whatever their capitals and marks", () => {
    const editor = page(TEXT);
    lookFor(editor, "door");
    expect(findingIn(editor).found).toHaveLength(3);
    lookFor(editor, "window");
    expect(findingIn(editor)).toMatchObject({ found: [], at: -1 });
  });

  it("goes round, and stays at its place while someone else types", () => {
    const { me, them } = forTwo(TEXT);
    goTo(me, "A door");
    lookFor(me, "door");
    step(me, 1);
    const at = findingIn(me).at;
    goTo(them, "A door");
    type(them, "Door! ");
    expect(findingIn(me).at).toBe(at + 1);
    step(me, 1);
    step(me, 1);
    expect(findingIn(me).at).toBe(0);
  });

  it("replaces one and goes to the next, also when the new word holds the old", () => {
    const editor = page("door door door");
    goTo(editor, "door");
    lookFor(editor, "door");
    replaceOne(editor, "door frame");
    replaceOne(editor, "gate");
    expect(textOf(editor)).toBe("door frame gate door");
  });

  it("replaces all at once and undoes it in one step", () => {
    const editor = page(TEXT);
    lookFor(editor, "door");
    replaceEach(editor, "gate");
    expect(textOf(editor)).not.toMatch(/door/i);
    expect(textOf(editor)).toContain("[gate](https://example.com)");
    editor.commands.undo();
    expect(textOf(editor)).toMatch(/A door and a .*\n\n- \[door\]/);
    expect(editor.getText()).not.toContain("gate");
  });

  it("replaces also the ones after those it counts", () => {
    const { schema } = page("").state;
    const { doc, paragraph } = schema.nodes;
    const line = paragraph.create(null, schema.text("a ".repeat(100)));
    const long = doc.create(null, Array(60).fill(line));
    expect(findInPage(long, "a").length).toBeLessThan(6_000);
    expect(findInPage(long, "a", Number.POSITIVE_INFINITY)).toHaveLength(6_000);
  });

  it("starts with the selected words and ends with the found ones", () => {
    const editor = page(TEXT);
    goTo(editor, "door", true);
    openFind(editor);
    expect(findingIn(editor).words).toBe("door");
    closeFind(editor);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe("door");
  });
});

it("lists the headings by how deep they are, and leaves out empty ones", () => {
  const editor = page("## One\n\n#### Deep\n\ntext\n\n## Two");
  editor.commands.insertContentAt(editor.state.doc.content.size, {
    type: "heading",
    attrs: { level: 1 },
  });
  expect(headingsOf(editor.state.doc).map((h) => [h.text, h.depth])).toEqual([
    ["One", 0],
    ["Deep", 2],
    ["Two", 0],
  ]);
});

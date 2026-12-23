import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FEATURES } from "../editors/page/features";
import {
  loadLanguages,
  searchLanguages,
} from "../editors/page/features/blocks/code/languages";
import {
  menuLines,
  searchLines,
} from "../editors/page/features/blocks/handle/menuLines";
import { turnIntoPages } from "../editors/page/features/blocks/intoPage";
import {
  flipAll,
  togglesOf,
} from "../editors/page/features/blocks/looks/openToggles";
import { allUnits } from "../editors/page/features/blocks/model/units";
import {
  recentKeys,
  slashLines,
} from "../editors/page/features/blocks/slash/lines";
import { menuOf, openSlash } from "../editors/page/features/blocks/slash/menu";
import type { OpenPage } from "../editors/page/features/types";
import type { HqFile } from "../types";
import { fileActions } from "../useFiles";
import { draw, drawing, open, press, type } from "./blocksPage";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  localStorage.clear();
  document.body.replaceChildren();
});
const start = (text: string) => {
  editor = open(text);
  return editor;
};
const page = (wanted: string) => expect(draw(editor)).toBe(drawing(wanted));
const menu = () => {
  const found = menuOf(editor);
  if (!found) throw new Error("No menu");
  return found.store.getState();
};
const items = FEATURES.flatMap((f) => f.slash ?? []);
const found = (query: string) => slashLines(items, query).map((l) => l.key);

describe('the "/" menu', () => {
  it("finds things by name and by what else people call them", () => {
    expect(found("heading 1")[0]).toBe("heading1");
    expect(found("h1")[0]).toBe("heading1");
    expect(found("bul")[0]).toBe("bullet");
    expect(found("todo")[0]).toBe("todo");
    expect(found("red")[0]).toBe("tint:red");
    expect(found("turn heading")[0]).toBe("turn:heading1");
    expect(found("qqq")).toEqual([]);
  });
  it("lists what every feature adds, and colors only when asked for", () => {
    const all = found("");
    for (const { key } of items) expect(all).toContain(key);
    expect(all.some((key) => key.startsWith("tint:"))).toBe(false);
  });
  it("offers only what fits in a cell of a table", () => {
    const lines = slashLines(items, "", { onlyText: true });
    expect(lines.every((l) => l.section === "In the text")).toBe(true);
  });
  it("puts what is chosen in place of an empty line", () => {
    start("p ^");
    type(editor, "/callout");
    expect(menu().lines[0].key).toBe("callout");
    press(editor, "Enter");
    type(editor, "words");
    page("! words^");
  });
  it("puts it below a line with words", () => {
    start("p Some words ^");
    type(editor, "/h2");
    press(editor, "Enter");
    page("p Some words\nh2 ^");
  });
  it("turns and colors the line itself", () => {
    start("p Some words ^");
    type(editor, "/turn h1");
    press(editor, "Enter");
    page("h1 Some words ^");
    type(editor, "/red");
    press(editor, "Enter");
    page("h1{red} Some words ^");
  });
  it("moves with the arrows, and starts over after the last", () => {
    start("p ^");
    type(editor, "/");
    const last = menu().lines.length - 1;
    press(editor, "ArrowUp");
    expect(menu().active).toBe(last);
    press(editor, "ArrowDown", "ArrowDown");
    expect(menu().active).toBe(1);
  });
  it("closes with Escape and leaves what was typed", () => {
    start("p ^");
    type(editor, "/he");
    press(editor, "Escape");
    expect(menu().from).toBeNull();
    page("p /he^");
  });
  it("leaves nothing behind when the plus opened it", () => {
    start("p ^");
    openSlash(editor.view);
    press(editor, "Escape");
    page("p ^");
    openSlash(editor.view);
    type(editor, "x");
    press(editor, "Escape");
    page("p /x^");
  });
  it("closes when it was no command after all", () => {
    start("p ^");
    type(editor, "/zz");
    expect(menu().from).not.toBeNull();
    type(editor, "zz");
    expect(menu().from).toBeNull();
  });
  it("does not open in the middle of a word or in code", () => {
    start("p and^");
    type(editor, "/or");
    expect(menu().from).toBeNull();
    editor.destroy();
    start("` a ^");
    type(editor, "/");
    expect(menu().from).toBeNull();
  });
  it("remembers what was used last", () => {
    start("p ^");
    type(editor, "/quote");
    press(editor, "Enter");
    expect(recentKeys()).toEqual(["quote"]);
    const [first] = slashLines(items, "", { recent: recentKeys() });
    expect(first).toMatchObject({ section: "Last used", label: "Quote" });
  });
});

describe("the menu of a block", () => {
  const file = { id: "p", readOnly: false, file: () => ({ id: "p" }) };
  const lines = () =>
    menuLines(
      editor,
      file as unknown as OpenPage,
      allUnits(editor.state.doc),
      FEATURES,
    );
  it("finds a line in the lists of other lines", () => {
    start("p a");
    const [first] = searchLines(lines(), "heading 2");
    expect(first.label).toBe("Turn into heading 2");
    expect(searchLines(lines(), "dup")[0].label).toBe("Duplicate");
  });
  it("shows which kind and color a block has", () => {
    start("h1 a");
    const checked = lines().flatMap((l) =>
      (l.items ?? []).filter((i) => i.checked).map((i) => i.label),
    );
    expect(checked).toEqual(["Heading 1", "Default"]);
  });
});

describe("turning a block into another", () => {
  const turn = (text: string, kind: string, wanted: string) => {
    start(text);
    editor.commands.turnInto(kind as "text");
    editor.state.doc.check();
    page(wanted);
    editor.destroy();
  };
  it("keeps the words and what is inside", () => {
    turn("- one^\n  - two", "toggle", "> one^\n  - two");
    turn("> one^\n  p two", "bullet", "- one^\n  p two");
    turn("- one^\n  p two", "callout", "! one^\n  p two");
  });
  it("leaves what was inside below a kind that holds nothing", () => {
    turn("- one^\n  p two", "heading2", "h2 one^\np two");
  });
  it("keeps the id, so that links and comments still find it", () => {
    start("p one^");
    const id = editor.state.doc.firstChild?.attrs.blockId;
    editor.commands.turnInto("heading1");
    expect(editor.state.doc.firstChild?.attrs.blockId).toBe(id);
  });
});

describe("turning blocks into pages", () => {
  const inPage = { id: "p", readOnly: false } as OpenPage;
  const making = (then: () => void = () => {}) =>
    vi.spyOn(fileActions, "create").mockImplementation(async (input) => {
      then();
      return { id: `new:${input.title}` } as HqFile;
    });
  const links = () => {
    const all: string[] = [];
    editor.state.doc.descendants(({ type, attrs }) => {
      if (type.name === "pageLink") all.push(attrs.id);
    });
    return all;
  };
  afterEach(() => vi.restoreAllMocks());

  it("takes the words as the title and what belongs to it as the page", async () => {
    start("- one^\n  - two\n    - three\np four\n~p five");
    const create = making();
    await turnIntoPages(editor, inPage);
    press(editor, "ArrowDown", "Escape");
    await turnIntoPages(editor, inPage);
    const made = create.mock.calls.map(([input]) => input);
    expect(made.map((m) => [m.title, m.parentId])).toEqual([
      ["one", "p"],
      ["four", "p"],
    ]);
    const text = made.map((m) => {
      const { content } = m.doc as JSONContent;
      return JSON.stringify(content).match(/(?<="text":")[^"]+/g);
    });
    expect(text).toEqual([["two", "three"], ["five"]]);
    expect(links()).toEqual(["new:one", "new:four"]);
    expect(editor.state.doc.childCount).toBe(2);
    editor.commands.undo();
    editor.commands.undo();
    expect(draw(editor)).toContain("- one^\n  - two\n    - three\np four");
  });
  it("leaves the block when someone wrote in it meanwhile", async () => {
    start("p one^");
    const trash = vi.spyOn(fileActions, "trash").mockResolvedValue(undefined);
    making(() => type(editor, "x"));
    await turnIntoPages(editor, inPage);
    page("p onex^");
    expect(trash).toHaveBeenCalledWith("new:one");
  });
});

describe("toggles", () => {
  it("stay open on this device and change nothing in the page", () => {
    start("> one\n> two");
    const before = JSON.stringify(editor.getJSON());
    const [one] = allUnits(editor.state.doc);
    togglesOf(editor.state)?.set(one.node.attrs.blockId, false);
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    const open = togglesOf(editor.state);
    expect(open?.has(one.node.attrs.blockId)).toBe(false);
    expect(Object.values({ ...localStorage }).join()).not.toContain(
      one.node.attrs.blockId,
    );
  });
  it("open and close all at once, and keep the caret in sight", () => {
    start("> one\n  p in^\n> two");
    flipAll(editor.state, editor.view.dispatch);
    page("> one^\n  p in\n> two");
    const open = togglesOf(editor.state);
    const isOpen = () =>
      allUnits(editor.state.doc)
        .filter((u) => u.node.type.name === "details")
        .map((u) => open?.has(u.node.attrs.blockId));
    expect(isOpen()).toEqual([false, false]);
    flipAll(editor.state, editor.view.dispatch);
    expect(isOpen()).toEqual([true, true]);
  });
});

describe("what an empty line says", () => {
  const hinted = () => editor.view.dom.querySelectorAll(".b-hint").length;
  it("is only said for plain text where the caret is", () => {
    start("p ^\np\nh1");
    expect(hinted()).toBe(1);
    expect(editor.view.dom.querySelector("h1")?.className).toBe("is-empty");
    type(editor, "a");
    expect(hinted()).toBe(0);
  });
});

describe("languages of code", () => {
  it("finds one by its name and its short name", async () => {
    const all = await loadLanguages();
    expect(searchLanguages(all, "py")[0].name).toBe("Python");
    expect(searchLanguages(all, "typescript")[0].id).toBe("typescript");
    expect(searchLanguages(all, "no such thing")).toEqual([]);
  });
});

vi.setConfig({ testTimeout: 15_000 });

import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { draw, drawing, open, press, type } from "./blocksPage";

let editor: Editor;
const gives = (before: string, act: (e: Editor) => void, wanted: string) => {
  editor = open(before);
  const was = draw(editor);
  act(editor);
  editor.state.doc.check();
  expect(draw(editor)).toBe(drawing(wanted));
  editor.commands.undo();
  expect(draw(editor)).toBe(was);
};
const erase = (e: Editor) => press(e, "Backspace");
afterEach(() => {
  editor?.destroy();
  localStorage.clear();
  document.body.replaceChildren();
});

describe("deleting text over several blocks", () => {
  it("joins the last line to the first", () => {
    gives("p on^e\np two\nh1 th^ree", erase, "p on^ree");
    gives("h1 on^e\n- two\n- th^ree\n- four", erase, "h1 on^ree\n- four");
    gives("- on^e\n---\n1. two\n2. th^ree", erase, "- on^ree");
  });
  it("keeps what is inside the last block", () => {
    gives("p on^e\n- two\n- ^three\n  - in", erase, "p on^three\n- in");
    gives("- on^e\n- two^\n  - in\n- three", erase, "- on^\n- in\n- three");
    gives("p on^e\n> t^wo\n  p in", erase, "p on^wo\np in");
  });
  it("keeps what comes after the last line in the block around it", () => {
    gives(
      "p on^e\n- two\n  - a\n  - b^c\n    - in\n  - d",
      erase,
      "p on^c\n- in\n- d",
    );
    gives("p on^e\n! two\n  p a^b\n  p c", erase, "p on^b\np c");
  });
  it("starts inside a block and ends below it", () => {
    gives("- one\n  - t^wo\n  - three\np f^our", erase, "- one\n  - t^our");
    gives("> o^ne\n  p two\n  p th^ree\n  p four", erase, "> o^ree\n  p four");
  });
  it("closes a column that lost everything", () => {
    gives(
      "|||\n  |\n    p o^ne\n    p two\n  |\n    p th^ree\np four",
      erase,
      "p o^ree\np four",
    );
    gives(
      "p o^ne\n|||\n  |\n    p two\n  |\n    p th^ree\n    p four",
      erase,
      "p o^ree\np four",
    );
  });
  it("brings lines of code into text as lines, and the other way round", () => {
    gives("p o^ne\n` a\\nb^c\\nd", erase, "p o^c\\nd");
    gives("` o^ne\np t^wo", erase, "` o^wo");
  });
  it("does the same for typing and Enter", () => {
    const text = "p on^e\n- two\n- ^three\n  - in";
    gives(text, (e) => type(e, "x"), "p onx^three\n- in");
    gives(text, (e) => press(e, "Enter"), "p on\np ^three\n- in");
    gives(text, (e) => press(e, "Delete"), "p on^three\n- in");
  });
});

describe("pasting whole blocks", () => {
  /** Pastes what was copied in another page, as the browser passes it on. */
  const paste = (text: string) => (e: Editor) => {
    const from = open(text);
    press(from, "Escape", "Mod-a");
    const copied = from.view.serializeForClipboard(
      from.state.selection.content(),
    );
    from.destroy();
    const data: Record<string, string> = {
      "text/html": copied.dom.innerHTML,
      "text/plain": copied.text,
    };
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, {
      clipboardData: { files: [], getData: (kind: string) => data[kind] ?? "" },
    });
    e.view.dom.dispatchEvent(event);
  };
  it("puts them in place of an empty line, with the caret behind them", () => {
    gives("p a\np ^\np b", paste("- x\n- y"), "p a\n- x\n- y^\np b");
    gives("- a\n- ^\n- b", paste("- x\n- y"), "- a\n- x\n- y^\n- b");
    gives("p ^", paste("h1 x\n> y"), "h1 x\n> y^");
  });
  it("puts them below a line with words, which stays whole", () => {
    gives("p a^b\np c", paste("h1 x\np y"), "p ab\nh1 x\np y^\np c");
    gives("p a^b\n~p c", paste("p y"), "p ab\n~p c\np y^");
  });
  it("puts them in place of selected text, and below selected blocks", () => {
    gives("p ^a\np b^\np c", paste("- x"), "- x^\np c");
    editor = open("p a^\np c");
    press(editor, "Escape");
    paste("- x")(editor);
    expect(draw(editor)).toBe(drawing("p a\n- x^\np c"));
    editor.commands.undo();
    expect(draw(editor)).toBe(drawing("* p a\np c"));
  });
  it("keeps columns out of lists", () => {
    const row = "|||\n  |\n    p x\n  |\n    p y";
    gives(
      "- a^\n- b\np c",
      paste(row),
      "- a\n- b\n|||\n  |\n    p x\n  |\n    p y^\np c",
    );
  });
  it("leaves code and words alone", () => {
    gives("` a^b", paste("p x\np y"), "` ax\\n\\ny^b");
  });
});

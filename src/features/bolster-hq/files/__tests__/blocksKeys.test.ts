import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { togglesOf } from "../editors/page/features/blocks/looks/openToggles";
import { draw, drawing, open, press, type } from "./blocksPage";

let editor: Editor;
/** Opens a page, does something and compares what is there then. */
const gives = (before: string, act: (e: Editor) => void, wanted: string) => {
  editor = open(before);
  act(editor);
  editor.state.doc.check();
  expect(draw(editor)).toBe(drawing(wanted));
};
const keys =
  (...all: string[]) =>
  (e: Editor) =>
    press(e, ...all);
afterEach(() => {
  editor?.destroy();
  localStorage.clear();
  document.body.replaceChildren();
});

describe("Enter", () => {
  it("splits text, and puts an empty line above when at its start", () => {
    gives("p one^two", keys("Enter"), "p one\np ^two");
    gives("p ^one", keys("Enter"), "p\np ^one");
  });
  it("goes on with text after a title", () => {
    gives("h1 Title^", keys("Enter"), "h1 Title\np ^");
    gives("h2 Ti^tle", keys("Enter"), "h2 Ti\np ^tle");
    gives("h2 ^Title", keys("Enter"), "p\nh2 ^Title");
  });
  it("goes on with a list and leaves it on an empty line", () => {
    gives("- one^", keys("Enter"), "- one\n- ^");
    gives("[x] one^", keys("Enter"), "[x] one\n[ ] ^");
    gives("- one\n- ^", keys("Enter"), "- one\np ^");
    gives("- one\n  - ^", keys("Enter"), "- one\n- ^");
    gives("- one\n- ^\n- two", keys("Enter"), "- one\np ^\n- two");
  });
  it("keeps the number of a list when a line in it is left", () => {
    gives("1. one\n2. two^", keys("Enter"), "1. one\n2. two\n3. ^");
  });
  it("writes in an open toggle and below a closed one", () => {
    gives("> one^", keys("Enter"), "> one\n  p ^");
    gives("> one^\n  p in", keys("Enter"), "> one\n  p ^\n  p in");
    gives(
      "> one^\n  p in",
      (e) => {
        togglesOf(e.state)?.setAll(
          [e.state.doc.firstChild?.attrs.blockId],
          false,
        );
        press(e, "Enter");
      },
      "> one\n  p in\n> ^",
    );
    gives("> ^", keys("Enter"), "p ^");
  });
  it("leads out of a quote, a callout and a toggle", () => {
    gives("q words^", keys("Enter"), "q words\np ^");
    gives("! words^", keys("Enter"), "! words\n  p ^");
    gives("! words\n  p ^", keys("Enter"), "! words\np ^");
    gives("> title\n  p one\n  p ^", keys("Enter"), "> title\n  p one\np ^");
  });
  it("goes back one step from text that was moved in", () => {
    gives("p one\n~p ^", keys("Enter"), "p one\np ^");
    gives("p one\n~p two^", keys("Enter"), "p one\n~p two\n~p ^");
  });
  it("keeps the space at the start of a line of code", () => {
    gives(
      "` if x:^",
      (e) => {
        type(e, "  ");
        press(e, "Enter");
      },
      "` if x:  \\n^",
    );
    gives(
      "` a^",
      (e) => {
        press(e, "Enter", "Tab");
        type(e, "b");
        press(e, "Enter");
        type(e, "c");
      },
      "` a\\n  b\\n  c^",
    );
  });
});

describe("Backspace at the start of a line", () => {
  it("makes text of any other kind first", () => {
    gives("p a\nh1 ^one", keys("Backspace"), "p a\np ^one");
    gives("- one\n- ^two", keys("Backspace"), "- one\np ^two");
    gives("q ^one", keys("Backspace"), "p ^one");
    gives("! ^one\n  p two", keys("Backspace"), "p ^one\np two");
    gives("> ^one\n  p two", keys("Backspace"), "p ^one\n~p two");
    gives("` ^one", keys("Backspace"), "p ^one");
  });
  it("keeps what is inside a list line below it", () => {
    gives("- ^one\n  - two", keys("Backspace"), "p ^one\n~- two");
  });
  it("then moves out, and only then joins the text above", () => {
    gives("p one\n~p ^two", keys("Backspace"), "p one\np ^two");
    gives("p one\np ^two", keys("Backspace"), "p one^two");
    gives(
      "- one\n  - two\np ^three",
      keys("Backspace"),
      "- one\n  - two^three",
    );
  });
  it("selects a divider before it deletes it", () => {
    gives("p a\n---\np ^b", keys("Backspace", "Backspace"), "p a^\np b");
  });
  it("does nothing at the very top", () => {
    gives("p ^one", keys("Backspace"), "p ^one");
  });
});

describe("Delete at the end of a line", () => {
  it("takes up the next line", () => {
    gives("p one^\np two", keys("Delete"), "p one^two");
    gives("p one^\n- two\n  - three", keys("Delete"), "p one^two\n- three");
    gives("p ^\nh1 two", keys("Delete"), "h1 ^two");
  });
});

describe("Tab and Shift+Tab", () => {
  it("moves a line of a list in below the one above it, and out again", () => {
    gives("- one\n- ^two", keys("Tab"), "- one\n  - ^two");
    gives("- one\n  - ^two", keys("Shift-Tab"), "- one\n- ^two");
    gives("- ^one", keys("Tab"), "- ^one");
  });
  it("puts text into the list, toggle or callout above it", () => {
    gives("- one\np ^two", keys("Tab"), "- one\n  p ^two");
    gives("> one\np ^two", keys("Tab"), "> one\n  p ^two");
    gives("! one\np ^two", keys("Tab"), "! one\n  p ^two");
  });
  it("only moves text in below text", () => {
    gives("p one\np ^two", keys("Tab"), "p one\n~p ^two");
    gives("p one\np ^two", keys("Tab", "Tab"), "p one\n~p ^two");
    gives("h1 one\np ^two", keys("Tab"), "h1 one\np ^two");
  });
  it("takes along what belongs to the block", () => {
    gives(
      "- one\n- ^two\n  - three",
      keys("Tab"),
      "- one\n  - ^two\n    - three",
    );
    gives("p a\np ^b\n~p c", keys("Tab"), "p a\n~p ^b\n~~p c");
  });
  it("leaves the ones after it where they are on the screen", () => {
    gives(
      "- one\n  - ^two\n  - three",
      keys("Shift-Tab"),
      "- one\n- ^two\n  - three",
    );
  });
  it("moves lines of code", () => {
    gives("` a^", keys("Tab"), "` a  ^");
    gives("` ^a\\nb^", keys("Tab"), "`   ^a\\n  b^");
    gives("`   a^", keys("Shift-Tab"), "` a^");
  });
});

describe("the other keys", () => {
  it("ticks to-dos and opens toggles with Mod+Enter", () => {
    gives("[ ] one^", keys("Mod-Enter"), "[x] one^");
    gives("[x] one^", keys("Mod-Enter"), "[ ] one^");
    gives("p one^", keys("Mod-Enter"), "p one^");
    editor = open("> one^");
    const id = editor.state.doc.firstChild?.attrs.blockId;
    press(editor, "Mod-Enter");
    expect(togglesOf(editor.state)?.has(id)).toBe(false);
  });
  it("leads out of code with Mod+Enter", () => {
    gives("` one^", keys("Mod-Enter"), "` one\np ^");
  });
  it("changes the kind with a number", () => {
    gives("p one^", keys("Mod-Alt-1"), "h1 one^");
    gives("h1 one^", keys("Mod-Shift-5"), "- one^");
    gives("- one^", keys("Mod-Alt-0"), "p one^");
    gives("p one^", keys("Mod-Alt-7"), "> one^");
    gives("p one^", keys("Mod-Alt-8"), "` one^");
  });
  it("copies a block with what is in it", () => {
    gives("- one^\n  - two", keys("Mod-d"), "- one\n  - two\n- one^\n  - two");
  });
  it("moves a block up and down, also out of the one it is in", () => {
    gives("p one\np two^", keys("Mod-Shift-ArrowUp"), "p two^\np one");
    gives(
      "p one^\n- two\n  - three",
      keys("Mod-Shift-ArrowDown"),
      "- two\n  - three\np one^",
    );
    gives("- one\n  - two^", keys("Mod-Shift-ArrowUp"), "- two^\n- one");
  });
});

describe("typing rules", () => {
  const typed = (text: string) => (e: Editor) => type(e, text);
  it("makes a block of what is typed at the start of a line", () => {
    gives("p ^", typed("# a"), "h1 a^");
    gives("p ^", typed("### a"), "h3 a^");
    gives("p ^", typed("- a"), "- a^");
    gives("p ^", typed("* a"), "- a^");
    gives("p ^", typed("1. a"), "1. a^");
    gives("p ^", typed("3. a"), "3. a^");
    gives("p ^", typed("a. x"), "a. x^");
    gives("p ^", typed("i. x"), "i. x^");
    gives("p ^", typed("[] a"), "[ ] a^");
    gives("p ^", typed("[ ] a"), "[ ] a^");
    gives("p ^", typed("[x] a"), "[x] a^");
    gives("p ^", typed("> a"), "> a^");
    gives("p ^", typed('" a'), "q a^");
    gives("p ^", typed("```a"), "` a^");
    gives("p ^", typed("---a"), "---\np a^");
  });
  it("works in front of words that are there", () => {
    gives("p ^words", typed("## "), "h2 ^words");
    gives("p ^words", typed("> "), "> ^words");
    gives("h1 ^words", typed("- "), "- ^words");
  });
  it("goes on with the numbered list above", () => {
    gives("1. one\np ^", typed("1. a"), "1. one\n2. a^");
  });
  it("leaves the middle of a line and code alone", () => {
    gives("p a^", typed(" # b"), "p a # b^");
    gives("` ^", typed("# b"), "` # b^");
    gives("p ^", typed("5 - 3"), "p 5 - 3^");
  });
  it("gives back the letters with Backspace or undo", () => {
    const back = (e: Editor) => {
      type(e, "# ");
      press(e, "Backspace");
    };
    gives("p ^", back, "p # ^");
    gives(
      "p ^",
      (e) => {
        type(e, "- ");
        e.commands.undo();
      },
      "p - ^",
    );
  });
  it("stays in a callout", () => {
    gives("! ^", typed("- a"), "!\n  - a^");
  });
});

describe("selecting blocks", () => {
  it("selects with Escape, moves with the arrows and writes on with Enter", () => {
    gives("p one^\np two", keys("Escape"), "* p one\np two");
    gives("p one^\np two", keys("Escape", "ArrowDown"), "p one\n* p two");
    gives("p one^\np two", keys("Escape", "Escape"), "p one^\np two");
    gives(
      "p one^\np two",
      keys("Escape", "ArrowDown", "Enter"),
      "p one\np two^",
    );
    gives("- a^\n  - b\n- c", keys("Escape", "ArrowDown"), "- a\n  * - b\n- c");
  });
  it("adds and takes back blocks with Shift", () => {
    const start = "p a^\np b\np c";
    gives(start, keys("Escape", "Shift-ArrowDown"), "* p a\n* p b\np c");
    gives(
      start,
      keys("Escape", "Shift-ArrowDown", "Shift-ArrowDown", "Shift-ArrowUp"),
      "* p a\n* p b\np c",
    );
    gives(
      "p a\np b\np c^",
      keys("Escape", "Shift-ArrowUp"),
      "p a\n* p b\n* p c",
    );
  });
  it("selects the words, the block, then the page with Mod+A", () => {
    gives("p one^\np two", keys("Mod-a"), "p ^one^\np two");
    gives("p one^\np two", keys("Mod-a", "Mod-a"), "* p one\np two");
    gives("p one^\np two", keys("Mod-a", "Mod-a", "Mod-a"), "* p one\n* p two");
  });
  it("deletes, copies, moves and turns all of them", () => {
    const two = ["Escape", "Shift-ArrowDown"];
    const start = "p a^\np b\np c";
    gives(start, keys(...two, "Backspace"), "p ^c");
    gives(start, keys(...two, "Mod-d"), "p a\np b\n* p a\n* p b\np c");
    gives(start, keys(...two, "Mod-Shift-ArrowDown"), "p c\n* p a\n* p b");
    gives(start, keys(...two, "Mod-Alt-5"), "* - a\n* - b\np c");
    gives(
      start,
      (e) => {
        press(e, ...two);
        e.commands.tintBlocks("red");
      },
      "* p{red} a\n* p{red} b\np c",
    );
  });
  it("moves all of them in and out", () => {
    gives(
      "- x\n- a^\n- b",
      keys("Escape", "Shift-ArrowDown", "Tab"),
      "- x\n  * - a\n  * - b",
    );
    gives(
      "- x\n  - a^\n  - b",
      keys("Escape", "Shift-ArrowDown", "Shift-Tab"),
      "- x\n* - a\n* - b",
    );
  });
  it("replaces them with what is typed", () => {
    gives(
      "p a^\np b\np c",
      (e) => {
        press(e, "Escape", "Shift-ArrowDown");
        type(e, "x");
      },
      "p x^\np c",
    );
  });
});

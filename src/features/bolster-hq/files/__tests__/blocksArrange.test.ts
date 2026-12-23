import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  canDrop,
  type Choice,
  dropUnits,
  type Place,
  placeAt,
  placesAbove,
  placesBelow,
} from "../editors/page/features/blocks/handle/drop";
import {
  resized,
  setShares,
} from "../editors/page/features/blocks/model/columns";
import {
  allUnits,
  lineOf,
  type Unit,
} from "../editors/page/features/blocks/model/units";
import { BlockSelection } from "../editors/page/features/blocks/select/BlockSelection";
import { selectIds } from "../editors/page/features/blocks/select/chosen";
import { newUndoStep } from "../editors/page/features/blocks/keys/step";
import { draw, drawing, open, press, type } from "./blocksPage";

let editor: Editor;
afterEach(() => {
  editor?.destroy();
  localStorage.clear();
  document.body.replaceChildren();
});

/** The block whose own words these are. */
function block(words: string): Unit {
  const found = allUnits(editor.state.doc).find(
    (unit) => (lineOf(unit)?.node ?? unit.node).textContent === words,
  );
  if (!found) throw new Error(`No block with "${words}"`);
  return found;
}
const drop = (names: string[], place: Place, isCopy = false) => {
  const { tr, doc } = editor.state;
  const units = names.map(block);
  expect(canDrop(doc, units, place)).toBe(true);
  selectIds(tr, dropUnits(tr, units, place, isCopy));
  editor.view.dispatch(tr);
  editor.state.doc.check();
};
const page = (wanted: string) => expect(draw(editor)).toBe(drawing(wanted));
/** Each place as "how far in, and what it is". */
const told = (choices: Choice[]) =>
  choices.map(
    ({ place, under, steps }) =>
      `${place.is} ${lineOf(under)?.node.textContent}+${steps}`,
  );
const below = (words: string) => placesBelow(editor.state.doc, block(words));

describe("where blocks can be dropped", () => {
  it("offers every depth below the last line of a list", () => {
    editor = open("- one\n  - two\np three");
    expect(told(below("two"))).toEqual([
      "inside two+1",
      "between two+0",
      "between one+0",
    ]);
  });
  it("offers one place where only one is possible", () => {
    editor = open("- one\n  - two\np three");
    expect(told(below("one"))).toEqual(["between two+0"]);
    expect(told(placesAbove(editor.state.doc, block("one")))).toEqual([
      "between one+0",
    ]);
  });
  it("does not go into a toggle that hides what is in it", () => {
    editor = open("> toggle\n  p in it\np after");
    expect(
      told(placesBelow(editor.state.doc, block("toggle"), () => false)),
    ).toEqual(["inside toggle+1", "between toggle+0"]);
    expect(told(below("toggle"))).toEqual(["between in it+0"]);
  });
  it("takes the innermost place that starts before the pointer", () => {
    editor = open("- one\n  - two\np three");
    const left = ({ under, steps }: Choice) =>
      (under.node.textContent === "two" ? 24 : 0) + steps * 24;
    const at = (x: number) =>
      placeAt(below("two"), x, left)?.under.node.textContent;
    expect(told([placeAt(below("two"), 60, left) as Choice])).toEqual([
      "inside two+1",
    ]);
    expect(at(30)).toBe("two");
    expect(at(-50)).toBe("onetwo");
  });
  it("never puts a block in itself", () => {
    editor = open("- one\n  - two\np three");
    const { doc } = editor.state;
    const one = [block("one")];
    expect(canDrop(doc, one, { is: "inside", target: block("two") })).toBe(
      false,
    );
    expect(
      canDrop(doc, one, { is: "beside", target: block("one"), side: "left" }),
    ).toBe(false);
  });
});

describe("dropping", () => {
  const between = (above: string, indent = 0): Place => {
    const { pos, node } = block(above);
    return { is: "between", pos: pos + node.nodeSize, indent };
  };
  it("keeps the kind of a line that leaves its list", () => {
    editor = open("1. one\n2. two\n3. three\np after");
    drop(["two"], between("after"));
    page("1. one\n2. three\np after\n* 1. two");
  });
  it("splits a list for what is not a line of it", () => {
    editor = open("- one\n- two\np words");
    drop(["words"], between("one"));
    page("- one\n* p words\n- two");
  });
  it("goes on with the list that it is dropped next to", () => {
    editor = open("- one\np words\n- two");
    drop(["two"], between("one"));
    page("- one\n* - two\np words");
  });
  it("moves several, wherever each of them was", () => {
    editor = open("p a\n- b\n  - c\np d\np e");
    drop(["a", "c"], between("d"));
    page("- b\np d\n* p a\n* - c\np e");
  });
  it("puts blocks into a line of a list, a toggle and a callout", () => {
    for (const mark of ["-", ">", "!", "q"]) {
      editor = open(`${mark} here\np words`);
      drop(["words"], { is: "inside", target: block("here") });
      page(`${mark} here\n  * p words`);
      editor.destroy();
    }
  });
  it("leaves the first ones where they are when copying", () => {
    editor = open("p a\n- b\n  - c");
    drop(["b"], between("a"), true);
    page("p a\n* - b\n  - c\n- b\n  - c");
    const ids = allUnits(editor.state.doc).map((u) => u.node.attrs.blockId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("is one step to undo", () => {
    editor = open("p a\n- b\np c", new Y.Doc());
    const before = draw(editor).replaceAll("^", "");
    newUndoStep(editor.state);
    drop(["b"], between("c"));
    editor.commands.undo();
    expect(draw(editor).replace(/[\^]|\* /g, "")).toBe(before);
  });
});

describe("columns", () => {
  it("are made by dropping a block beside another", () => {
    editor = open("p a\np b\np c");
    drop(["c"], { is: "beside", target: block("a"), side: "right" });
    page("|||\n  |\n    p a\n  |\n    * p c\np b");
  });
  it("become more beside one there is, up to five", () => {
    editor = open("|||\n  |\n    p a\n  |\n    p b\np c\np d\np e\np f");
    const beside = (words: string): Place => ({
      is: "beside",
      target: block(words),
      side: "left",
    });
    drop(["c"], beside("b"));
    page("|||\n  |\n    p a\n  |\n    * p c\n  |\n    p b\np d\np e\np f");
    drop(["d"], beside("a"));
    drop(["e"], beside("a"));
    expect(canDrop(editor.state.doc, [block("f")], beside("a"))).toBe(false);
  });
  it("are gone when only one is left", () => {
    editor = open("|||\n  |\n    p a\n  |\n    p b\np c");
    const { pos, node } = block("c");
    drop(["b"], { is: "between", pos: pos + node.nodeSize, indent: 0 });
    page("p a\np c\n* p b");
  });
  it("get wider and narrower without changing what the others have", () => {
    const [a, b, c] = resized([1, 1, 1], 1, 100, 900);
    expect(a).toBeGreaterThan(1);
    expect(a + b).toBeCloseTo(2);
    expect(c).toBe(1);
    // Never so narrow that nothing fits.
    expect(resized([1, 1], 1, 5_000, 900)[1]).toBeGreaterThan(0.2);
  });
  it("remember how wide they are", () => {
    editor = open("|||\n  |\n    p a\n  |\n    p b");
    const { tr } = editor.state;
    const [row] = allUnits(editor.state.doc);
    setShares(tr, row, [1.5, 0.5]);
    editor.view.dispatch(tr);
    expect(editor.state.doc.firstChild?.firstChild?.attrs.width).toBe(1.5);
  });
});

describe("with someone else in the page", () => {
  /** Two people with the same page open. */
  const both = (text: string) => {
    const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
    const pass = (from: Y.Doc, to: Y.Doc) =>
      from.on("update", (update: Uint8Array, origin: unknown) => {
        if (origin !== "passed") Y.applyUpdate(to, update, "passed");
      });
    pass(mine, theirs);
    pass(theirs, mine);
    editor = open(text, mine);
    return open("", theirs);
  };
  it("keeps the selected blocks while they write above", () => {
    const other = both("p a\np b\n- c");
    const { tr } = editor.state;
    selectIds(
      tr,
      [block("b"), block("c")].map((u) => u.node.attrs.blockId),
    );
    editor.view.dispatch(tr);
    other.commands.insertContentAt(0, {
      type: "paragraph",
      content: [{ type: "text", text: "new" }],
    });
    other.commands.insertContentAt(8, "B");
    expect(editor.state.selection).toBeInstanceOf(BlockSelection);
    expect(draw(editor)).toContain("* p b");
    expect(draw(editor)).toContain("* - c");
    press(editor, "Backspace");
    expect(draw(other)).not.toContain("- c");
    expect(draw(other)).toContain("p new");
    other.destroy();
  });
  it("keeps the caret with its words while they arrange the block", () => {
    /** The caret is mine, and the others do something with the same block. */
    const mineAfter = (text: string, act: (other: Editor) => void) => {
      const other = both(text);
      const at = (words: string) => (lineOf(block(words))?.pos ?? 0) + 1;
      other.commands.setTextSelection(at("the words") + 4);
      editor.commands.setTextSelection(at("the words") + 7);
      act(other);
      const drawn = draw(editor);
      other.destroy();
      editor.destroy();
      return drawn;
    };
    const text = "p a\np the words\np b";
    const pressed = (...keys: string[]) =>
      mineAfter(text, (e) => press(e, ...keys));
    expect(pressed("Mod-Alt-5")).toBe(drawing("p a\n- the wor^ds\np b"));
    expect(pressed("Mod-Alt-7")).toBe(drawing("p a\n> the wor^ds\np b"));
    expect(pressed("Mod-Shift-ArrowUp")).toBe(
      drawing("p the wor^ds\np a\np b"),
    );
    expect(pressed("Enter")).toBe(drawing("p a\np the \np wor^ds\np b"));
    expect(pressed("Enter", "Enter")).toBe(
      drawing("p a\np the \np\np wor^ds\np b"),
    );
    const joined = mineAfter(text, (e) => {
      e.commands.setTextSelection((lineOf(block("the words"))?.pos ?? 0) + 1);
      press(e, "Backspace");
    });
    expect(joined).toBe(drawing("p athe wor^ds\np b"));
    const nested = mineAfter("- a\n- the words\n- b", (e) => press(e, "Tab"));
    expect(nested).toBe(drawing("- a\n  - the wor^ds\n- b"));
  });
  it("keeps the last letters, which the others had not seen yet", async () => {
    const typing = async (last: string, act: (other: Editor) => void) => {
      const docs = [new Y.Doc(), new Y.Doc()];
      const meet = () => {
        const [a, b] = docs.map((doc) => Y.encodeStateAsUpdate(doc));
        Y.applyUpdate(docs[0], b);
        Y.applyUpdate(docs[1], a);
      };
      editor = open("p a\np the words\np b", docs[0]);
      meet();
      const other = open("", docs[1]);
      const at = lineOf(block("the words"))?.pos ?? 0;
      editor.commands.setTextSelection(at + 10);
      type(editor, "!");
      meet();
      type(editor, last);
      other.commands.setTextSelection(at + 5);
      act(other);
      meet();
      await Promise.resolve();
      type(editor, " on");
      meet();
      const [mine, theirs] = [editor, other].map(draw);
      expect(theirs.replace("^", "")).toBe(mine.replace("^", ""));
      other.destroy();
      editor.destroy();
      return mine;
    };
    expect(await typing(" and", (e) => press(e, "Mod-Alt-5"))).toBe(
      drawing("p a\n- the words! and on^\np b"),
    );
    expect(await typing(" and", (e) => press(e, "Enter"))).toBe(
      drawing("p a\np the \np words! and on^\np b"),
    );
    // Not when they delete it, which they can only do once they saw it.
    const last = { from: 13, to: 14 };
    expect(await typing("", (e) => e.commands.deleteRange(last))).toBe(
      drawing("p a\np the words on^\np b"),
    );
  });
  it("does not put back what others typed at the caret and took away", async () => {
    for (const isEditable of [true, false]) {
      const docs = [new Y.Doc(), new Y.Doc()];
      const meet = () => {
        const [a, b] = docs.map((doc) => Y.encodeStateAsUpdate(doc));
        Y.applyUpdate(docs[0], b);
        Y.applyUpdate(docs[1], a);
      };
      editor = open("p a\np the words^", docs[0]);
      type(editor, " here");
      meet();
      editor.setEditable(isEditable);
      const other = open("", docs[1]);
      const end = other.state.doc.content.size - 1;
      other.commands.setTextSelection(end);
      type(other, " /todo");
      meet();
      // Behind what they typed, as if it were this person's own.
      editor.commands.setTextSelection(end + 6);
      const { tr } = other.state;
      other.view.dispatch(tr.delete(end, end + 6));
      press(other, "Mod-Alt-4");
      meet();
      await Promise.resolve();
      expect(draw(editor).replace("^", "")).toBe(
        drawing("p a\n[ ] the words here"),
      );
      other.destroy();
      editor.destroy();
    }
  });
  it("only takes back what this person did", () => {
    const other = both("p a\np b");
    editor.commands.setTextSelection(2);
    press(editor, "Mod-d");
    other.commands.insertContentAt(other.state.doc.content.size, {
      type: "paragraph",
      content: [{ type: "text", text: "theirs" }],
    });
    editor.commands.undo();
    page("p a^\np b\np theirs");
    other.destroy();
  });
});

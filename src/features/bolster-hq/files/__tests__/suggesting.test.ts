import {
  markdownToPage,
  pageSchema,
  pageToMarkdown,
  settle as settleJson,
} from "@hq-shared/page/format.mjs";
import {
  deleteSelection,
  joinBackward,
  setBlockType,
  splitBlock,
  toggleMark,
  wrapIn,
} from "@tiptap/pm/commands";
import type { Node } from "@tiptap/pm/model";
import { sinkListItem, splitListItem } from "@tiptap/pm/schema-list";
import {
  type Command,
  EditorState,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import { addColumnAfter, addRowAfter, deleteColumn } from "@tiptap/pm/tables";
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { editorExtensions } from "../editors/page/extensions";
import {
  changeAt,
  changesIn,
} from "../editors/page/features/together/suggesting/changes";
import {
  type Mode,
  setMode,
} from "../editors/page/features/together/suggesting/mode";
import { settleSuggestions } from "../editors/page/features/together/suggesting/ShowSuggestions";
import { settle } from "../editors/page/features/together/suggesting/settle";
import { asSuggestion } from "../editors/page/features/together/suggesting/suggestion";
import { keepsPage } from "../editors/page/features/together/suggesting/withdrawn";
import type { OpenPage } from "../editors/page/features/types";
import type { HqFile } from "../types";

const ana = { id: "s1", user: "ana" };
const open = (markdown: string) =>
  EditorState.create({
    doc: pageSchema.nodeFromJSON(markdownToPage(markdown)),
  });

/** Puts the cursor, or a selection, at some text. */
function at(state: EditorState, text: string, end = text) {
  let from = -1;
  let to = -1;
  state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    if (from < 0 && node.text?.includes(text))
      from = pos + node.text.indexOf(text);
    if (node.text?.includes(end))
      to = pos + node.text.indexOf(end) + end.length;
  });
  return (kind: "before" | "after" | "around") =>
    state.apply(
      state.tr.setSelection(
        kind === "around"
          ? TextSelection.create(state.doc, from, to)
          : TextSelection.create(state.doc, kind === "before" ? from : to),
      ),
    );
}

/** Does something the way it is done in suggesting mode. */
const suggest = (
  state: EditorState,
  act: Command | ((tr: Transaction) => Transaction),
  by = ana,
  mayReject = true,
) => {
  let wanted: Transaction | undefined;
  if (act.length === 1)
    wanted = (act as (t: Transaction) => Transaction)(state.tr);
  else
    (act as Command)(state, (tr) => {
      wanted = tr;
    });
  if (!wanted) throw new Error("Nothing happened");
  const tr = asSuggestion(wanted, state, by, mayReject);
  tr.doc.check();
  return { state: state.apply(tr), wanted: wanted.doc };
};
const type = (text: string) => (tr: Transaction) => tr.insertText(text);

const accepted = (doc: Node) => pageToMarkdown(settleJson(doc.toJSON(), true));
const rejected = (doc: Node) => pageToMarkdown(settleJson(doc.toJSON(), false));
/** ~struck out~ and +added+, block by block. */
const drawn = (doc: Node) => {
  const draw = (node: Node): string => {
    const sign = { insertion: "+", deletion: "~" };
    if (node.isText) {
      const kind = node.marks.find((m) => m.type.name in sign)?.type.name;
      const s = kind ? sign[kind as keyof typeof sign] : "";
      return `${s}${node.text}${s}`;
    }
    const inside: string[] = [];
    node.forEach((c) => void inside.push(draw(c)));
    const kind = node.attrs.suggestion?.kind as keyof typeof sign | undefined;
    const s = kind ? sign[kind] : "";
    const text = inside.join(node.isTextblock ? "" : " / ");
    return s ? `${s}[${text}]${s}` : text;
  };
  return draw(doc);
};

describe("suggesting", () => {
  it("strikes out what is deleted and keeps the cursor going the same way", () => {
    const start = at(open("one two"), "two")("after");
    const back = (tr: Transaction) =>
      tr.delete(tr.selection.from - 1, tr.selection.from);
    let { state } = suggest(start, back);
    ({ state } = suggest(state, back));
    expect(drawn(state.doc)).toBe("one t~wo~");
    expect(state.selection.from).toBe(start.selection.from - 2);

    const ahead = (tr: Transaction) =>
      tr.delete(tr.selection.from, tr.selection.from + 1);
    ({ state } = suggest(at(open("one two"), "one")("before"), ahead));
    ({ state } = suggest(state, ahead));
    expect(drawn(state.doc)).toBe("~on~e two");
    expect(state.selection.from).toBe(3);
  });

  it("puts what is typed over a selection after it, and goes on there", () => {
    let { state } = suggest(
      at(open("one two three"), "two")("around"),
      type("2"),
    );
    ({ state } = suggest(state, type("!")));
    expect(drawn(state.doc)).toBe("one ~two~+2!+ three");
    expect(changesIn(state.doc)).toHaveLength(1);
    expect(accepted(state.doc)).toBe("one 2! three");
    expect(rejected(state.doc)).toBe("one two three");
  });

  it("really deletes what the same person suggested", () => {
    let { state } = suggest(at(open("one"), "one")("after"), type(" two"));
    ({ state } = suggest(at(state, "tw")("around"), deleteSelection));
    expect(drawn(state.doc)).toBe("one+ o+");
  });

  it("splits a line, joins it again and leaves an empty line in peace", () => {
    let { state } = suggest(at(open("one two"), "two")("before"), splitBlock);
    expect(drawn(state.doc)).toBe("one ~two~ / +[two]+");
    ({ state } = suggest(state, type("new ")));
    // Marked by itself too, for when someone accepts the new line meanwhile.
    expect(drawn(state.doc)).toBe("one ~two~ / +[+new +two]+");
    expect(rejected(state.doc)).toBe("one two");

    ({ state } = suggest(
      at(open("one\n\ntwo"), "two")("before"),
      joinBackward,
    ));
    expect(drawn(state.doc)).toBe("one+two+ / ~[two]~");
    expect(accepted(state.doc)).toBe("onetwo");
  });

  it("shows another kind of block as the old one and the new one", () => {
    const { state } = suggest(
      at(open("one\n\ntwo"), "two")("after"),
      setBlockType(pageSchema.nodes.heading, { level: 2 }),
    );
    expect(drawn(state.doc)).toBe("one / ~[two]~ / +[two]+");
    expect(accepted(state.doc)).toBe("one\n\n## two");
    expect(rejected(state.doc)).toBe("one\n\ntwo");
  });

  it("suggests list items and indents", () => {
    const items = pageSchema.nodes.listItem;
    let { state } = suggest(
      at(open("- a\n- b"), "b")("after"),
      splitListItem(items),
    );
    ({ state } = suggest(state, type("c")));
    expect(accepted(state.doc)).toBe("- a\n- b\n- c");
    expect(rejected(state.doc)).toBe("- a\n- b");
    ({ state } = suggest(
      at(open("- a\n- b"), "b")("after"),
      sinkListItem(items),
    ));
    expect(drawn(state.doc)).toBe("a / +[b]+ / ~[b]~");
    expect(accepted(state.doc)).toBe("- a\n  - b");
  });

  it("suggests formatting as the same words again", () => {
    const { state } = suggest(
      at(open("one two three"), "two")("around"),
      toggleMark(pageSchema.marks.bold),
    );
    expect(drawn(state.doc)).toBe("one ~two~+two+ three");
    expect(accepted(state.doc)).toBe("one **two** three");
    expect(rejected(state.doc)).toBe("one two three");
  });

  it("suggests rows and columns of a table and keeps it a table", () => {
    const table = "| a   | b   |\n| --- | --- |\n| c   | d   |";
    for (const act of [addRowAfter, addColumnAfter, deleteColumn]) {
      const { state, wanted } = suggest(at(open(table), "c")("after"), act);
      expect(rejected(state.doc)).toBe(table);
      expect(accepted(state.doc)).toBe(pageToMarkdown(wanted.toJSON()));
      const [found] = state.doc.content.content;
      const widths = found.content.content.map((row) => row.childCount);
      expect(new Set(widths).size).toBe(1);
      expect(state.doc.childCount).toBe(1);
    }
  });

  it("leaves what others suggested alone, unless it may be rejected", () => {
    const ben = { id: "s2", user: "ben" };
    const { state } = suggest(
      at(open("one"), "one")("after"),
      type(" two"),
      ben,
    );
    const gone = suggest(at(state, "two")("around"), deleteSelection);
    expect(drawn(gone.state.doc)).toBe("one+ +");
    const kept = suggest(
      at(state, "two")("around"),
      deleteSelection,
      ana,
      false,
    );
    expect(drawn(kept.state.doc)).toBe("one+ two+");
    expect(keepsPage(state.doc, kept.state.doc, "ana")).toBe(true);
    expect(keepsPage(state.doc, gone.state.doc, "ana")).toBe(false);
  });

  it("keeps what is typed in a block that is struck out", () => {
    const { state } = suggest(open("one\n\ntwo"), (tr: Transaction) =>
      tr.delete(0, 5),
    );
    expect(drawn(state.doc)).toBe("~[one]~ / two");
    const { state: typed } = suggest(at(state, "one")("after"), type(" more"));
    expect(drawn(typed.doc)).toBe("~[one]~ / +[ more]+ / two");
    expect(typed.selection.$from.parent.textContent).toBe(" more");
  });
});

describe("accepting and rejecting", () => {
  it("does one place, or all of one idea", () => {
    let { state } = suggest(
      at(open("one two three"), "one")("around"),
      type("1"),
    );
    ({ state } = suggest(at(state, "three")("around"), type("3")));
    const changes = changesIn(state.doc);
    expect(changes).toHaveLength(2);
    const last = changeAt(changes, state.selection.from);
    if (!last) throw new Error("No change there");
    const one = settle(
      state.tr,
      true,
      (p, pos) => p.id === last.id && pos >= last.from && pos < last.to,
    );
    expect(drawn(one.doc)).toBe("~one~+1+ two 3");
    expect(drawn(settle(state.tr, false, (p) => p.id === "s1").doc)).toBe(
      "one two three",
    );
  });

  it("takes the list away with its last item, and never empties the page", () => {
    const { tr } = open("- a\n- b");
    const suggestion = { kind: "deletion", ...ana };
    tr.doc.descendants((node, pos) => {
      if (node.type.name === "listItem")
        tr.setNodeAttribute(pos, "suggestion", suggestion);
    });
    const none = settle(tr, true, () => true);
    none.doc.check();
    expect(accepted(none.doc)).toBe("");
    expect(none.doc.childCount).toBe(1);
  });
});

/** Always the same numbers, so that a failure can be looked into. */
const dice = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

const PAGE = `# Title

One two three four five.

- a
- b
  - c

1. x
2. y

- [ ] task

> quote

| a | b |
| --- | --- |
| c | d |

:::callout{icon="i"}

Note **bold** text

:::

:::details[Open me]

Hidden

:::

\`\`\`js
let a = 1
\`\`\`

Last line.`;

it("accepts everything when the only line in a new block is to go", () => {
  const page = markdownToPage("Stays\n\n> Goes");
  const quote = page.content?.[1];
  if (!quote?.content) throw new Error("There is no quote");
  const by = { id: "s", user: "ana" };
  quote.attrs = { ...quote.attrs, suggestion: { kind: "insertion", ...by } };
  quote.content[0].attrs = {
    ...quote.content[0].attrs,
    suggestion: { kind: "deletion", ...by },
  };
  const state = EditorState.create({ doc: pageSchema.nodeFromJSON(page) });
  const { doc } = settle(state.tr, true, () => true);
  doc.check();
  expect(pageToMarkdown(doc.toJSON())).toBe("Stays");
});

describe("anything someone does", () => {
  it("never changes the page itself, and accepting it gives what they wanted", () => {
    const { nodes, marks } = pageSchema;
    const acts: Command[] = [
      splitBlock,
      joinBackward,
      deleteSelection,
      splitListItem(nodes.listItem),
      sinkListItem(nodes.listItem),
      setBlockType(nodes.heading, { level: 3 }),
      setBlockType(nodes.paragraph),
      wrapIn(nodes.blockquote),
      wrapIn(nodes.callout),
      toggleMark(marks.bold),
      addColumnAfter,
      addRowAfter,
      deleteColumn,
      (state, dispatch) => {
        dispatch?.(state.tr.insertText("xy"));
        return true;
      },
      (state, dispatch) => {
        dispatch?.(
          state.tr.insert(
            state.selection.$from.before(1),
            nodes.horizontalRule.create(),
          ),
        );
        return true;
      },
    ];
    let done = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const roll = dice(seed);
      let state = open(PAGE);
      const start = state.doc;
      for (let step = 0; step < 25; step++) {
        const some = () => Math.floor(roll() * state.doc.content.size);
        const from = some();
        const to =
          roll() < 0.5
            ? from
            : Math.min(state.doc.content.size, from + Math.floor(roll() * 30));
        state = state.apply(
          state.tr.setSelection(
            TextSelection.between(
              state.doc.resolve(from),
              state.doc.resolve(to),
            ),
          ),
        );
        let wanted: Transaction | undefined;
        acts[Math.floor(roll() * acts.length)](state, (tr) => {
          wanted = tr;
        });
        if (!wanted?.docChanged) continue;
        const before = state;
        const by = { id: `s${step}`, user: roll() < 0.5 ? "ana" : "ben" };
        const tr = asSuggestion(wanted, before, by, false);
        tr.doc.check();
        expect(keepsPage(before.doc, tr.doc, by.user)).toBe(true);
        expect(rejected(tr.doc)).toBe(rejected(start));
        state = before.apply(tr);
        done++;
      }
      const all = settle(state.tr, true, () => true);
      all.doc.check();
      const none = settle(state.tr, false, () => true);
      none.doc.check();
      expect(pageToMarkdown(none.doc.toJSON())).toBe(
        pageToMarkdown(start.toJSON()),
      );
    }
    expect(done).toBeGreaterThan(500);
  });

  it("gives what they wanted when one thing is accepted", () => {
    const { nodes, marks } = pageSchema;
    const acts: Command[] = [
      splitBlock,
      deleteSelection,
      sinkListItem(nodes.listItem),
      setBlockType(nodes.heading, { level: 3 }),
      wrapIn(nodes.blockquote),
      toggleMark(marks.bold),
      addColumnAfter,
    ];
    for (let seed = 1; seed <= 400; seed++) {
      const roll = dice(seed * 7);
      let state = open(PAGE);
      const from = Math.floor(roll() * state.doc.content.size);
      const to = Math.min(
        state.doc.content.size,
        from + Math.floor(roll() * 60),
      );
      state = state.apply(
        state.tr.setSelection(
          TextSelection.between(state.doc.resolve(from), state.doc.resolve(to)),
        ),
      );
      let wanted: Transaction | undefined;
      acts[seed % acts.length](state, (tr) => {
        wanted = tr;
      });
      if (!wanted?.docChanged) continue;
      const tr = asSuggestion(wanted, state, ana, true);
      const result = settle(state.apply(tr).tr, true, () => true);
      expect(pageToMarkdown(result.doc.toJSON())).toBe(
        pageToMarkdown(wanted.doc.toJSON()),
      );
    }
  });
});

describe("in an open page", () => {
  const page: OpenPage = {
    id: "modes",
    readOnly: false,
    file: () => ({ id: "modes", kind: "page", role: "editor" }) as HqFile,
  };
  let editor: Editor;
  const show = (markdown: string, doc = new Y.Doc()) => {
    editor = new Editor({ extensions: editorExtensions(page, doc) });
    editor.commands.setContent(markdownToPage(markdown));
    return doc;
  };
  const work = (mode: Mode) => setMode(page, mode);
  const says = () => pageToMarkdown(editor.getJSON());
  afterEach(() => {
    editor.destroy();
    work("editing");
  });

  it("changes nothing while it is only viewed, except what others write", () => {
    const doc = show("One");
    work("viewing");
    editor.commands.insertContentAt(1, "Not ");
    expect(says()).toBe("One");

    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const line = other.getXmlFragment("default").get(0) as Y.XmlElement;
    (line.get(0) as Y.XmlText).insert(3, " more");
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    expect(says()).toBe("One more");
  });

  it("undoes one decision at a time", () => {
    show("One two");
    work("suggesting");
    editor.commands.insertContentAt(8, " three");
    editor.commands.setTextSelection(1);
    editor.commands.insertContentAt(1, "Zero ");
    work("editing");
    const both = changesIn(editor.state.doc);
    expect(both).toHaveLength(2);
    settleSuggestions(editor, false, both[0]);
    settleSuggestions(editor, true, changesIn(editor.state.doc)[0]);
    expect(says()).toBe("One two three");
    editor.commands.undo();
    expect(changesIn(editor.state.doc)).toHaveLength(1);
    editor.commands.undo();
    expect(changesIn(editor.state.doc)).toHaveLength(2);
  });
});

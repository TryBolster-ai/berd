import { Extension, InputRule } from "@tiptap/core";
import { type EditorState, Plugin, type Transaction } from "@tiptap/pm/state";
import { nameUnit } from "../model/changes";
import { turnInto } from "../model/convert";
import { type KindKey, kindOf } from "../model/kinds";
import { isList, lineOf } from "../model/units";
import { togglesOf } from "../looks/openToggles";
import { lineBlock, putDivider } from "../put";
import { keepSelection } from "../select/keep";

/* What can be typed at the start of a line instead of using a menu. Each also works in
   front of text that is already there. Backspace right after gives back the letters. */

interface Rule {
  find: RegExp;
  key: KindKey;
  more?: (match: RegExpMatchArray) => Record<string, unknown>;
}

const LISTED: Rule[] = [
  { find: /^(#{1,4})\s$/, key: "heading1" },
  { find: /^[-*+]\s$/, key: "bullet" },
  {
    find: /^(\d{1,4}|a|i)[.)]\s$/,
    key: "number",
    more: ([, mark]) =>
      /\d/.test(mark) ? { start: Number(mark) } : { type: mark },
  },
  // At once, as in Notion: no one means anything else by it.
  { find: /^\[\s?\]$/, key: "todo" },
  { find: /^\[x\]\s$/i, key: "todo", more: () => ({ checked: true }) },
  { find: /^>\s$/, key: "toggle" },
  { find: /^["“”]\s$/, key: "quote" },
  { find: /^```$/, key: "code" },
];

/** Turns the line into what was typed. False when it already is that, or cannot be. */
function applyRule(
  tr: Transaction,
  { from, to }: { from: number; to: number },
  key: KindKey,
  more: Record<string, unknown>,
): string | null {
  const here = lineBlock(tr);
  const line = here && lineOf(here);
  if (!here || line?.pos !== from - 1) return null;
  if (kindOf(here.node, tr.doc.resolve(here.pos).parent) === key) return null;
  tr.delete(from, to);
  const now = lineBlock(tr);
  if (!now) return null;
  const id = nameUnit(tr, now);
  keepSelection(tr, () => turnInto(tr, now, key, continued(tr, now.pos, more)));
  return id;
}

/** A number typed right below a numbered list goes on with that list, whatever number
    it is. */
function continued(
  tr: Transaction,
  pos: number,
  more: Record<string, unknown>,
) {
  const { nodeBefore } = tr.doc.resolve(pos);
  return nodeBefore?.type.name === "orderedList" && isList(nodeBefore)
    ? {}
    : more;
}

export const TypingRules = Extension.create({
  name: "blockTyping",
  // Before a space on an empty line means something else, see isAfterBox.
  priority: 200,
  addInputRules() {
    const rules = LISTED.map(
      ({ find, key, more }) =>
        new InputRule({
          find,
          handler: ({ state, range, match }) => {
            const kind = key === "heading1" ? headingFor(match[1]) : key;
            const id = applyRule(state.tr, range, kind, more?.(match) ?? {});
            if (id === null) return null;
            // Someone who starts a toggle is about to write in it.
            if (key === "toggle") togglesOf(this.editor.state)?.set(id, true);
          },
        }),
    );
    const divider = new InputRule({
      find: /^(?:---|—-|–-)$/,
      handler: ({ state, range }) => {
        const { tr } = state;
        const here = lineBlock(tr);
        if (!here || lineOf(here)?.pos !== range.from - 1) return null;
        if (here.node.type.name !== "paragraph") return null;
        tr.delete(range.from, range.to);
        putDivider(tr);
      },
    });
    return [...rules, divider];
  },
  addKeyboardShortcuts: () => ({
    Space: ({ editor }) => isAfterBox(editor.state),
  }),
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        // The keyboard of a phone does not say which key it was.
        handleTextInput: ({ state }, _from, _to, text) =>
          text === " " && isAfterBox(state),
      },
    }),
  ],
});

/** Most people type a space after "[]". The box is there by then, and the space is
    left out. */
const isAfterBox = (state: EditorState) => {
  const { $from } = state.selection;
  return (
    ruleJustRan(state) &&
    $from.parentOffset === 0 &&
    $from.depth > 1 &&
    $from.node(-1).type.name === "taskItem"
  );
};

const ruleJustRan = (state: EditorState) =>
  state.plugins.some((p) => "isInputRules" in p.spec && p.getState(state));

const headingFor = (marks: string) => `heading${marks.length}` as KindKey;

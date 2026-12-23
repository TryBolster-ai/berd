import { type Editor, Extension } from "@tiptap/core";
import type { Command, EditorState } from "@tiptap/pm/state";
import { turn, tint } from "../commands";
import { flipAll } from "../looks/openToggles";
import { KINDS } from "../model/kinds";
import { lastTint } from "../model/tints";
import { wholeUnits } from "../select/chosen";
import * as blocks from "../select/keys";
import { arrowDown, arrowRight, arrowUp } from "./arrows";
import { codeEnter, codeIndent, codeOutdent, codeUp } from "./code";
import { enter } from "./enter";
import { backspace, forwardDelete } from "./erase";
import { eraseSelected } from "./eraseText";
import { act } from "./tick";

/* Which key does what. The keys are Notion's, so that no one has to learn new ones. */

const hasWhole = (state: EditorState) => wholeUnits(state).length > 0;
const inCell = ({ selection }: EditorState) => {
  const { $from } = selection;
  for (let d = $from.depth; d > 0; d--)
    if (/cell/.test($from.node(d).type.spec.tableRole ?? "")) return true;
  return false;
};

/** Only when whole blocks are selected. */
const whole =
  (command: Command): Command =>
  (state, dispatch, view) =>
    hasWhole(state) && command(state, dispatch, view);
/** Not in a table, where the same key goes from cell to cell. */
const outside =
  (command: Command): Command =>
  (state, dispatch, view) =>
    !inCell(state) && command(state, dispatch, view);
/** Takes the key when the caret is at that edge of its line already. A browser goes on to
    a divider or card there and selects it, and what is typed next lands below that. */
const stayAt =
  (edge: "start" | "end"): Command =>
  ({ selection: { empty, $head } }) =>
    empty &&
    $head.parent.isTextblock &&
    $head.parentOffset === (edge === "start" ? 0 : $head.parent.content.size);
/** The first one that has something to do. */
const first =
  (...commands: Command[]): Command =>
  (state, dispatch, view) =>
    commands.some((command) => command(state, dispatch, view));

const eraseAny = first(whole(blocks.removeChosen), eraseSelected);
const erase = first(eraseAny, backspace);
const eraseAhead = first(eraseAny, forwardDelete);
const enterKey = first(whole(blocks.edit), codeEnter, enter);

const KEYS: Record<string, Command> = {
  Enter: enterKey,
  "Shift-Enter": first(whole(blocks.edit), codeEnter),
  "Mod-Enter": act,
  Backspace: erase,
  "Shift-Backspace": erase,
  "Alt-Backspace": erase,
  "Mod-Backspace": erase,
  Delete: eraseAhead,
  "Alt-Delete": eraseAhead,
  "Mod-Delete": eraseAhead,
  Tab: first(codeIndent, outside(blocks.indent)),
  "Shift-Tab": first(codeOutdent, outside(blocks.outdent)),
  Escape: blocks.switchWhole,
  ArrowUp: first(blocks.goTo(-1), codeUp, arrowUp),
  ArrowDown: first(blocks.goTo(1), arrowDown),
  ArrowLeft: blocks.goTo(-1),
  ArrowRight: first(blocks.goTo(1), arrowRight),
  // To the edge of the line, on a Mac. Elsewhere that is Home and End.
  "Meta-ArrowLeft": stayAt("start"),
  "Meta-ArrowRight": stayAt("end"),
  "Shift-ArrowUp": blocks.extend(-1),
  "Shift-ArrowDown": blocks.extend(1),
  "Mod-a": blocks.selectMore,
  "Mod-d": blocks.duplicate,
  "Mod-Shift-ArrowUp": blocks.moveUp,
  "Mod-Shift-ArrowDown": blocks.moveDown,
  "Mod-Alt-t": flipAll,
};

const run = (editor: Editor, command: Command) => () =>
  command(editor.state, editor.view.dispatch, editor.view);

export const BlockKeys = Extension.create({
  name: "blockKeys",
  addKeyboardShortcuts() {
    const { editor } = this;
    const keys = Object.fromEntries(
      Object.entries(KEYS).map(([key, command]) => [key, run(editor, command)]),
    );
    for (const { key, digit } of KINDS) {
      if (digit === undefined) continue;
      // Notion has Option on a Mac and Shift elsewhere. Both work everywhere.
      keys[`Mod-Alt-${digit}`] = run(editor, outside(turn(key)));
      keys[`Mod-Shift-${digit}`] = keys[`Mod-Alt-${digit}`];
    }
    const { Backspace } = keys;
    return {
      ...keys,
      // Right after a typing rule it gives back the letters.
      Backspace: () => editor.commands.undoInputRule() || Backspace(),
      "Mod-/": () => editor.commands.openBlockMenu(),
    };
  },
});

/** The last color again. For selected text that is a key of the text itself, so this
    comes first and leaves that alone. */
export const LastColor = Extension.create({
  name: "lastBlockColor",
  priority: 150,
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => {
        const { state, view } = this.editor;
        if (!state.selection.empty && !hasWhole(state)) return false;
        return tint(lastTint())(state, view.dispatch);
      },
    };
  },
});

import { Extension } from "@tiptap/core";
import type { Command, EditorState, Transaction } from "@tiptap/pm/state";
import { copyToClipboard } from "../../../../../platform/bridge";
import { tellDone, tellWarning } from "../../../../drive/tell";
import { fileLink } from "../../../../links";
import type { OpenPage } from "../types";
import { step } from "./keys/step";
import { togglesOf } from "./looks/openToggles";
import { nameUnit } from "./model/changes";
import { canTurn, turnAll } from "./model/convert";
import type { KindKey } from "./model/kinds";
import { rootsOf } from "./model/nest";
import { rememberTint, tintUnits } from "./model/tints";
import { isToggle, type Unit, unitById, unitsById } from "./model/units";
import { putColumns, putDivider, putKind } from "./put";
import { BlockSelection } from "./select/BlockSelection";
import { chosenUnits } from "./select/chosen";
import { keepSelection } from "./select/keep";
import { duplicate, moveDown, moveUp, removeChosen } from "./select/keys";
import { uiOf } from "./ui";

/* What other parts of the editor can ask of blocks. All of them work on the selected
   blocks, or on the one with the caret. */

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageBlocks: {
      /** Makes the blocks another kind and keeps their words. */
      turnInto: (kind: KindKey) => ReturnType;
      /** Starts a new block of this kind here, on this line if it is empty. */
      startBlock: (kind: KindKey) => ReturnType;
      startDivider: () => ReturnType;
      startColumns: (count: number) => ReturnType;
      /** Null takes the color away. */
      tintBlocks: (color: string | null) => ReturnType;
      duplicateBlocks: () => ReturnType;
      deleteBlocks: () => ReturnType;
      /** Up with -1 and down with 1. */
      moveBlocks: (direction: -1 | 1) => ReturnType;
      copyBlockLink: () => ReturnType;
      selectBlock: (id: string) => ReturnType;
      /** The menu of the block's handle. */
      openBlockMenu: () => ReturnType;
    };
  }
}

const onChosen = (
  change: (tr: Transaction, units: Unit[], state: EditorState) => void,
): Command =>
  step((tr, state) => {
    const units = chosenUnits(state);
    if (units.length === 0) return false;
    change(tr, units, state);
    return true;
  });

/** Someone who makes a toggle is about to write in it. */
const openNew = (tr: Transaction, state: EditorState, ids: string[]) => {
  for (const { node } of unitsById(tr.doc, ids))
    if (isToggle(node)) togglesOf(state)?.set(node.attrs.blockId, true);
};

export const turn = (kind: KindKey) =>
  onChosen((tr, units, state) => {
    const roots = rootsOf(tr, units.filter(canTurn));
    // A toggle that only becomes another toggle stays open or closed.
    const others = roots.filter((u) => !isToggle(u.node));
    const ids = others.map((u) => nameUnit(tr, u));
    keepSelection(tr, () => turnAll(tr, roots, kind));
    openNew(tr, state, ids);
  });

const start = (kind: KindKey) =>
  step((tr, state) => {
    const id = putKind(tr, kind);
    if (id) openNew(tr, state, [id]);
    return id !== null;
  });

export const tint = (color: string | null) =>
  onChosen((tr, units) => {
    rememberTint(color);
    tintUnits(tr, units, color);
  });

function copyLink(page: OpenPage, state: EditorState) {
  const [unit] = chosenUnits(state);
  if (!unit?.node.attrs.blockId) return false;
  const link = fileLink(page.id, unit.node.attrs.blockId);
  void copyToClipboard(link).then((ok) =>
    ok ? tellDone("Link copied") : tellWarning("The link could not be copied"),
  );
  return true;
}

export const BlockCommands = Extension.create<{ page: OpenPage | null }>({
  name: "pageBlocks",
  addOptions: () => ({ page: null }),
  addCommands() {
    const { page } = this.options;
    const run =
      (command: Command) =>
      ({
        state,
        dispatch,
      }: {
        state: EditorState;
        dispatch?: (tr: Transaction) => void;
      }) =>
        command(state, dispatch);
    return {
      turnInto: (kind) => run(turn(kind)),
      startBlock: (kind) => run(start(kind)),
      startDivider: () =>
        run(
          step((tr) => {
            putDivider(tr);
            return true;
          }),
        ),
      startColumns: (count) =>
        run(
          step((tr) => {
            putColumns(tr, count);
            return true;
          }),
        ),
      tintBlocks: (color) => run(tint(color)),
      duplicateBlocks: () => run(duplicate),
      deleteBlocks: () => run(removeChosen),
      moveBlocks: (direction) => run(direction < 0 ? moveUp : moveDown),
      copyBlockLink:
        () =>
        ({ state }) =>
          page !== null && copyLink(page, state),
      selectBlock: (id) =>
        run(
          step((tr) => {
            const unit = unitById(tr.doc, id);
            const all = unit && BlockSelection.of(tr.doc, [unit.pos]);
            if (all) tr.setSelection(all);
            return all !== null;
          }),
        ),
      openBlockMenu:
        () =>
        ({ state, tr, dispatch }) => {
          const units = chosenUnits(state);
          if (!page || units.length === 0) return false;
          if (!dispatch) return true;
          const id = nameUnit(tr, units[0]);
          const all = BlockSelection.of(
            tr.doc,
            units.map((u) => u.pos),
          );
          if (all) tr.setSelection(all);
          uiOf(page).setState({ menuAt: id });
          return true;
        },
    };
  },
});

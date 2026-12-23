import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import { followSpots } from "../../../../links";
import type { OpenPage } from "../types";
import { closedAround, togglesOf } from "./looks/openToggles";
import { caretIn } from "./model/lines";
import { unitById } from "./model/units";
import { elementOf } from "./ui";

/* Links to a block, which come from "Copy link to block". */

const LIT_MS = 1_800;
const LIT = {
  background: "color-mix(in srgb, var(--b-blueprint) 18%, transparent)",
};
/** Pictures and databases above it still make room for themselves, so it is put in the
    middle again a moment later. */
const SETTLED_MS = 400;

/** Not a class: the editor takes away what it did not put on a block itself. */
export const lightUp = (el: Element) =>
  el.animate?.([LIT, { ...LIT, offset: 0.4 }, {}], LIT_MS);

/** Goes to a block, opens the toggles it is in, and lights it up. */
export function showBlock(editor: Editor, id: string): boolean {
  const { state } = editor;
  const unit = unitById(state.doc, id);
  if (!unit) return false;
  togglesOf(state)?.setAll(closedAround(state, unit.pos), true);
  const el = elementOf(editor, id);
  if (!el) return false;
  if (editor.isEditable)
    editor.view.dispatch(state.tr.setSelection(caretIn(state.doc, unit)));
  const goThere = () => el.scrollIntoView({ block: "center" });
  goThere();
  setTimeout(goThere, SETTLED_MS);
  lightUp(el);
  return true;
}

/** Follows the block of a link, when the page opens and when it is open already. */
export function useSpots(editor: Editor, page: OpenPage) {
  useEffect(
    () => followSpots(page.id, (spot) => showBlock(editor, spot)),
    [editor, page],
  );
}

import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { useEffect, useReducer, useRef, useState } from "react";
import { rectOfText, visiblePart } from "../common/Floating";

/** Where the toolbar is, in the box of the page. */
export interface Spot {
  left: number;
  top: number;
}

const GAP = 8;
const EDGE = 8;
/** After the last arrow key, so that it does not blink while someone selects. */
const KEYS_MS = 180;

export function hasTextSelected(editor: Editor) {
  const { selection, doc } = editor.state;
  return (
    selection instanceof TextSelection &&
    !selection.empty &&
    doc.textBetween(selection.from, selection.to, "", "\ufffc").trim() !== ""
  );
}

/**
 * When the toolbar shows and where.
 *
 * It waits until the mouse is let go or the keys are at rest. Then it stays where it
 * is, also when bold makes the text wider, and moves only when other text is selected.
 *
 * @returns null while there is nothing to show
 */
export function useToolbar(
  editor: Editor,
  bar: React.RefObject<HTMLElement | null>,
) {
  const [isOpen, setIsOpen] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  /** The selection it was closed for with Escape. */
  const closedFor = useRef<string | null>(null);
  const placedFor = useRef<string | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let isDown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const now = () => {
      const { from, to } = editor.state.selection;
      return `${from}:${to}`;
    };
    const look = () => {
      clearTimeout(timer);
      if (editor.isDestroyed) return;
      const el = bar.current;
      // A menu of the toolbar is elsewhere in the window and has the focus.
      const inBar =
        el?.contains(document.activeElement) ||
        el?.querySelector('[data-state="open"]');
      const isOn =
        !isDown &&
        (editor.view.hasFocus() || Boolean(inBar)) &&
        hasTextSelected(editor) &&
        closedFor.current !== now();
      setIsOpen(isOn);
      if (isOn && placedFor.current !== now()) {
        placedFor.current = now();
        redraw();
      }
      if (!isOn) placedFor.current = null;
    };
    const onDown = (e: PointerEvent) => {
      if (!editor.view.dom.contains(e.target as Node)) return;
      isDown = true;
      closedFor.current = null;
      look();
    };
    const onUp = () => {
      if (!isDown) return;
      isDown = false;
      // The editor learns of the new selection a moment later.
      timer = setTimeout(look, 10);
    };
    const onSelection = () => {
      if (closedFor.current && closedFor.current !== now())
        closedFor.current = null;
      if (isDown) return;
      if (!hasTextSelected(editor)) return look();
      clearTimeout(timer);
      timer = setTimeout(look, KEYS_MS);
    };
    const onBlur = () => {
      timer = setTimeout(look, 50);
    };
    editor.on("selectionUpdate", onSelection);
    editor.on("blur", onBlur);
    editor.on("focus", onSelection);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    return () => {
      clearTimeout(timer);
      editor.off("selectionUpdate", onSelection);
      editor.off("blur", onBlur);
      editor.off("focus", onSelection);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
    };
  }, [editor, bar]);

  const key = placedFor.current;
  useEffect(() => {
    if (!isOpen || !key) return setSpot(null);
    setSpot(placeOver(editor, bar.current));
  }, [editor, bar, isOpen, key]);

  return {
    isOpen,
    spot,
    close: () => {
      const { from, to } = editor.state.selection;
      closedFor.current = `${from}:${to}`;
      setIsOpen(false);
      editor.view.focus();
    },
  };
}

/** Above the first line, or below the last when there is no room above. When both ends
    are out of sight it stays at the top of what can be seen. */
function placeOver(editor: Editor, bar: HTMLElement | null): Spot | null {
  const box = bar?.offsetParent?.getBoundingClientRect();
  const { from, to } = editor.state.selection;
  const start = rectOfText(editor, from);
  const end = rectOfText(editor, to);
  if (!bar || !box || !start || !end) return null;
  const seen = visiblePart(bar);
  const { offsetHeight: height, offsetWidth: width } = bar;
  const above = start.top - GAP - height;
  const below = end.bottom + GAP;
  const top =
    above >= seen.top
      ? above
      : below + height <= seen.bottom
        ? below
        : seen.top + GAP;
  const left = Math.max(
    seen.left + EDGE,
    Math.min(start.left, seen.right - width - EDGE),
  );
  return { left: Math.round(left - box.left), top: Math.round(top - box.top) };
}

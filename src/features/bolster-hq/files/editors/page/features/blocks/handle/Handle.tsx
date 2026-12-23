import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { FaIcon } from "../../../../../../components/FaIcon";
import type { OpenPage } from "../../types";
import { newUndoStep } from "../keys/step";
import { caretIn } from "../model/lines";
import { idsOf, kidsOf, lineOf, type Unit } from "../model/units";
import { chosenUnits, wholeUnits } from "../select/chosen";
import { addLine } from "../select/keys";
import { openSlash } from "../slash/menu";
import { uiOf, usePressed } from "../ui";
import { BlockMenu } from "./BlockMenu";
import { dragBlocks } from "./drag";
import { type HandleAt, handleAt, unitOf, useHandle } from "./hover";
import type { Target } from "./target";

const isBlank = (unit: Unit) =>
  lineOf(unit)?.node.content.size === 0 &&
  !unit.node.type.spec.code &&
  kidsOf(unit).length === 0;

/** The plus: writes in the block if it is empty, or else in a new one next to it, and
    opens the "/" menu there. */
function add(editor: Editor, id: string, side: "above" | "below") {
  const { state, view } = editor;
  const unit = unitOf(editor, id);
  if (!unit) return;
  const { tr } = state;
  if (isBlank(unit)) tr.setSelection(caretIn(tr.doc, unit));
  else addLine(tr, unit, side);
  newUndoStep(state);
  view.dispatch(tr.scrollIntoView());
  view.focus();
  openSlash(view);
}

/** Taking hold of one of the selected blocks is for all of them. */
function take(editor: Editor, id: string): string[] {
  const chosen = idsOf(wholeUnits(editor.state));
  if (chosen.includes(id)) return chosen;
  editor.commands.selectBlock(id);
  return idsOf(wholeUnits(editor.state));
}

/** The plus and the grip beside the block under the mouse. The grip drags the block, and
    a click on it opens the block's menu. */
export function Handle({ editor, page }: { editor: Editor; page: OpenPage }) {
  const ui = uiOf(page);
  const menuAt = useStore(ui, (s) => s.menuAt);
  const [isDragged, setDragged] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const hovered = useHandle(editor, isDragged || menuAt !== null);
  const [held, setHeld] = useState<HandleAt | null>(null);
  const stopDrag = useRef(() => {});
  useEffect(() => () => stopDrag.current(), []);
  const at = menuAt ? held : hovered;
  const shown = isDragged ? null : at;

  // While the menu is open the handle stays with its block, wherever others move it.
  useEffect(() => {
    if (!menuAt) return setHeld(null);
    const follow = () => {
      const unit = unitOf(editor, menuAt);
      // Someone else deleted it.
      if (!unit) return ui.setState({ menuAt: null });
      setHeld(handleAt(editor, unit));
    };
    follow();
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
    };
  }, [editor, ui, menuAt]);

  const openMenu = (id: string) => {
    take(editor, id);
    ui.setState({ menuAt: id });
  };
  const close = () => ui.setState({ menuAt: null });
  usePressed(ui, menuAt);
  const units = menuAt ? chosenUnits(editor.state) : [];

  return (
    <>
      {/* Always there, and only out of sight: something that comes and goes beside a
          long page makes the browser look at all of the page again. */}
      <div
        data-block-handle
        className="b-block-handle"
        style={
          shown ? { left: shown.left, top: shown.top } : { display: "none" }
        }
      >
        <button
          type="button"
          tabIndex={-1}
          className="b-block-plus"
          aria-label="Add a block"
          title="Click to add below. Hold Option or Alt to add above."
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) =>
            shown && add(editor, shown.id, e.altKey ? "above" : "below")
          }
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          className="b-block-grip"
          aria-label="Move the block or open its menu"
          aria-expanded={menuAt !== null}
          title="Drag to move. Click for the menu."
          onPointerDown={(e) => {
            if (e.button !== 0 || !shown) return;
            // Without this a finger would scroll the page instead.
            e.preventDefault();
            stopDrag.current = dragBlocks(e.nativeEvent, {
              editor,
              ids: () => {
                setDragged(true);
                return take(editor, shown.id);
              },
              onTarget: setTarget,
              onEnd: () => setDragged(false),
            });
          }}
          onClick={() =>
            shown && ui.getState().pressed !== shown.id && openMenu(shown.id)
          }
        >
          <FaIcon name="gripVertical" className="w-3.5 h-3.5" />
        </button>
      </div>
      {target &&
        createPortal(
          <div className="b-drop-line" style={target.line} />,
          document.querySelector(".bolster-hq-root") ?? document.body,
        )}
      {menuAt && held && units.length > 0 && (
        <BlockMenu
          key={menuAt}
          editor={editor}
          page={page}
          units={units}
          anchor={() => rectOfHandle(editor, menuAt)}
          onClose={close}
        />
      )}
    </>
  );
}

/** The menu hangs at the grip. */
function rectOfHandle(editor: Editor, id: string): DOMRect | null {
  const unit = unitOf(editor, id);
  const at = unit && handleAt(editor, unit);
  const box = editor.view.dom.parentElement?.getBoundingClientRect();
  if (!at || !box) return null;
  return new DOMRect(box.left + at.left - 24, box.top + at.top - 12, 24, 24);
}

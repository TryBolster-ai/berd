import type { AnyExtension, Editor, NodeViewRenderer } from "@tiptap/core";
import { newUndoStep } from "../keys/step";
import { resized, setShares, shareOf } from "../model/columns";
import { attributeSync, renderedAttributes } from "./attributes";

/** How far the arrow keys move the line between two columns. */
const KEY_STEP = 24;

/** A column, with a line before it that can be dragged. */
const view: NodeViewRenderer = ({ node, editor, getPos }) => {
  let now = node;
  const dom = document.createElement("div");
  const sync = attributeSync(dom);
  const line = document.createElement("div");
  line.className = "b-column-line";
  line.contentEditable = "false";
  line.setAttribute("role", "separator");
  line.setAttribute("aria-orientation", "vertical");
  line.setAttribute("aria-label", "Width of the columns");
  const contentDOM = document.createElement("div");
  contentDOM.className = "b-column-body";
  dom.append(line, contentDOM);

  const show = () => {
    sync({
      ...renderedAttributes(editor, now),
      "data-type": "column",
    });
    dom.style.setProperty("--share", String(shareOf(now)));
    // The first column has no line, which CSS leaves out.
    line.tabIndex = editor.options.editable ? 0 : -1;
  };
  line.addEventListener("pointerdown", (e) => {
    const pos = getPos();
    if (pos !== undefined && e.button === 0 && editor.isEditable)
      drag(editor, pos, dom, e);
  });
  line.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[e.key];
    const pos = getPos();
    if (!by || pos === undefined || !editor.isEditable) return;
    e.preventDefault();
    const row = rowOf(editor, pos, dom);
    save(editor, pos, resized(row.shares, row.index, by, row.width));
  });
  show();

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== now.type) return false;
      now = next;
      show();
      return true;
    },
    stopEvent: (e) => line.contains(e.target as Node),
    ignoreMutation: (m) =>
      m.type !== "selection" && !contentDOM.contains(m.target),
  };
};

function rowOf(editor: Editor, pos: number, dom: HTMLElement) {
  const $pos = editor.state.doc.resolve(pos);
  return {
    index: $pos.index(),
    shares: $pos.parent.children.map(shareOf),
    width: dom.parentElement?.clientWidth || 1,
  };
}

function save(editor: Editor, pos: number, shares: number[]) {
  const { tr } = editor.state;
  const $pos = tr.doc.resolve(pos);
  if ($pos.parent.childCount !== shares.length) return;
  setShares(tr, { node: $pos.parent, pos: $pos.before() }, shares);
  newUndoStep(editor.state);
  editor.view.dispatch(tr);
}

/** Shows the new widths while dragging, and saves them once when it is let go. */
function drag(
  editor: Editor,
  pos: number,
  dom: HTMLElement,
  down: PointerEvent,
) {
  down.preventDefault();
  const id = dom.dataset.blockid;
  const row = rowOf(editor, pos, dom);
  const all = [...(dom.parentElement?.children ?? [])] as HTMLElement[];
  const line = down.currentTarget as HTMLElement;
  let shares = row.shares;
  line.setPointerCapture(down.pointerId);
  line.classList.add("is-dragged");
  const show = () =>
    all.forEach((el, i) => {
      el.style.setProperty("--share", String(shares[i]));
    });
  const move = (e: PointerEvent) => {
    shares = resized(
      row.shares,
      row.index,
      e.clientX - down.clientX,
      row.width,
    );
    show();
  };
  const end = (e: PointerEvent) => {
    line.classList.remove("is-dragged");
    line.removeEventListener("pointermove", move);
    line.removeEventListener("pointerup", end);
    line.removeEventListener("pointercancel", end);
    if (e.type === "pointercancel") shares = row.shares;
    show();
    // Others may have written above in the meantime.
    const now = id ? columnPos(editor, id) : null;
    if (now !== null && shares !== row.shares) save(editor, now, shares);
  };
  line.addEventListener("pointermove", move);
  line.addEventListener("pointerup", end);
  line.addEventListener("pointercancel", end);
}

function columnPos(editor: Editor, id: string): number | null {
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.attrs.blockId === id) found = pos;
    return found === null && !node.isTextblock;
  });
  return found;
}

export const columnView = (extension: AnyExtension) =>
  extension.extend({ addNodeView: () => view });

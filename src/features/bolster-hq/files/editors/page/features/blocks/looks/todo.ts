import type { AnyExtension, Editor, NodeViewRenderer } from "@tiptap/core";
import { newUndoStep } from "../keys/step";
import { attributeSync, renderedAttributes } from "./attributes";

/** A line of a to-do list with its box. Someone who may only read sees the ticks but
    cannot change them. */
const view: NodeViewRenderer = ({ node, editor, getPos }) => {
  let now = node;
  const dom = document.createElement("li");
  const sync = attributeSync(dom);
  // The label makes the place to tap larger than the box.
  const label = document.createElement("label");
  label.contentEditable = "false";
  const box = document.createElement("input");
  box.type = "checkbox";
  label.append(box);
  const contentDOM = document.createElement("div");
  dom.append(label, contentDOM);

  const show = () => {
    sync({
      ...renderedAttributes(editor, now),
      "data-type": "taskItem",
    });
    box.checked = Boolean(now.attrs.checked);
    box.disabled = !editor.options.editable;
    box.setAttribute(
      "aria-label",
      now.firstChild?.textContent || "To-do without text",
    );
  };
  // Typing goes on where it was.
  label.addEventListener("mousedown", (e) => e.preventDefault());
  box.addEventListener("change", () => {
    const pos = getPos();
    // Someone can look at the page as others see it, and then nothing changes.
    if (pos === undefined || !editor.isEditable) return show();
    setTicked(editor, pos, box.checked);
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
    stopEvent: (e) => label.contains(e.target as Node),
    ignoreMutation: (m) =>
      m.type !== "selection" && !contentDOM.contains(m.target),
  };
};

function setTicked(editor: Editor, pos: number, checked: boolean) {
  newUndoStep(editor.state);
  editor.view.dispatch(
    editor.state.tr.setNodeAttribute(pos, "checked", checked),
  );
}

export const todoView = (extension: AnyExtension) =>
  extension.extend({ addNodeView: () => view });

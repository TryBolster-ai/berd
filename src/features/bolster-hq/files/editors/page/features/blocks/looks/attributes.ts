import { type Editor, getRenderedAttributes } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";

type Attributes = Editor["extensionManager"]["attributes"];
/* Asking for the list builds it anew each time, which is slow for every block of a long
   page. It never changes while a page is open. */
const lists = new WeakMap<Editor, Map<string, Attributes>>();

/** What a block's settings look like as attributes of its element. */
export function renderedAttributes(editor: Editor, node: Node) {
  let byType = lists.get(editor);
  if (!byType) {
    byType = new Map();
    for (const attribute of editor.extensionManager.attributes)
      byType.set(attribute.type, [
        ...(byType.get(attribute.type) ?? []),
        attribute,
      ]);
    lists.set(editor, byType);
  }
  return getRenderedAttributes(node, byType.get(node.type.name) ?? []);
}

/** Keeps the attributes of a block's element the same as those of its node, and leaves
    alone what was put there by something else, such as the color of a selection. */
export function attributeSync(dom: HTMLElement) {
  let known: string[] = [];
  return (attributes: Record<string, unknown>) => {
    const next = Object.entries(attributes).filter(([, v]) => v != null);
    for (const name of known)
      if (!next.some(([key]) => key === name)) dom.removeAttribute(name);
    for (const [name, value] of next)
      if (dom.getAttribute(name) !== String(value))
        dom.setAttribute(name, String(value));
    known = next.map(([name]) => name);
  };
}

export function button(className: string, label: string): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  el.setAttribute("aria-label", label);
  el.contentEditable = "false";
  // Typing goes on where it was.
  el.addEventListener("mousedown", (e) => e.preventDefault());
  return el;
}

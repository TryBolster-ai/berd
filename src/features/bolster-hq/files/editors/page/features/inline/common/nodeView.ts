import {
  type Editor,
  getRenderedAttributes,
  type NodeViewRenderer,
} from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { OpenPage } from "../../types";

export interface ViewTools {
  editor: Editor;
  page: OpenPage;
  /** Where it is now, or undefined once it is gone. */
  at: () => number | undefined;
  node: () => ProseMirrorNode;
  /** Changes its settings, as something this person did. */
  change: (attrs: Record<string, unknown>) => void;
}

interface Drawn {
  dom: HTMLElement;
  /** Called at first and for every change, also by others. It changes only what is
      different, so a video goes on playing and a caret stays in its field. */
  draw: (node: ProseMirrorNode) => void;
  destroy?: () => void;
}

const CONTROLS =
  "button, input, textarea, video, audio, iframe, [data-own-events]";
const isControl = (target: EventTarget | null) =>
  target instanceof Element && target.closest(CONTROLS) !== null;

/** The settings every block can have, such as its id and how far it is moved in. */
function dress(el: HTMLElement, node: ProseMirrorNode, editor: Editor) {
  const all = getRenderedAttributes(
    node,
    editor.extensionManager.attributes.filter((a) => a.type === node.type.name),
  );
  for (const name of el.getAttributeNames())
    if (name.startsWith("data-") && !(name in all) && name !== "data-type")
      el.removeAttribute(name);
  for (const [name, value] of Object.entries(all))
    if (name.startsWith("data-") && el.getAttribute(name) !== String(value))
      el.setAttribute(name, String(value));
}

/**
 * Shows a block, or something in a line such as a mention, with plain elements.
 *
 * @param make builds it once. After that it is only told what changed, so it is never
 *   drawn again under someone's hands because another person typed elsewhere.
 */
export const nodeView =
  (page: OpenPage, make: (tools: ViewTools) => Drawn): NodeViewRenderer =>
  ({ editor, node, getPos }) => {
    let current = node;
    const drawn = make({
      editor,
      page,
      at: getPos,
      node: () => current,
      change: (attrs) => {
        const pos = getPos();
        if (pos === undefined) return;
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, {
            ...current.attrs,
            ...attrs,
          }),
        );
      },
    });
    const { dom } = drawn;
    dom.dataset.type = node.type.name;
    // Coming back from the name of the page to a picture that was still selected, a
    // click left it and put the caret in the line below.
    dom.addEventListener("mousedown", (e) => {
      if (!page.readOnly && !isControl(e.target)) editor.view.focus();
    });
    const show = () => {
      dress(dom, current, editor);
      drawn.draw(current);
    };
    show();
    return {
      dom,
      update: (next) => {
        if (next.type !== current.type) return false;
        const same = next.sameMarkup(current);
        current = next;
        if (!same) show();
        return true;
      },
      // What happens in its own fields and players is no change to the page.
      ignoreMutation: () => true,
      stopEvent: (event) =>
        isControl(event.target) && !/^drag|^drop/.test(event.type),
      destroy: drawn.destroy,
    };
  };

/** A new element. `parts` go inside it, text as text and never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...parts: (Element | string)[]
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (className) made.className = className;
  made.append(...parts);
  return made;
}

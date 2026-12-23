import type { AnyExtension, NodeViewRenderer } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { attributeSync, button, renderedAttributes } from "./attributes";
import {
  flipToggles,
  type OpenToggles,
  openTogglesPlugin,
} from "./openToggles";

/** A toggle: an arrow, a title and what is under it, which only shows when it is open. */
const view =
  (toggles: OpenToggles): NodeViewRenderer =>
  ({ node, editor }) => {
    let now: Node = node;
    const dom = document.createElement("div");
    const sync = attributeSync(dom);
    const arrow = button("b-toggle-arrow", "Open");
    const contentDOM = document.createElement("div");
    dom.append(arrow, contentDOM);

    const show = () => {
      const open = toggles.has(now.attrs.blockId);
      sync({
        ...renderedAttributes(editor, now),
        "data-type": "details",
      });
      dom.classList.toggle("is-open", open);
      arrow.setAttribute("aria-expanded", String(open));
      arrow.setAttribute("aria-label", open ? "Close" : "Open");
    };
    const flip = () => {
      const { state, view } = editor;
      flipToggles(state, view.dispatch, [now]);
    };
    arrow.addEventListener("click", flip);
    show();
    const stop = toggles.watch(show);

    return {
      dom,
      contentDOM,
      update(next) {
        if (next.type !== now.type) return false;
        now = next;
        show();
        return true;
      },
      stopEvent: (e) => arrow.contains(e.target as globalThis.Node),
      ignoreMutation: (m) =>
        m.type !== "selection" && !contentDOM.contains(m.target),
      destroy: stop,
    };
  };

export const toggleView = (extension: AnyExtension, toggles: OpenToggles) =>
  extension.extend({
    addNodeView: () => view(toggles),
    addProseMirrorPlugins: () => [openTogglesPlugin(toggles)],
  });

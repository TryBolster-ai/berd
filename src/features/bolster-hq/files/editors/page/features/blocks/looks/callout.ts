import type { AnyExtension, NodeViewRenderer } from "@tiptap/core";
import type { OpenPage } from "../../types";
import { pickFor } from "../ui";
import { attributeSync, button, renderedAttributes } from "./attributes";

/** A box that stands out, with an icon that opens the emoji picker. */
const view =
  (page: OpenPage): NodeViewRenderer =>
  ({ node, editor }) => {
    let now = node;
    const dom = document.createElement("div");
    // The icon is drawn by the button and not by the styles, see boxes.css.
    dom.className = "has-button";
    const sync = attributeSync(dom);
    const icon = button("b-callout-icon", "Change icon");
    const contentDOM = document.createElement("div");
    contentDOM.className = "b-callout-body";
    dom.append(icon, contentDOM);
    // The emoji picker leaves presses on what opened it to that button.
    icon.dataset.opensEmoji = "";

    const show = () => {
      sync({
        ...renderedAttributes(editor, now),
        "data-type": "callout",
      });
      icon.textContent = now.attrs.icon || "";
      icon.classList.toggle("is-empty", !now.attrs.icon);
      icon.disabled = !editor.options.editable;
      icon.hidden = !editor.options.editable && !now.attrs.icon;
    };
    icon.addEventListener("click", () => {
      if (!editor.isEditable) return;
      pickFor(page, "icon", now.attrs.blockId);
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
      stopEvent: (e) => icon.contains(e.target as Node),
      ignoreMutation: (m) =>
        m.type !== "selection" && !contentDOM.contains(m.target),
    };
  };

export const calloutView = (extension: AnyExtension, page: OpenPage) =>
  extension.extend({ addNodeView: () => view(page) });

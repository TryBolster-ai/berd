import {
  type AnyExtension,
  type Editor,
  Extension,
  type NodeViewRenderer,
} from "@tiptap/core";
import { copyToClipboard } from "../../../../../../platform/bridge";
import type { OpenPage } from "../../types";
import { attributeSync, button, renderedAttributes } from "../looks/attributes";
import { pickFor } from "../ui";
import { highlightPlugin } from "./highlight";
import { languageName } from "./languages";

const COPIED_MS = 1_500;

/** Code with its language, a button to copy it and one to wrap long lines. */
const view =
  (page: OpenPage): NodeViewRenderer =>
  ({ node, editor, getPos }) => {
    let now = node;
    const dom = document.createElement("div");
    const sync = attributeSync(dom);
    const bar = document.createElement("div");
    bar.className = "b-code-bar";
    bar.contentEditable = "false";
    const language = button("b-code-button b-code-language", "Language");
    const wrap = button("b-code-button", "Wrap long lines");
    wrap.textContent = "Wrap";
    const copy = button("b-code-button", "Copy the code");
    copy.textContent = "Copy";
    const pre = document.createElement("pre");
    const contentDOM = document.createElement("code");
    contentDOM.spellcheck = false;
    pre.append(contentDOM);
    if (editor.options.editable) bar.append(language, wrap, copy);
    else bar.append(language, copy);
    dom.append(bar, pre);

    const show = () => {
      sync({ ...renderedAttributes(editor, now), "data-type": "codeBlock" });
      language.textContent = languageName(now.attrs.language);
      language.disabled = !editor.options.editable;
      wrap.setAttribute("aria-pressed", String(Boolean(now.attrs.wrap)));
      dom.classList.toggle("is-wrapped", Boolean(now.attrs.wrap));
    };
    language.addEventListener("click", () => {
      if (!editor.isEditable) return;
      pickFor(page, "language", now.attrs.blockId);
    });
    wrap.addEventListener("click", () => {
      const pos = getPos();
      if (pos !== undefined && editor.isEditable)
        setWrapped(editor, pos, !now.attrs.wrap);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    copy.addEventListener("click", () => {
      void copyToClipboard(now.textContent).then((ok) => {
        copy.textContent = ok ? "Copied" : "Not copied";
        clearTimeout(timer);
        timer = setTimeout(() => {
          copy.textContent = "Copy";
        }, COPIED_MS);
      });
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
      stopEvent: (e) => bar.contains(e.target as Node),
      ignoreMutation: (m) =>
        m.type !== "selection" && !contentDOM.contains(m.target),
      destroy: () => clearTimeout(timer),
    };
  };

const setWrapped = (editor: Editor, pos: number, wrapped: boolean) =>
  editor.view.dispatch(
    editor.state.tr.setNodeAttribute(pos, "wrap", wrapped || null),
  );

export const codeView = (extension: AnyExtension, page: OpenPage) =>
  extension.extend({
    addNodeView: () => view(page),
  });

/** Apart from the block, which has a plugin of its own for what editors copy. */
export const CodeColors = Extension.create({
  name: "codeColors",
  addProseMirrorPlugins: () => [highlightPlugin()],
});
